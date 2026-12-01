import { useRef, useState } from "react";
import { DocumentError, formatBytes, hashDocument, type HashedDocument } from "../lib/document";
import { Hash } from "./Bits";

interface Props {
  onHashed(doc: HashedDocument): void;
  title?: string;
  hint?: string;
  accept?: string;
  compact?: boolean;
}

/**
 * Pick or drop a file and fingerprint it locally. The bytes never leave the
 * browser: only the SHA-256 result is passed on.
 */
export function FileDrop({ onHashed, title = "Drop the document here, or choose a file", hint, accept, compact }: Props) {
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
    <div className="stack" style={{ gap: 8 }}>
      <label
        className={`drop ${over ? "over" : ""}`}
        style={compact ? { minHeight: 104 } : undefined}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void take(e.dataTransfer.files?.[0]);
        }}
      >
        <input ref={input} type="file" accept={accept} onChange={(e) => void take(e.target.files?.[0])} aria-label={title} />
        {busy ? (
          <span className="row">
            <span className="spinner" aria-hidden /> Fingerprinting on this device…
          </span>
        ) : (
          <>
            <span className="drop-title">{title}</span>
            <span className="small faint">{hint ?? "The file stays on this device. Only its SHA-256 fingerprint is used."}</span>
          </>
        )}
      </label>
      {error && (
        <div className="notice bad" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export function FileCard({ doc, onClear }: { doc: HashedDocument; onClear?(): void }) {
  const ext = (doc.name.split(".").pop() ?? "").slice(0, 4).toUpperCase() || "FILE";
  return (
    <div className="file-card">
      <div className="file-icon" aria-hidden>
        {ext}
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{doc.name}</div>
        <div className="xs faint">{formatBytes(doc.size)}, fingerprinted on this device</div>
        <Hash value={doc.hash} label="SHA-256" />
      </div>
      {onClear && (
        <button className="btn quiet" onClick={onClear}>
          Change
        </button>
      )}
    </div>
  );
}
