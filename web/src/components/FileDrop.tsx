import { useRef, useState } from "react";
import { DocumentError, formatBytes, hashDocument, type HashedDocument } from "../lib/document";
import { Hash, Note } from "./Bits";

interface Props {
  onHashed(doc: HashedDocument): void;
  title?: string;
  hint?: string;
  accept?: string;
  compact?: boolean;
}

/** A single guilloché strand under the prompt; it flows while a file hovers. */
function Strand() {
  return (
    <svg className="strand" viewBox="0 0 600 18" preserveAspectRatio="none" aria-hidden>
      <path d="M0 9 C 25 1, 25 17, 50 9 S 75 1, 100 9 S 125 17, 150 9 S 175 1, 200 9 S 225 17, 250 9 S 275 1, 300 9 S 325 17, 350 9 S 375 1, 400 9 S 425 17, 450 9 S 475 1, 500 9 S 525 17, 550 9 S 575 1, 600 9" />
    </svg>
  );
}

/**
 * Pick or drop a file and fingerprint it locally. The bytes never leave the
 * browser: only the SHA-256 result is passed on.
 */
export function FileDrop({ onHashed, title = "Drop the document here, or choose it", hint, accept, compact }: Props) {
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);

  async function take(file: File | undefined) {
    if (!file) return;
    setError(undefined);
    setBusy(true);
    try {
      onHashed(await hashDocument(file));
    } catch (err) {
      setError(err instanceof DocumentError ? err.message : "This file could not be read.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="stack" style={{ gap: 10 }}>
      <label
        className={`intake ${over ? "over" : ""} ${compact ? "compact" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          void take(e.dataTransfer.files?.[0]);
        }}
      >
        <input ref={input} type="file" accept={accept} onChange={(e) => void take(e.target.files?.[0])} aria-label={title} />
        {busy ? (
          <span className="intake-title row" style={{ gap: 12 }}>
            <span className="spinner" aria-hidden /> Fingerprinting on this device…
          </span>
        ) : (
          <span className="intake-title">{title}</span>
        )}
        <span className="small faint">{hint ?? "It stays on this device. Only its SHA-256 fingerprint is used."}</span>
        <Strand />
      </label>
      {error && (
        <Note tone="bad" role="alert">
          {error}
        </Note>
      )}
    </div>
  );
}

export function FileCard({ doc, onClear }: { doc: HashedDocument; onClear?(): void }) {
  const ext = (doc.name.split(".").pop() ?? "").slice(0, 4).toUpperCase() || "FILE";
  return (
    <div className="file-line">
      <div className="file-glyph" aria-hidden>
        {ext}
      </div>
      <div style={{ minWidth: 0, display: "grid", gap: 4 }}>
        <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{doc.name}</div>
        <div className="xs faint">{formatBytes(doc.size)}, fingerprinted on this device</div>
        <Hash value={doc.hash} label="SHA-256" />
      </div>
      {onClear && (
        <button className="link-btn" onClick={onClear}>
          Change
        </button>
      )}
    </div>
  );
}
