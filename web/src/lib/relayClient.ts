import type { Hex } from "viem";
import type { Action, Terms } from "./agreement";

export interface SealResult {
  status: "sealed" | "already-sealed";
  action: Action;
  agreementId: Hex;
  party: `0x${string}`;
  nativeTx: string;
  evmTx?: Hex;
  evmBlock?: string;
}

export class SealError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
  }
  /** Worth retrying without changing anything. */
  get transient(): boolean {
    return this.httpStatus >= 500 || this.httpStatus === 429 || this.code === "NATIVE_TX_NOT_FOUND" || this.code === "NETWORK";
  }
}

function termsJson(t: Terms) {
  return { docHash: t.docHash, parties: t.parties, deadline: t.deadline.toString(), salt: t.salt, label: t.label };
}

/**
 * Ask the relayer to seal a QoreX-signed action. The relayer reads the
 * transaction from QoreChain itself; it is only told the hash.
 */
export async function sealOnChain(txHash: string, terms?: Terms, attempts = 4): Promise<SealResult> {
  let last: SealError | undefined;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch("/api/relay", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ txHash, terms: terms ? termsJson(terms) : undefined }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) return body as SealResult;
      last = new SealError(body.error ?? "HTTP", body.message ?? `The relayer answered HTTP ${res.status}.`, res.status);
    } catch {
      last = new SealError("NETWORK", "Cannot reach the Pactum relayer.", 0);
    }
    if (!last.transient) throw last;
    await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
  }
  throw last!;
}

export interface RelayerHealth {
  ok: boolean;
  message?: string;
  relayer?: { address: string; balanceUqor: string; window: { live: boolean; remainingTxs: string } };
}

export async function relayerHealth(): Promise<RelayerHealth> {
  try {
    const res = await fetch("/api/health");
    return (await res.json()) as RelayerHealth;
  } catch {
    return { ok: false, message: "Cannot reach the Pactum relayer." };
  }
}
