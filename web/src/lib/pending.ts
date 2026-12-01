/**
 * Signed-but-not-yet-sealed actions, kept in this browser only so a person can
 * finish sealing after a network hiccup. The signature itself is already on
 * QoreChain; this is just the bookmark. Safe to lose: anyone can re-seal a
 * transaction from its hash.
 */
import type { Hex } from "viem";
import type { Action, Terms } from "./agreement";

const KEY = "pactum.pending.v1";

export interface PendingAction {
  txHash: string;
  action: Action;
  agreementId: Hex;
  terms?: { docHash: Hex; parties: `0x${string}`[]; deadline: string; salt: Hex; label: string };
  at: number;
}

function read(): PendingAction[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as PendingAction[]) : [];
  } catch {
    return [];
  }
}

function write(list: PendingAction[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(-50)));
  } catch {
    // Storage unavailable (private mode): sealing simply cannot be resumed here.
  }
}

export function addPending(p: Omit<PendingAction, "at" | "terms"> & { terms?: Terms }) {
  const terms = p.terms && { ...p.terms, deadline: p.terms.deadline.toString() };
  write([...read().filter((x) => x.txHash !== p.txHash), { ...p, terms, at: Date.now() }]);
}

export function removePending(txHash: string) {
  write(read().filter((x) => x.txHash !== txHash));
}

export function pendingFor(agreementId: Hex): PendingAction[] {
  return read().filter((x) => x.agreementId.toLowerCase() === agreementId.toLowerCase());
}

export function pendingTerms(p: PendingAction): Terms | undefined {
  return p.terms && { ...p.terms, deadline: BigInt(p.terms.deadline) };
}
