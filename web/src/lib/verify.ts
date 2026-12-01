/**
 * Independent verification of one response, run in the browser from raw
 * chain data:
 *
 *   1. the native transaction the contract recorded exists, and its bytes hash
 *      to exactly the recorded hash;
 *   2. its memo states this action on this agreement, and this party sent it;
 *   3. the ML-DSA-87 key the contract used (logged in its event, and matching
 *      the key hash it stored) verifies the signature in this browser, with
 *      FIPS 204 code and no QoreChain node involved;
 *   4. the Pactum contract re-verifies it live through pqcVerify, when the
 *      party still holds that key;
 *   5. the EVM transaction in which the contract first sealed it.
 */
import { getAddress, hexToBytes, keccak256, type Address, type Hex } from "viem";
import { qorToEvm } from "./address.js";
import { buildMemo, Response, type Action, type Agreement } from "./agreement.js";
import { checkProofOnChain, fetchNativeTx, findSealEvent, nativeBlockTime, pqcKeyStatus } from "./chain.js";
import { NETWORK } from "./config.js";
import { decodeHybridTx, toContractProof, type DecodedHybridTx } from "./hybridTx.js";

/** `note`: neither a pass nor a failure, e.g. the party has rotated keys since. */
export type CheckState = "pass" | "fail" | "note";

export interface Check {
  key: "tx" | "memo" | "local" | "contract" | "sealed";
  state: CheckState;
  title: string;
  detail: string;
}

export interface Verification {
  action: Action;
  nativeTx: string;
  nativeHeight?: number;
  nativeTime?: Date;
  evmTx?: Hex;
  decoded?: DecodedHybridTx;
  publicKey?: Hex;
  checks: Check[];
  ok: boolean;
}

let pqcModule: Promise<typeof import("@qorechain/pqc")> | undefined;
/** ML-DSA-87 is ~100 KB of code: load it only when someone verifies. */
export const loadPqc = () => (pqcModule ??= import("@qorechain/pqc"));

export function actionFor(agreement: Agreement, party: Address, response: Response): Action {
  if (response === Response.Declined) return "decline";
  return getAddress(party) === getAddress(agreement.creator) ? "create" : "sign";
}

/**
 * @param block    the EVM block the contract sealed it in (seal.sealedBlock, or agreement.cancelBlock)
 * @param keyHash  the key hash the contract stored (seal.keyHash, or agreement.cancelKeyHash)
 */
export async function verifyAction(
  agreement: Agreement,
  party: Address,
  action: Action,
  nativeTx: Hex,
  block: bigint,
  keyHash: Hex,
): Promise<Verification> {
  const hash = nativeTx.slice(2).toUpperCase();
  const checks: Check[] = [];
  const result: Verification = { action, nativeTx: hash, checks, ok: false };
  const finish = () => {
    result.ok = checks.length > 0 && checks.every((c) => c.state !== "fail");
    return result;
  };

  const [native, sealEvent] = await Promise.all([
    fetchNativeTx(hash),
    findSealEvent(agreement.id, action === "cancel" ? "cancel" : party, block).catch(() => undefined),
  ]);
  if (!native) {
    checks.push({ key: "tx", state: "fail", title: "Transaction not found", detail: `QoreChain did not return transaction ${hash}.` });
    return finish();
  }
  result.nativeHeight = native.height;
  result.nativeTime = await nativeBlockTime(native.height).catch(() => undefined);

  // 1. Exact transaction
  const d = decodeHybridTx(native.txRaw, NETWORK.nativeChainId);
  result.decoded = d;
  checks.push(
    d.txHash === hash
      ? { key: "tx", state: "pass", title: "Exact transaction", detail: "Its bytes hash to the transaction hash the contract recorded." }
      : { key: "tx", state: "fail", title: "Hash mismatch", detail: "The transaction's bytes do not hash to the recorded hash." },
  );

  // 2. Right party, right action
  const expected = buildMemo(action, agreement.id);
  let sender: Address | undefined;
  try {
    sender = d.sender ? qorToEvm(d.sender) : undefined;
  } catch {
    sender = undefined;
  }
  const memoOk = d.memo === expected;
  const senderOk = sender !== undefined && getAddress(sender) === getAddress(party);
  checks.push(
    memoOk && senderOk
      ? { key: "memo", state: "pass", title: "Right party, right action", detail: `Sent by this party with the memo “${expected}”.` }
      : {
          key: "memo",
          state: "fail",
          title: "Wrong intent",
          detail: !senderOk ? "The transaction was not sent by this party." : `The memo reads “${d.memo}”.`,
        },
  );

  if (!d.pqcSignature || !d.signBytes) {
    checks.push({ key: "local", state: "fail", title: "No ML-DSA-87 signature", detail: "This transaction carries no post-quantum signature." });
    return finish();
  }

  // 3. In this browser, with the key the contract recorded
  const recordedKey = sealEvent?.publicKey;
  if (!recordedKey || keccak256(recordedKey) !== keyHash.toLowerCase()) {
    checks.push({
      key: "local",
      state: "fail",
      title: "Recorded key unavailable",
      detail: recordedKey ? "The logged key does not match the key hash the contract stored." : "The contract's event with the signing key was not found.",
    });
  } else {
    result.publicKey = recordedKey;
    const { mldsa87 } = await loadPqc();
    const valid = mldsa87.verify(hexToBytes(recordedKey), d.signBytes, d.pqcSignature);
    checks.push(
      valid
        ? {
            key: "local",
            state: "pass",
            title: "Verified in your browser",
            detail: `ML-DSA-87 (FIPS 204): the ${d.pqcSignature.length.toLocaleString()}-byte signature checks out against the ${hexToBytes(recordedKey).length.toLocaleString()}-byte key the contract recorded.`,
          }
        : { key: "local", state: "fail", title: "Signature invalid", detail: "The ML-DSA-87 signature does not verify against the recorded key." },
    );
  }

  // 4. Live, by the contract, if the party still holds that key
  try {
    const current = await pqcKeyStatus(party);
    if (current.registered && keccak256(current.publicKey) === keyHash.toLowerCase()) {
      const live = await checkProofOnChain(party, toContractProof(d));
      checks.push(
        live.valid
          ? { key: "contract", state: "pass", title: "Verified by the contract, live", detail: "Pactum re-ran its check just now through QoreChain's pqcVerify precompile." }
          : { key: "contract", state: "fail", title: "Contract check failed", detail: "The contract's pqcVerify check did not accept this signature." },
      );
    } else {
      checks.push({
        key: "contract",
        state: "note",
        title: "Party has changed keys since",
        detail: "A live re-check would use their new key. The contract verified this signature with the original key when it sealed it, and that key is checked above.",
      });
    }
  } catch (err) {
    checks.push({ key: "contract", state: "fail", title: "Contract check unavailable", detail: err instanceof Error ? err.message.split("\n")[0] : String(err) });
  }

  // 5. Sealed on chain
  result.evmTx = sealEvent?.evmTx;
  checks.push(
    sealEvent
      ? { key: "sealed", state: "pass", title: "Sealed on chain", detail: `Recorded by the contract in EVM block ${block.toString()}.` }
      : { key: "sealed", state: "fail", title: "Sealing record not found", detail: `No matching event in block ${block.toString()}.` },
  );

  return finish();
}
