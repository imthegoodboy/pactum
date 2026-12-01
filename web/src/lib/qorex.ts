/**
 * QoreX, the QoreChain wallet. Pactum asks it for exactly one kind of
 * transaction: a 1 uqor transfer to the signer's own address whose memo states
 * the action. QoreX shows it, adds the hybrid secp256k1 + ML-DSA-87 signature
 * and broadcasts it. Pactum never sees a key.
 */
import { getQorexNative, hasCapability, qorexSignAndBroadcast, type QorexShieldState } from "@qorechain/qorex-types";
import type { Hex } from "viem";
import { qorToEvm } from "./address";
import { buildMemo, type Action } from "./agreement";
import { NETWORK } from "./config";
import { lenField, concatBytes } from "./protobuf";

export class WalletError extends Error {
  constructor(
    readonly code:
      | "NOT_INSTALLED"
      | "OUTDATED"
      | "REJECTED"
      | "WRONG_NETWORK"
      | "LOCKED"
      | "INSUFFICIENT_FUNDS"
      | "TX_FAILED"
      | "NOT_SHIELDED"
      | "UNKNOWN",
    message: string,
  ) {
    super(message);
  }
}

/** QoreX injects its provider shortly after the page starts; wait a moment for it. */
export async function waitForQorex(timeoutMs = 2000): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (getQorexNative()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return Boolean(getQorexNative());
}

function provider() {
  const native = getQorexNative();
  if (!native) {
    throw new WalletError("NOT_INSTALLED", "QoreX is not installed in this browser.");
  }
  return native;
}

/** Map whatever QoreX threw to something a person can act on. */
export function toWalletError(err: unknown): WalletError {
  if (err instanceof WalletError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  if (/reject|denied|cancel|declin/i.test(msg)) return new WalletError("REJECTED", "You cancelled the request in QoreX.");
  if (/unsupported chain|network|chain id|mismatch/i.test(msg)) {
    return new WalletError("WRONG_NETWORK", "QoreX is on another network. Switch it to Testnet and try again.");
  }
  if (/locked|unlock/i.test(msg)) return new WalletError("LOCKED", "Unlock QoreX and try again.");
  if (/insufficient|funds|balance/i.test(msg)) {
    return new WalletError("INSUFFICIENT_FUNDS", "Your wallet needs a little test QOR for the network fee.");
  }
  if (/not yet supported|not supported/i.test(msg)) {
    return new WalletError("OUTDATED", "This QoreX version cannot sign dApp transactions. Update QoreX and try again.");
  }
  return new WalletError("UNKNOWN", msg || "QoreX returned an unexpected error.");
}

export interface WalletAccount {
  /** qor1… */
  address: string;
  /** The same 20 bytes, as the EVM and the Pactum contract see them. */
  evm: `0x${string}`;
}

/** Ask QoreX to connect this site (shows a prompt the first time). */
export async function connectQorex(): Promise<WalletAccount> {
  const native = provider();
  try {
    await native.enable(NETWORK.nativeChainId);
    const key = await native.getKey(NETWORK.nativeChainId);
    return { address: key.bech32Address, evm: qorToEvm(key.bech32Address) };
  } catch (err) {
    throw toWalletError(err);
  }
}

/** The active account; call before each action, since QoreX emits no change events. */
export async function currentAccount(): Promise<WalletAccount> {
  const native = provider();
  try {
    const key = await native.getKey(NETWORK.nativeChainId);
    return { address: key.bech32Address, evm: qorToEvm(key.bech32Address) };
  } catch (err) {
    throw toWalletError(err);
  }
}

/** protobuf cosmos.bank.v1beta1.MsgSend { from, to, amount: [{ denom, amount }] } */
function encodeSelfTransfer(address: string): Uint8Array {
  const coin = concatBytes([lenField(1, NETWORK.denom), lenField(2, "1")]);
  return concatBytes([lenField(1, address), lenField(2, address), lenField(3, coin)]);
}

export interface SignedAction {
  txHash: string;
  shield: QorexShieldState | string;
}

/**
 * Have QoreX sign and broadcast the action. The memo binds the signature to
 * exactly this action on exactly this agreement.
 */
export async function signAction(address: string, action: Action, agreementId: Hex): Promise<SignedAction> {
  const native = provider();
  if (!hasCapability(native, "signAndBroadcast")) {
    throw new WalletError("OUTDATED", "This QoreX version cannot sign dApp transactions. Update QoreX and try again.");
  }
  let res;
  try {
    res = await qorexSignAndBroadcast({
      chainId: NETWORK.nativeChainId,
      messages: [{ typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: encodeSelfTransfer(address) }],
      memo: buildMemo(action, agreementId),
      gasLimit: 300_000,
    });
  } catch (err) {
    throw toWalletError(err);
  }
  if (res.code !== 0) {
    throw new WalletError(
      res.code === 5 ? "INSUFFICIENT_FUNDS" : "TX_FAILED",
      res.code === 5
        ? "Your wallet needs a little test QOR for the network fee."
        : `QoreChain rejected the transaction (code ${res.code}).`,
    );
  }
  // The whole point: never accept a signature without the ML-DSA-87 layer.
  if (res.shield === "downgraded" || res.shield === "classical") {
    throw new WalletError(
      "NOT_SHIELDED",
      "QoreX reported that this transaction went out without its post-quantum signature, so Pactum will not use it.",
    );
  }
  return { txHash: res.txHash.toUpperCase(), shield: res.shield };
}
