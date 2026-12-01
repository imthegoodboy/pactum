/**
 * Independent verification of one party's response, run in the browser from
 * raw chain data:
 *
 *   1. the native transaction the contract recorded exists, and its bytes hash
 *      to exactly the recorded hash;
 *   2. its memo states this action on this agreement, and it was sent by this
 *      party;
 *   3. its ML-DSA-87 signature verifies in this browser (FIPS 204 code, no
 *      QoreChain node involved) against the party's registered key;
 *   4. the Pactum contract re-verifies it live through the pqcVerify precompile;
 *   5. the EVM transaction in which the contract first sealed it.
 */
import { getAddress, hexToBytes, type Address, type Hex } from "viem";
import { qorToEvm } from "./address";
import { buildMemo, Response, type Action, type Agreement } from "./agreement";
import { checkProofOnChain, fetchNativeTx, findSealingTx, nativeBlockTime, pqcKeyStatus } from "./chain";
import { NETWORK } from "./config";
import { decodeHybridTx, toContractProof, type DecodedHybridTx } from "./hybridTx";

export type CheckState = "pass" | "fail";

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

export async function verifyAction(
  agreement: Agreement,
  party: Address,
  action: Action,
  nativeTx: Hex,
  sealedBlock?: bigint,
): Promise<Verification> {
  const hash = nativeTx.slice(2).toUpperCase();
  const checks: Check[] = [];
  const result: Verification = { action, nativeTx: hash, checks, ok: false };

  const native = await fetchNativeTx(hash);
  if (!native) {
    checks.push({ key: "tx", state: "fail", title: "Transaction not found", detail: `QoreChain did not return transaction ${hash}.` });
    return result;
  }
  result.nativeHeight = native.height;
  result.nativeTime = await nativeBlockTime(native.height).catch(() => undefined);

  const d = decodeHybridTx(native.txRaw, NETWORK.nativeChainId);
  result.decoded = d;
  checks.push(
    d.txHash === hash
      ? { key: "tx", state: "pass", title: "Exact transaction", detail: "Its bytes hash to the transaction hash the contract recorded." }
      : { key: "tx", state: "fail", title: "Hash mismatch", detail: "The transaction's bytes do not hash to the recorded hash." },
  );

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
    return result;
  }

  const key = await pqcKeyStatus(party);
  result.publicKey = key.publicKey;
  if (!key.registered) {
    checks.push({ key: "local", state: "fail", title: "No registered key", detail: "This party has no ML-DSA-87 key registered on QoreChain." });
  } else {
    const { mldsa87 } = await loadPqc();
    const valid = mldsa87.verify(hexToBytes(key.publicKey), d.signBytes, d.pqcSignature);
    checks.push(
      valid
        ? {
            key: "local",
            state: "pass",
            title: "Verified in your browser",
            detail: `ML-DSA-87 (FIPS 204): ${d.pqcSignature.length.toLocaleString()}-byte signature checked against the party's ${(hexToBytes(key.publicKey).length).toLocaleString()}-byte registered key.`,
          }
        : { key: "local", state: "fail", title: "Signature invalid", detail: "The ML-DSA-87 signature does not verify against the party's registered key." },
    );
  }

  try {
    const live = await checkProofOnChain(party, toContractProof(d));
    checks.push(
      live.valid
        ? { key: "contract", state: "pass", title: "Verified by the contract, live", detail: "Pactum re-ran its check just now through QoreChain's pqcVerify precompile." }
        : { key: "contract", state: "fail", title: "Contract check failed", detail: "The contract's pqcVerify check did not accept this signature." },
    );
  } catch (err) {
    checks.push({ key: "contract", state: "fail", title: "Contract check unavailable", detail: err instanceof Error ? err.message.split("\n")[0] : String(err) });
  }

  if (sealedBlock !== undefined && sealedBlock > 0n) {
    const evmTx = await findSealingTx(agreement.id, party, sealedBlock).catch(() => undefined);
    result.evmTx = evmTx;
    checks.push(
      evmTx
        ? { key: "sealed", state: "pass", title: "Sealed on chain", detail: `Recorded by the contract in EVM block ${sealedBlock.toString()}.` }
        : { key: "sealed", state: "fail", title: "Sealing transaction not found", detail: `No matching event in block ${sealedBlock.toString()}.` },
    );
  }

  result.ok = checks.every((c) => c.state === "pass");
  return result;
}
