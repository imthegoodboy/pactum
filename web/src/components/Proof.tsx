import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import type { Address, Hex } from "viem";
import type { Action, Agreement } from "../lib/agreement";
import { explorerTx } from "../lib/config";
import { formatDateTime } from "../lib/format";
import { verifyAction, type Verification } from "../lib/verify";
import { Note } from "./Bits";

const TICK: Record<string, string> = { pass: "✓", fail: "✕", note: "i" };

/** Run the independent checks for one response, on demand; results appear one by one. */
export function SignatureProof({
  agreement,
  party,
  action,
  nativeTx,
  block,
  keyHash,
}: {
  agreement: Agreement;
  party: Address;
  action: Action;
  nativeTx: Hex;
  block: bigint;
  keyHash: Hex;
}) {
  const [state, setState] = useState<{ status: "idle" | "running" | "done" | "error"; v?: Verification; error?: string }>({
    status: "idle",
  });
  const [shown, setShown] = useState(0);

  async function run() {
    setState({ status: "running" });
    setShown(0);
    try {
      setState({ status: "done", v: await verifyAction(agreement, party, action, nativeTx, block, keyHash) });
    } catch (err) {
      setState({ status: "error", error: err instanceof Error ? err.message.split("\n")[0] : String(err) });
    }
  }

  // Reveal the finished checks one after another, so each result can be read.
  useEffect(() => {
    if (state.status !== "done" || !state.v) return;
    if (shown >= state.v.checks.length) return;
    const t = setTimeout(() => setShown((n) => n + 1), 260);
    return () => clearTimeout(t);
  }, [state, shown]);

  if (state.status === "idle") {
    return (
      <span>
        <button className="link-btn accent" onClick={() => void run()}>
          Verify this signature yourself
        </button>
      </span>
    );
  }
  if (state.status === "running") {
    return (
      <div className="row small muted" aria-live="polite" style={{ gap: 10 }}>
        <span className="spinner" aria-hidden /> Fetching the raw transaction and checking its ML-DSA-87 signature…
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <Note tone="bad" role="alert">
        <span>Verification could not finish: {state.error}</span>
        <span>
          <button className="link-btn" onClick={() => void run()}>
            Try again
          </button>
        </span>
      </Note>
    );
  }

  const v = state.v!;
  return (
    <div className="stack" style={{ gap: 14, padding: "10px 0 2px" }}>
      <ul className="checks" aria-live="polite">
        {v.checks.slice(0, shown).map((c) => (
          <li key={c.key} className={`check ${c.state}`}>
            <span className="tick" aria-hidden>
              {TICK[c.state]}
            </span>
            <div>
              <div className="check-title">{c.title}</div>
              <div className="check-detail">{c.detail}</div>
            </div>
          </li>
        ))}
      </ul>
      {shown >= v.checks.length && (
        <div className="xs faint row" style={{ gap: "4px 18px" }}>
          {v.nativeTime && (
            <span>
              Signed {formatDateTime(v.nativeTime)}, block {v.nativeHeight?.toLocaleString()}
            </span>
          )}
          <a href={explorerTx(v.nativeTx)} target="_blank" rel="noreferrer">
            QoreChain transaction
          </a>
          {v.evmTx && (
            <a href={explorerTx(v.evmTx)} target="_blank" rel="noreferrer">
              Sealing transaction
            </a>
          )}
        </div>
      )}
    </div>
  );
}

export function QrCode({ url, size = 120, label }: { url: string; size?: number; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) {
      void QRCode.toCanvas(canvas.current, url, { margin: 0, width: size, color: { dark: "#1d2340", light: "#ffffff" } });
    }
  }, [url, size]);
  return <canvas ref={canvas} className="qr" aria-label={label} />;
}

export function ShareLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="row" style={{ alignItems: "flex-start", gap: 18 }}>
      <QrCode url={url} label="QR code of the agreement link" />
      <div className="stack" style={{ gap: 10, flex: "1 1 160px", minWidth: 0 }}>
        <p className="small muted">Send this link to the other parties. On a phone, scan it from inside the QoreX app.</p>
        <span className="hash" style={{ fontSize: "0.78rem" }}>
          {url}
        </span>
        <span>
          <button
            className="link-btn accent"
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
