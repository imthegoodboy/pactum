import type { ReactNode } from "react";
import { nativeBalance, pqcKeyStatus } from "../lib/chain";
import { NETWORK } from "../lib/config";
import { formatQor } from "../lib/format";
import type { WalletAccount } from "../lib/qorex";
import { relayerHealth } from "../lib/relayClient";

const MIN_FEE_BALANCE = 100_000n;

/**
 * Everything that would make a signature useless, checked before QoreX is
 * asked to sign (so nobody pays a fee for an action that cannot be sealed).
 * Returns a message to show, or undefined when it is safe to go ahead.
 */
export async function preflight(account: WalletAccount): Promise<ReactNode | undefined> {
  const [key, balance, health] = await Promise.all([
    pqcKeyStatus(account.evm),
    nativeBalance(account.address),
    relayerHealth(),
  ]);
  if (!key.registered) {
    return (
      <>
        <strong>Your QoreX account has no ML-DSA-87 key registered on QoreChain yet.</strong> Finish QoreX’s post-quantum
        setup for this account (it registers the key with a small transaction), then come back.
      </>
    );
  }
  if (balance < MIN_FEE_BALANCE) {
    return (
      <>
        Your wallet holds {formatQor(balance)}; signing needs about 0.05 QOR for the network fee.{" "}
        <a href={NETWORK.faucet} target="_blank" rel="noreferrer">
          Get free test QOR
        </a>
        .
      </>
    );
  }
  if (!health.ok) {
    return `The sealing service is unavailable right now (${health.message ?? "no answer"}). Nothing was signed; try again shortly.`;
  }
  return undefined;
}
