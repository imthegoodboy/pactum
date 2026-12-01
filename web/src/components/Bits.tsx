import { useState, type ReactNode } from "react";
import { Status, STATUS_TEXT } from "../lib/agreement";

export function Hash({ value, label, href }: { value: string; label?: string; href?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="hash-line">
      {label && <span className="hash-label">{label}</span>}
      {href ? (
        <a className="hash" href={href} target="_blank" rel="noreferrer">
          {value}
        </a>
      ) : (
        <span className="hash">{value}</span>
      )}{" "}
      <button
        className="link-btn copy-btn"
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

/** A check mark whose stroke draws itself. */
export function Tick({ size = 13 }: { size?: number }) {
  return (
    <svg className="tick-svg" width={size} height={size} viewBox="0 0 14 14" aria-hidden>
      <path d="M2.5 7.4l2.9 2.9 6.1-6.6" pathLength={1} />
    </svg>
  );
}

export type StepState = "pending" | "active" | "done" | "failed";

export function Steps({ steps }: { steps: Array<{ title: string; detail?: ReactNode; state: StepState }> }) {
  return (
    <ol className="steps" aria-live="polite">
      {steps.map((s, i) => (
        <li key={i} className={`step ${s.state}`}>
          <span className="marker" aria-hidden>
            {s.state === "done" ? <Tick /> : s.state === "failed" ? "!" : s.state === "active" ? i + 1 : i + 1}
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
  return <span className="skeleton" style={{ width, height }} aria-hidden />;
}

/** A message without a box: a coloured dot, then the words. */
export function Note({ tone, children, role }: { tone?: "ok" | "bad" | "warn" | "stamp"; children: ReactNode; role?: "alert" | "status" }) {
  return (
    <div className={`note ${tone ?? ""}`} role={role}>
      <div className="note-body">{children}</div>
    </div>
  );
}
