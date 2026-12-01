import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import type { Address, Hex } from "viem";
import type { Action, Agreement } from "../lib/agreement";
import { explorerTx } from "../lib/config";
import { formatDateTime } from "../lib/format";
import { verifyAction, type Verification } from "../lib/verify";

/** Run the independent checks for one response, on demand. */
export function SignatureProof({
  agreement,
  party,
  action,
  nativeTx,
  sealedBlock,
}: {
  agreement: Agreement;
  party: Address;
  action: Action;
  nativeTx: Hex;
  sealedBlock?: bigint;
}) {
  const [state, setState] = useState<{ status: "idle" | "running" | "done" | "error"; v?: Verification; error?: string }>({
    status: "idle",
  });

  async function run() {
    setState({ status: "running" });
    try {
      setState({ status: "done", v: await verifyAction(agreement, party, action, nativeTx, sealedBlock) });
    } catch (err) {
      setState({ status: "error", error: err instanceof Error ? err.message.split("\n")[0] : String(err) });
    }
  }

  if (state.status === "idle") {
    return (
      <button className="btn quiet small" onClick={() => void run()}>
        Verify this signature yourself
      </button>
    );
  }
  if (state.status === "running") {
    return (
      <div className="row small muted" aria-live="polite">
        <span className="spinner" aria-hidden /> Fetching the raw transaction and checking its ML-DSA-87 signature…
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className="notice bad small" role="alert">
        Verification could not finish: {state.error}{" "}
        <button className="btn quiet" onClick={() => void run()}>
          Try again
        </button>
      </div>
    );
  }

  const v = state.v!;
  return (
    <div className="stack" style={{ gap: 12, padding: "14px 0 4px" }}>
      <ul className="checks">
        {v.checks.map((c) => (
          <li key={c.key} className={`check ${c.state}`}>
            <span className="tick" aria-hidden>
              {c.state === "pass" ? "✓" : "✕"}
            </span>
            <div>
              <div className="check-title">{c.title}</div>
              <div className="check-detail">{c.detail}</div>
            </div>
          </li>
        ))}
      </ul>
      <div className="xs faint row" style={{ gap: "4px 16px" }}>
        {v.nativeTime && <span>Signed {formatDateTime(v.nativeTime)} at height {v.nativeHeight?.toLocaleString()}</span>}
        <a href={explorerTx(v.nativeTx)} target="_blank" rel="noreferrer">
          QoreChain transaction
        </a>
        {v.evmTx && (
          <a href={explorerTx(v.evmTx)} target="_blank" rel="noreferrer">
            Sealing transaction
          </a>
        )}
      </div>
    </div>
  );
}

export function ShareLink({ url }: { url: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (canvas.current) {
      void QRCode.toCanvas(canvas.current, url, { margin: 0, width: 120, color: { dark: "#1d2340", light: "#ffffff" } });
    }
  }, [url]);
  return (
    <div className="row" style={{ alignItems: "flex-start", gap: 16 }}>
      <canvas ref={canvas} className="qr" aria-label="QR code of the agreement link" />
      <div className="stack" style={{ gap: 8, flex: "1 1 160px", minWidth: 0 }}>
        <div className="small muted">
          Send this link to the other parties. On a phone, they can scan the code from inside the QoreX app.
        </div>
        <div className="hash" style={{ fontSize: "0.8rem" }}>
          {url}
        </div>
        <span>
          <button
            className="btn secondary"
            onClick={() =>
              void navigator.clipboard?.writeText(url).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              })
            }
          >
            {copied ? "Link copied" : "Copy link"}
          </button>
        </span>
      </div>
    </div>
  );
}

/** Signature sizes drawn to scale (bytes). */
export function ByteScale() {
  const rows = [
    { name: "Classical signature", algo: "secp256k1 ECDSA", bytes: 64, tone: "var(--ink-faint)" },
    { name: "Post-quantum signature", algo: "ML-DSA-87, FIPS 204", bytes: 4627, tone: "var(--stamp)" },
  ];
  const max = 4627;
  return (
    <figure style={{ margin: 0 }} className="stack">
      {rows.map((r) => (
        <div key={r.name} className="stack" style={{ gap: 6 }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="small">
              <strong>{r.name}</strong> <span className="faint">{r.algo}</span>
            </span>
            <span className="small" style={{ fontVariantNumeric: "tabular-nums" }}>
              {r.bytes.toLocaleString()} bytes
            </span>
          </div>
          <div style={{ height: 14, background: "var(--paper-sunk)", borderRadius: 2 }}>
            <div style={{ width: `${Math.max((r.bytes / max) * 100, 0.6)}%`, height: "100%", background: r.tone, borderRadius: 2 }} />
          </div>
        </div>
      ))}
      <figcaption className="xs faint">
        Drawn to scale. Every Pactum signature carries both; the contract checks the post-quantum one.
      </figcaption>
    </figure>
  );
}
