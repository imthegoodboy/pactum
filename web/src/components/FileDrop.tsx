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

function UploadIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 16V4M7 9l5-5 5 5" />
      <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </svg>
  );
}

/**
 * Pick or drop a file and fingerprint it locally. The bytes never leave the
 * browser: only the SHA-256 result is passed on.
 */
export function FileDrop({ onHashed, title = "Drag & drop your document here", hint, accept, compact }: Props) {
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
        className={`dropzone ${over ? "over" : ""} ${compact ? "compact" : ""}`}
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
        <span className="dz-icon">{busy ? <span className="spinner" /> : <UploadIcon size={compact ? 20 : 22} />}</span>
        {busy ? (
          <span className="dz-title">Fingerprinting on this device…</span>
        ) : (
          <span className="dz-title">
            {title} or <span>browse</span>
          </span>
        )}
        <span className="dz-hint">{hint ?? "Any file type, up to 200 MB. It never leaves your device; only its SHA-256 fingerprint is used."}</span>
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
      <div style={{ minWidth: 0, display: "grid", gap: 2 }}>
        <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{doc.name}</div>
        <div className="xs faint">{formatBytes(doc.size)}, fingerprinted on this device</div>
        <Hash value={doc.hash} label="SHA-256 fingerprint" />
      </div>
      {onClear && (
        <button className="btn secondary small" onClick={onClear}>
          Change
        </button>
      )}
    </div>
  );
}
