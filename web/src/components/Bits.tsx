import { useState, type ReactNode } from "react";
import { Status, STATUS_TEXT } from "../lib/agreement";

export function Hash({ value, label, href }: { value: string; label?: string; href?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="copy" style={{ alignItems: "baseline", flexWrap: "wrap" }}>
      {label && <span className="xs faint">{label}</span>}
      {href ? (
        <a className="hash" href={href} target="_blank" rel="noreferrer">
          {value}
        </a>
      ) : (
        <span className="hash">{value}</span>
      )}
      <button
        className="btn quiet xs"
        style={{ minHeight: 24, padding: "0 6px" }}
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1400);
          });
        }}
        aria-label={`Copy ${label ?? "value"}`}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </span>
  );
}

const STATUS_CLASS: Record<Status, string> = {
  [Status.None]: "open",
  [Status.Open]: "open",
  [Status.Executed]: "executed",
  [Status.Declined]: "declined",
  [Status.Cancelled]: "cancelled",
  [Status.Expired]: "expired",
};

export function StatusLabel({ status }: { status: Status }) {
  return (
    <span className={`status ${STATUS_CLASS[status]}`}>
      <span className="glyph" aria-hidden />
      {STATUS_TEXT[status]}
    </span>
  );
}

export type StepState = "pending" | "active" | "done" | "failed";

export function Steps({ steps }: { steps: Array<{ title: string; detail?: ReactNode; state: StepState }> }) {
  return (
    <ol className="steps" aria-live="polite">
      {steps.map((s, i) => (
        <li key={i} className={`step ${s.state}`}>
          <span className="marker" aria-hidden>
            {s.state === "done" ? "✓" : s.state === "failed" ? "!" : s.state === "active" ? "" : i + 1}
          </span>
          <div>
            <div className="step-title">{s.title}</div>
            {s.detail && <div className="step-detail">{s.detail}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Skeleton({ width = "100%", height = 16 }: { width?: number | string; height?: number }) {
  return <span className="skeleton" style={{ display: "block", width, height }} aria-hidden />;
}
