/**
 * Evidence files: everything needed to re-check an agreement later without
 * trusting Pactum, and the cryptographic part without even reaching QoreChain.
 *
 * A file holds the terms (salt included, from the AgreementCreated event),
 * and for every response the raw native transaction and the exact ML-DSA-87
 * public key the contract verified it with (from its Signed/Declined/Cancelled
 * event, matched against the key hash it stored), so the file stays valid
 * after a party rotates keys.
 */
import { getAddress, hexToBytes, keccak256, sha256, type Address, type Hex } from "viem";
import { evmToQor, qorToEvm } from "./address.js";
import {
  buildMemo,
  computeAgreementId,
  Response,
  Status,
  STATUS_TEXT,
  ZERO_HASH,
  type Action,
  type Agreement,
  type Terms,
} from "./agreement.js";
import { fetchNativeTx, findCreationSalt, findSealEvent, nativeBlockTime } from "./chain.js";
import { NETWORK, PACTUM } from "./config.js";
import { base64ToBytes, bytesToBase64, decodeHybridTx } from "./hybridTx.js";
import { actionFor, loadPqc } from "./verify.js";

export const EVIDENCE_FORMAT = "pactum-evidence/1";

const ACTION_TITLE: Record<Action, string> = {
  create: "Creator's signature",
  sign: "Signature",
  decline: "Decline",
  cancel: "Withdrawal",
};

export interface EvidenceResponse {
  party: Address;
  partyQor: string;
  action: Action;
  nativeTx: string;
  nativeHeight: number;
  nativeTime: string;
  txRawBase64: string;
  pqcPublicKeyBase64: string;
  sealedAt: string;
  sealedBlock: string;
  evmTx?: Hex;
}

export interface Evidence {
  format: typeof EVIDENCE_FORMAT;
  network: { nativeChainId: string; evmChainId: number; contract: Address };
  agreement: {
    id: Hex;
    status: string;
    terms: { docHash: Hex; parties: Address[]; deadline: string; salt: Hex; label: string };
    creator: Address;
    createdAt: string;
    closedAt?: string;
  };
  responses: EvidenceResponse[];
  exportedAt: string;
}

async function response(
  a: Agreement,
  party: Address,
  action: Action,
  nativeTx: Hex,
  block: bigint,
  keyHash: Hex,
  sealedAt: bigint,
): Promise<EvidenceResponse> {
  const hash = nativeTx.slice(2).toUpperCase();
  const [native, event] = await Promise.all([
    fetchNativeTx(hash),
    findSealEvent(a.id, action === "cancel" ? "cancel" : party, block),
  ]);
  if (!native) throw new Error(`Transaction ${hash} is missing from QoreChain.`);
  if (!event || keccak256(event.publicKey) !== keyHash.toLowerCase()) {
    throw new Error(`The key the contract used for ${evmToQor(party)} could not be read from its event.`);
  }
  return {
    party,
    partyQor: evmToQor(party),
    action,
    nativeTx: hash,
    nativeHeight: native.height,
    nativeTime: (await nativeBlockTime(native.height)).toISOString(),
    txRawBase64: bytesToBase64(native.txRaw),
    pqcPublicKeyBase64: bytesToBase64(hexToBytes(event.publicKey)),
    sealedAt: new Date(Number(sealedAt) * 1000).toISOString(),
    sealedBlock: block.toString(),
    evmTx: event.evmTx,
  };
}

export async function buildEvidence(a: Agreement): Promise<Evidence> {
  const salt = await findCreationSalt(a.id, a.seals[0].sealedBlock);
  if (!salt) throw new Error("Cannot find this agreement's creation event.");
  const responses: EvidenceResponse[] = [];
  for (let i = 0; i < a.parties.length; i++) {
    const seal = a.seals[i];
    if (seal.response === Response.Pending) continue;
    const party = a.parties[i];
    responses.push(
      await response(a, party, actionFor(a, party, seal.response), seal.nativeTx, seal.sealedBlock, seal.keyHash, seal.sealedAt),
    );
  }
  // A withdrawal is signed by the creator just like a signature.
  if (a.cancelTx !== ZERO_HASH) {
    responses.push(await response(a, a.creator, "cancel", a.cancelTx, a.cancelBlock, a.cancelKeyHash, a.closedAt));
  }
  return {
    format: EVIDENCE_FORMAT,
    network: { nativeChainId: NETWORK.nativeChainId, evmChainId: NETWORK.evmChainId, contract: PACTUM.address },
    agreement: {
      id: a.id,
      status: STATUS_TEXT[a.status],
      terms: { docHash: a.docHash, parties: [...a.parties], deadline: a.deadline.toString(), salt, label: a.label },
      creator: a.creator,
      createdAt: new Date(Number(a.createdAt) * 1000).toISOString(),
      closedAt: a.closedAt > 0n ? new Date(Number(a.closedAt) * 1000).toISOString() : undefined,
    },
    responses,
    exportedAt: new Date().toISOString(),
  };
}

export interface EvidenceCheck {
  title: string;
  ok: boolean;
  detail: string;
}

/**
 * Verify an evidence file with no network access at all: id derivation,
 * document fingerprint (when the document is given), and for every response
 * the transaction hash, sender, memo and ML-DSA-87 signature.
 */
export async function verifyEvidence(e: Evidence, documentHash?: Hex): Promise<EvidenceCheck[]> {
  if (e.format !== EVIDENCE_FORMAT) throw new Error("This is not a Pactum evidence file.");
  const checks: EvidenceCheck[] = [];
  const t = e.agreement.terms;
  const terms: Terms = {
    docHash: t.docHash,
    parties: t.parties.map((p) => getAddress(p)),
    deadline: BigInt(t.deadline),
    salt: t.salt,
    label: t.label,
  };
  const id = computeAgreementId(terms, e.network.evmChainId, e.network.contract);
  checks.push({
    title: "Agreement id matches its terms",
    ok: id === e.agreement.id,
    detail: id === e.agreement.id ? "Every term below is exactly what the creator signed." : "The terms in this file do not produce its agreement id.",
  });

  if (documentHash) {
    const same = documentHash.toLowerCase() === t.docHash.toLowerCase();
    checks.push({
      title: "Document matches",
      ok: same,
      detail: same ? "This file is byte-for-byte the document that was signed." : "This file is not the document that was signed.",
    });
  }

  const { mldsa87 } = await loadPqc();
  for (const r of e.responses) {
    const raw = base64ToBytes(r.txRawBase64);
    const d = decodeHybridTx(raw, e.network.nativeChainId);
    const who = r.partyQor;
    const hashOk = d.txHash === r.nativeTx && sha256(raw).slice(2).toUpperCase() === r.nativeTx;
    let senderOk = false;
    try {
      senderOk = !!d.sender && getAddress(qorToEvm(d.sender)) === getAddress(r.party);
    } catch {
      senderOk = false;
    }
    const memoOk = d.memo === buildMemo(r.action, e.agreement.id);
    const sigOk =
      !!d.pqcSignature && !!d.signBytes && mldsa87.verify(base64ToBytes(r.pqcPublicKeyBase64), d.signBytes, d.pqcSignature);
    const ok = hashOk && senderOk && memoOk && sigOk;
    checks.push({
      title: `${ACTION_TITLE[r.action]} by ${who}`,
      ok,
      detail: ok
        ? `ML-DSA-87 signature valid over transaction ${r.nativeTx.slice(0, 12)}…, sent by this party with the right memo.`
        : [!hashOk && "transaction hash differs", !senderOk && "wrong sender", !memoOk && "wrong memo", !sigOk && "ML-DSA-87 signature invalid"]
            .filter(Boolean)
            .join(", "),
    });
  }
  return checks;
}

export function evidenceFileName(e: Evidence): string {
  return `pactum-${e.agreement.id.slice(2, 10)}-evidence.json`;
}

export const statusFromText = (s: string) => (Object.entries(STATUS_TEXT).find(([, v]) => v === s)?.[0] ?? Status.None) as Status;
