/**
 * The Pactum relayer: takes the hash of a QoreX-signed native transaction,
 * fetches the transaction from the chain itself and submits it to the Pactum
 * contract, paying the EVM gas.
 *
 * Trust model: the relayer is not trusted. It never sees a private key of a
 * party and cannot forge or alter an action: the contract re-verifies the
 * party's ML-DSA-87 signature and the memo, and every term is committed in the
 * agreement id the creator signed. The worst a faulty relayer can do is not
 * relay, and anyone can relay instead (`pnpm relay <tx hash>`).
 *
 * Blast radius of the relayer key: its EVM window is scoped to the Pactum
 * contract only (`allowedTargets`), with a capped value and expiry. A leaked
 * key cannot move funds anywhere else through the EVM lane.
 */
import { evmWindowCost, evmWindowStatus } from "@qorechain/evm";
import { deriveUnifiedAccount, openEvmWindowMsg, validateMnemonic, type UnifiedAccount } from "@qorechain/sdk";
import {
  BaseError,
  ContractFunctionRevertedError,
  createWalletClient,
  getAddress,
  http,
  isAddress,
  isHex,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { qorToEvm } from "../src/lib/address.js";
import { computeAgreementId, labelBytes, parseMemo, Status, type Action, type Terms } from "../src/lib/agreement.js";
import { publicClient, qorechainDiana, waitForNativeTx } from "../src/lib/chain.js";
import { LIMITS, NETWORK, PACTUM } from "../src/lib/config.js";
import { decodeHybridTx, toContractProof } from "../src/lib/hybridTx.js";
import { broadcastNative } from "./native.js";

// ───────────────────────────── types ─────────────────────────────

export interface TermsJson {
  docHash: string;
  parties: string[];
  deadline: string;
  salt: string;
  label: string;
}

export interface RelayInput {
  txHash: string;
  /** Required for `create`: the terms the creator's memo commits to. */
  terms?: TermsJson;
}

export interface RelayOutput {
  status: "sealed" | "already-sealed";
  action: Action;
  agreementId: Hex;
  party: Address;
  nativeTx: string;
  evmTx?: Hex;
  evmBlock?: string;
}

export class RelayError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

// ──────────────────────────── settings ────────────────────────────

/** Upper bound for one relay transaction; real ones use ~0.5–1.5M. */
const MAX_RELAY_GAS = 4_000_000n;
/** Gas a typical relay is budgeted at when sizing the window. */
const BUDGET_GAS_PER_TX = 2_500_000n;
/** Window sizing: one window lasts up to 17,280 blocks (~7 h) or 100 relays. */
const WINDOW_BLOCKS = 17_280n;
const WINDOW_TXS = 100n;
const WINDOW_MIN_BLOCKS_LEFT = 30n;

const STATUS_NAMES: Record<number, string> = {
  [Status.Executed]: "already executed",
  [Status.Declined]: "declined",
  [Status.Cancelled]: "withdrawn",
  [Status.Expired]: "past its deadline",
};

// ───────────────────────────── helpers ─────────────────────────────

function parseTerms(t: TermsJson | undefined): Terms {
  if (!t || typeof t !== "object") throw new RelayError(400, "TERMS_REQUIRED", "Creating an agreement needs its terms.");
  const bad = (what: string) => new RelayError(400, "BAD_TERMS", `Invalid terms: ${what}.`);
  if (!isHex(t.docHash) || t.docHash.length !== 66) throw bad("docHash must be 32 bytes");
  if (!isHex(t.salt) || t.salt.length !== 66) throw bad("salt must be 32 bytes");
  if (!Array.isArray(t.parties) || t.parties.length < 1 || t.parties.length > LIMITS.maxParties) throw bad("parties");
  if (!t.parties.every((p) => typeof p === "string" && isAddress(p))) throw bad("party address");
  if (typeof t.label !== "string" || labelBytes(t.label) > LIMITS.maxLabelBytes) throw bad("label");
  if (typeof t.deadline !== "string" || !/^\d{1,19}$/.test(t.deadline)) throw bad("deadline");
  return {
    docHash: t.docHash as Hex,
    parties: t.parties.map((p) => getAddress(p)),
    deadline: BigInt(t.deadline),
    salt: t.salt as Hex,
    label: t.label,
  };
}

/** Turn a contract revert into something a person can act on. */
function explainRevert(err: unknown): RelayError {
  if (err instanceof BaseError) {
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError && revert.data) {
      const name = revert.data.errorName;
      const args = (revert.data.args ?? []) as unknown[];
      switch (name) {
        case "AgreementNotOpen":
          return new RelayError(409, name, `This agreement is ${STATUS_NAMES[Number(args[1])] ?? "closed"}; it no longer accepts responses.`);
        case "AlreadyResponded":
          return new RelayError(409, name, "This wallet has already responded to the agreement.");
        case "AgreementExists":
          return new RelayError(409, name, "This agreement already exists.");
        case "UnknownAgreement":
          return new RelayError(404, name, "No agreement with this id exists on chain.");
        case "NotAParty":
          return new RelayError(403, name, "The signing wallet is not a party to this agreement.");
        case "PqcKeyNotRegistered":
          return new RelayError(403, name, "The signing wallet has no registered ML-DSA-87 key on QoreChain.");
        case "InvalidPqcSignature":
          return new RelayError(403, name, "The ML-DSA-87 signature did not verify against the wallet's registered key.");
        case "WrongMemo":
          return new RelayError(422, name, "The transaction's memo does not authorise this action.");
        case "NativeTxAlreadyUsed":
          return new RelayError(409, name, "This transaction has already been used.");
        case "DeadlineInPast":
          return new RelayError(422, name, "The deadline has already passed.");
        case "UnexpectedPqcKey":
          return new RelayError(403, name, "The signing wallet's registered key is not an ML-DSA-87 key.");
        case "MissingPqcSignature":
        case "UnexpectedPqcSignatureLength":
        case "UnsupportedPqcAlgorithm":
          return new RelayError(422, name, "This transaction does not carry a valid ML-DSA-87 signature.");
        case "MalformedTx":
          return new RelayError(422, name, "The transaction could not be read.");
        case "PqcPrecompileUnavailable":
          return new RelayError(503, name, "QoreChain's PQC precompiles are not answering. Try again shortly.");
        default:
          return new RelayError(422, name ?? "REVERTED", `The contract refused this action (${name ?? revert.shortMessage}).`);
      }
    }
    return new RelayError(502, "CHAIN_ERROR", err.shortMessage);
  }
  return new RelayError(500, "INTERNAL", err instanceof Error ? err.message : String(err));
}

const isNonceError = (e: unknown) => e instanceof Error && /nonce|already known|replacement transaction/i.test(e.message);
const isWindowError = (e: unknown) => e instanceof Error && /window/i.test(e.message);

// ───────────────────────────── relayer ─────────────────────────────

export interface Relayer {
  relay(input: RelayInput): Promise<RelayOutput>;
  info(): Promise<RelayerInfo>;
}

export interface RelayerInfo {
  address: string;
  evmAddress: Address;
  balanceUqor: string;
  window: { live: boolean; remainingTxs: string; remainingBlocks: string; scopedToPactum: boolean };
  pactum: Address;
}

export function createRelayer(mnemonic: string): Relayer {
  if (!validateMnemonic(mnemonic)) throw new Error("RELAYER_MNEMONIC is not a valid BIP-39 mnemonic");
  const accountP: Promise<UnifiedAccount> = deriveUnifiedAccount(mnemonic, 0);

  // One relay at a time per instance: the native sequence and the EVM nonce
  // are one counter, so window opening and EVM sends must not interleave.
  let queue: Promise<unknown> = Promise.resolve();
  const serialize = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.then(fn, fn);
    queue = run.catch(() => undefined);
    return run;
  };

  async function wallet() {
    const acc = await accountP;
    return {
      acc,
      client: createWalletClient({
        account: privateKeyToAccount(acc.privateKey as Hex),
        chain: qorechainDiana,
        transport: http(NETWORK.evmRpc, { retryCount: 2, timeout: 15_000 }),
      }),
    };
  }

  /**
   * Make sure the relayer's window is live, scoped to Pactum, and has room for
   * a transaction costing `txCost` uqor; otherwise open a new one sized at
   * `budget` uqor.
   */
  async function ensureWindow(acc: UnifiedAccount, txCost: bigint, budget: bigint, force = false): Promise<void> {
    const w = await evmWindowStatus({ rest: NETWORK.rest, address: acc.cosmos });
    const scoped =
      !w.nativeOnly && w.allowedTargets.map((a) => a.toLowerCase()).includes(PACTUM.address.toLowerCase());
    const usable =
      w.found &&
      w.live &&
      scoped &&
      w.remainingTxs >= 1n &&
      w.remainingBlocks >= WINDOW_MIN_BLOCKS_LEFT &&
      w.remainingValue >= txCost;
    if (usable && !force) return;

    const res = await broadcastNative(acc, [
      openEvmWindowMsg({
        sender: acc.cosmos,
        blocks: WINDOW_BLOCKS,
        maxTxs: WINDOW_TXS,
        maxValue: budget > txCost ? budget : txCost,
        allowedTargets: [PACTUM.address],
      }),
    ]);
    if (res.code !== 0) throw new RelayError(503, "WINDOW_OPEN_FAILED", `Could not open the relayer's EVM window: ${res.rawLog ?? res.code}`);

    // Wait until the chain reports the new window live.
    const until = Date.now() + 15_000;
    for (;;) {
      const now = await evmWindowStatus({ rest: NETWORK.rest, address: acc.cosmos });
      if (now.live && now.openedHeight !== w.openedHeight) return;
      if (Date.now() > until) throw new RelayError(503, "WINDOW_NOT_LIVE", "The relayer's EVM window did not open in time.");
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  async function relay(input: RelayInput): Promise<RelayOutput> {
    const hash = String(input?.txHash ?? "").replace(/^0x/i, "").toUpperCase();
    if (!/^[0-9A-F]{64}$/.test(hash)) throw new RelayError(400, "BAD_TX_HASH", "txHash must be a 32-byte hex hash.");

    // 1. The transaction, straight from the chain (never from the client).
    let native;
    try {
      // The browser waits for inclusion before calling; keep this short (Vercel: 60 s per call).
      native = await waitForNativeTx(hash, 12_000);
    } catch {
      throw new RelayError(404, "NATIVE_TX_NOT_FOUND", "QoreChain has not indexed this transaction yet. Try again in a few seconds.");
    }
    if (native.code !== 0) {
      throw new RelayError(422, "NATIVE_TX_FAILED", `The QoreChain transaction failed (code ${native.code}): ${native.log}`);
    }

    // 2. What it says.
    const d = decodeHybridTx(native.txRaw, NETWORK.nativeChainId);
    if (!d.pqcSignature) throw new RelayError(422, "NOT_HYBRID", "This transaction carries no ML-DSA-87 signature.");
    const intent = parseMemo(d.memo);
    if (!intent) throw new RelayError(422, "NOT_PACTUM", "This transaction is not a Pactum action (its memo does not match).");
    if (d.messageType !== "/cosmos.bank.v1beta1.MsgSend" || !d.sender) {
      throw new RelayError(422, "UNEXPECTED_MESSAGE", "Pactum actions are carried by a QOR self-transfer.");
    }
    const party = qorToEvm(d.sender);
    const proof = toContractProof(d);
    const nativeTx = `0x${hash.toLowerCase()}` as Hex;

    // 3. Which contract call.
    let call: { functionName: "create"; args: readonly [Terms, typeof proof] }
      | { functionName: "sign" | "decline"; args: readonly [Hex, Address, typeof proof] }
      | { functionName: "cancel"; args: readonly [Hex, typeof proof] };
    switch (intent.action) {
      case "create": {
        const terms = parseTerms(input.terms);
        const id = computeAgreementId(terms, NETWORK.evmChainId, PACTUM.address);
        if (id !== intent.id) throw new RelayError(422, "TERMS_MISMATCH", "These terms do not match the agreement the creator signed.");
        if (terms.parties[0] !== party) throw new RelayError(422, "CREATOR_MISMATCH", "The first party must be the wallet that signed.");
        call = { functionName: "create", args: [terms, proof] as const };
        break;
      }
      case "sign":
      case "decline":
        call = { functionName: intent.action, args: [intent.id, party, proof] as const };
        break;
      case "cancel":
        call = { functionName: "cancel", args: [intent.id, proof] as const };
        break;
    }

    const base = { action: intent.action, agreementId: intent.id, party, nativeTx: hash } as const;

    // 4. Idempotent: someone may have relayed it already.
    const used = await publicClient.readContract({
      address: PACTUM.address,
      abi: PACTUM.abi,
      functionName: "nativeTxUsed",
      args: [nativeTx],
    });
    if (used) return { status: "already-sealed", ...base };

    // 5. Simulate first: a revert costs nothing and gives a precise reason.
    const { acc, client } = await wallet();
    try {
      await publicClient.simulateContract({
        account: client.account,
        address: PACTUM.address,
        abi: PACTUM.abi,
        ...(call as { functionName: "create"; args: readonly [Terms, typeof proof] }),
      });
    } catch (err) {
      throw explainRevert(err);
    }

    // 6. Send, one at a time.
    return serialize(async () => {
      if (await publicClient.readContract({ address: PACTUM.address, abi: PACTUM.abi, functionName: "nativeTxUsed", args: [nativeTx] })) {
        return { status: "already-sealed" as const, ...base };
      }
      const estimated = await publicClient.estimateContractGas({
        account: client.account,
        address: PACTUM.address,
        abi: PACTUM.abi,
        ...(call as { functionName: "create"; args: readonly [Terms, typeof proof] }),
      });
      const gas = (estimated * 13n) / 10n;
      if (gas > MAX_RELAY_GAS) throw new RelayError(422, "TOO_EXPENSIVE", "This action needs more gas than the relayer allows.");
      const fees = await publicClient.estimateFeesPerGas();
      const txCost = evmWindowCost({ gas, maxFeePerGas: fees.maxFeePerGas });
      const budget = evmWindowCost({ gas: BUDGET_GAS_PER_TX, maxFeePerGas: fees.maxFeePerGas }) * WINDOW_TXS;

      let forceWindow = false;
      for (let attempt = 1; ; attempt++) {
        try {
          await ensureWindow(acc, txCost, budget, forceWindow);
          const evmTx = await client.writeContract({
            address: PACTUM.address,
            abi: PACTUM.abi,
            ...(call as { functionName: "create"; args: readonly [Terms, typeof proof] }),
            gas,
            maxFeePerGas: fees.maxFeePerGas,
            maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
          });
          // If this times out the client retries, and the retry finds the action already sealed.
          const receipt = await publicClient.waitForTransactionReceipt({ hash: evmTx, timeout: 25_000 });
          if (receipt.status !== "success") {
            throw new RelayError(502, "SEAL_REVERTED", `The sealing transaction reverted (${evmTx}).`);
          }
          return { status: "sealed" as const, ...base, evmTx, evmBlock: receipt.blockNumber.toString() };
        } catch (err) {
          if (err instanceof RelayError || attempt >= 3) throw err instanceof RelayError ? err : explainRevert(err);
          if (isWindowError(err)) forceWindow = true;
          else if (!isNonceError(err)) throw explainRevert(err);
          await new Promise((r) => setTimeout(r, 1500 * attempt));
        }
      }
    });
  }

  async function info(): Promise<RelayerInfo> {
    const acc = await accountP;
    const [w, balance] = await Promise.all([
      evmWindowStatus({ rest: NETWORK.rest, address: acc.cosmos }),
      fetch(`${NETWORK.rest}/cosmos/bank/v1beta1/balances/${acc.cosmos}`).then((r) => r.json() as Promise<{ balances?: Array<{ denom: string; amount: string }> }>),
    ]);
    return {
      address: acc.cosmos,
      evmAddress: getAddress(acc.evm),
      balanceUqor: balance.balances?.find((b) => b.denom === NETWORK.denom)?.amount ?? "0",
      window: {
        live: w.live,
        remainingTxs: w.remainingTxs.toString(),
        remainingBlocks: w.remainingBlocks.toString(),
        scopedToPactum: w.allowedTargets.map((a) => a.toLowerCase()).includes(PACTUM.address.toLowerCase()),
      },
      pactum: PACTUM.address,
    };
  }

  return { relay, info };
}

let shared: Relayer | undefined;

/** The process-wide relayer, configured from RELAYER_MNEMONIC. */
export function getRelayer(): Relayer {
  if (!shared) {
    const mnemonic = process.env.RELAYER_MNEMONIC?.trim();
    if (!mnemonic) throw new RelayError(503, "RELAYER_NOT_CONFIGURED", "The relayer is not configured on this server.");
    shared = createRelayer(mnemonic);
  }
  return shared;
}
