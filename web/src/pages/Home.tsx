import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { StatusLabel } from "../components/Bits";
import { Reveal, useInView } from "../components/Motion";
import { Seal } from "../components/Seal";
import { Response, type Agreement } from "../lib/agreement";
import { getAgreement, pactumActivity } from "../lib/chain";
import { DEMO_VIDEO, explorerAddress, PACTUM } from "../lib/config";
import { DocumentError, hashDocument } from "../lib/document";
import { formatRelative, fromUnix, plural } from "../lib/format";

export function Home() {
  return (
    <>
      <DropAnywhere />
      <Hero />
      <Features />
      <Steps />
      <Why />
      <Live />
      <section className="section" style={{ paddingTop: 0 }}>
        <div className="wrap">
          <Reveal className="cta-band">
            <div className="stack" style={{ gap: 6 }}>
              <h2>Ready to sign something that lasts?</h2>
              <p>Create an agreement in a minute. You only need QoreX and a little free test QOR.</p>
            </div>
            <div className="row">
              <Link className="btn large" to="/new">
                Start an agreement
              </Link>
              <Link className="btn large secondary" to="/verify">
                Verify a document
              </Link>
            </div>
          </Reveal>
        </div>
      </section>
    </>
  );
}

/* ───────────── icons ───────────── */
const I = {
  shield: <path d="M12 3l7 3v6c0 4.4-3 8-7 9-4-1-7-4.6-7-9V6l7-3z M9 12l2 2 4-4" />,
  lock: <path d="M6 11h12v9H6z M8 11V8a4 4 0 0 1 8 0v3" />,
  chain: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  file: <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z M14 3v5h5 M9 14l2 2 4-4" />,
  search: <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M20 20l-4-4" />,
  users: <path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M2 21a7 7 0 0 1 14 0 M17 11a3 3 0 1 0 0-6 M22 21a6 6 0 0 0-4-5.6" />,
  check: <path d="M5 12l4 4 10-10" />,
  play: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M10 8.5v7l5.5-3.5z" />,
};

function Icon({ d, size = 22 }: { d: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {d}
    </svg>
  );
}

/* ───────────── drop a document anywhere ───────────── */
function DropAnywhere() {
  const navigate = useNavigate();
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const depth = useRef(0);

  useEffect(() => {
    const hasFile = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFile(e)) return;
      depth.current += 1;
      setOver(true);
    };
    const leave = () => {
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setOver(false);
    };
    const overFn = (e: DragEvent) => {
      if (hasFile(e)) e.preventDefault();
    };
    const drop = async (e: DragEvent) => {
      if (!hasFile(e)) return;
      e.preventDefault();
      depth.current = 0;
      const file = e.dataTransfer?.files?.[0];
      if (!file) return setOver(false);
      setBusy(true);
      try {
        const doc = await hashDocument(file);
        navigate("/verify", { state: { doc } });
      } catch (err) {
        setError(err instanceof DocumentError ? err.message : "This file could not be read.");
        setOver(false);
      } finally {
        setBusy(false);
      }
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", overFn);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", overFn);
      window.removeEventListener("drop", drop);
    };
  }, [navigate]);

  if (error && !over) {
    return (
      <div className="drop-veil" onClick={() => setError(undefined)} role="alert">
        <div className="veil-box">
          <strong>{error}</strong>
          <button className="btn secondary small">Close</button>
        </div>
      </div>
    );
  }
  if (!over) return null;
  return (
    <div className="drop-veil" aria-live="polite">
      <div className="veil-box">
        <span className="feature-icon">
          <Icon d={I.search} />
        </span>
        <strong style={{ fontSize: "1.25rem" }}>{busy ? "Checking…" : "Drop to check this document"}</strong>
        <span className="small muted">It stays on this device. Pactum looks up its fingerprint on QoreChain.</span>
      </div>
    </div>
  );
}

/* ───────────── hero ───────────── */
function Hero() {
  return (
    <section className="wrap hero">
      <div className="hero-copy">
        <span className="eyebrow">
          <span className="live-dot" style={{ color: "var(--ok)" }} /> Live on QoreChain testnet
        </span>
        <h1 className="hero-title">Sign documents a quantum computer can’t forge.</h1>
        <p className="lede">
          Pactum lets you sign agreements with ML-DSA-87, the post-quantum signature in your QoreX wallet. A smart contract on
          QoreChain checks every signature before recording it, and your file never leaves your device.
        </p>
        <div className="hero-actions">
          <Link className="btn large" to="/new">
            Start an agreement
          </Link>
          <Link className="btn large secondary" to="/verify">
            Verify a document
          </Link>
        </div>
        <ul className="hero-points">
          {["Free on testnet", "Files are never uploaded", "Verified on chain"].map((t) => (
            <li key={t}>
              <Icon d={I.check} size={16} />
              {t}
            </li>
          ))}
        </ul>
        <a className="row small" style={{ gap: 8 }} href={DEMO_VIDEO} target="_blank" rel="noreferrer">
          <Icon d={I.play} size={18} />
          Watch the 2-minute demo
        </a>
        <p className="hero-drop">Tip: drop any document on this page to check whether it was signed.</p>
      </div>
      <figure className="hero-visual card">
        <Seal seed={PACTUM.address} draw turning size="100%" label="The seal of the Pactum contract" />
        <figcaption>
          Every agreement gets a unique seal drawn from its on-chain id. This one belongs to the{" "}
          <a href={explorerAddress(PACTUM.address)} target="_blank" rel="noreferrer">
            Pactum contract
          </a>
          .
        </figcaption>
      </figure>
    </section>
  );
}

/* ───────────── features ───────────── */
const FEATURES: Array<[ReactNode, string, string]> = [
  [I.shield, "Quantum-safe signatures", "Every signature is ML-DSA-87 (NIST FIPS 204), the strongest level of the post-quantum standard."],
  [I.lock, "Your file stays private", "Your browser computes the document’s fingerprint. The file itself is never uploaded anywhere."],
  [I.chain, "Checked by a smart contract", "The Pactum contract verifies each signature with QoreChain’s pqcVerify precompile before recording it."],
  [I.file, "Proof that lasts", "Download an evidence file anyone can check later, even offline, even if a signer changes keys."],
  [I.search, "Verify any document", "Drop a file to see whether it was signed, by whom and when. No account needed."],
  [I.users, "Up to 16 signers", "Leases, freelance work, loans between friends, NDAs, board decisions, or a timestamp just for you."],
];

function Features() {
  return (
    <section className="section alt">
      <div className="wrap">
        <Reveal className="section-head center">
          <h2 className="heading">Everything you need to sign with confidence</h2>
          <p className="lede">Simple to use, and built so every claim can be checked on chain.</p>
        </Reveal>
        <div className="grid-3">
          {FEATURES.map(([icon, title, text], i) => (
            <Reveal key={title} className="card feature" delay={(i % 3) * 80}>
              <span className="feature-icon">
                <Icon d={icon} />
              </span>
              <h3>{title}</h3>
              <p>{text}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ───────────── how it works ───────────── */
const STEPS = [
  ["Add your document", "Drop the file. Your browser fingerprints it locally."],
  ["Add the signers", "Paste their QoreChain addresses and pick a deadline."],
  ["Everyone signs in QoreX", "Each signer opens the link, adds the same file and approves."],
  ["Sealed on chain", "The contract verifies every signature. When all have signed, it’s executed."],
];

function Steps() {
  return (
    <section id="how" className="section">
      <div className="wrap">
        <Reveal className="section-head center">
          <h2 className="heading">How it works</h2>
          <p className="lede">Four steps, a few minutes.</p>
        </Reveal>
        <div className="grid-4">
          {STEPS.map(([title, text], i) => (
            <Reveal key={title} className="card feature step-card" delay={i * 90}>
              <span className="num">{i + 1}</span>
              <h3>{title}</h3>
              <p>{text}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ───────────── why it matters ───────────── */
function Why() {
  const { ref, inView } = useInView<HTMLDivElement>(0.3);
  return (
    <section className="section alt">
      <div className="wrap split" style={{ alignItems: "center", gap: 40 }}>
        <Reveal className="stack">
          <h2 className="heading">Why signatures need to change</h2>
          <p className="muted">
            Leases, loans and contracts stay important for years. Today’s e-signatures rely on RSA or elliptic-curve keys, and a
            large enough quantum computer can derive those private keys from the public ones.
          </p>
          <p className="muted">
            From that day, anyone could forge a signature that looks exactly like yours, dated whenever they like. Pactum
            signatures use ML-DSA-87, which is designed to resist that attack.
          </p>
        </Reveal>
        <div ref={ref} className="card stack" style={{ gap: 22 }}>
          <div className={`timeline ${inView ? "in" : ""}`}>
            <svg viewBox="0 0 520 190" role="img" aria-label="A classical signature becomes forgeable at Q-Day; an ML-DSA-87 signature still holds.">
              <line className="axis" x1="20" y1="160" x2="500" y2="160" />
              <text className="label" x="20" y="182">
                Signed today
              </text>
              <text className="label" x="500" y="182" textAnchor="end">
                Years later
              </text>
              <line className="qline" x1="290" y1="18" x2="290" y2="160" />
              <text className="qlabel" x="298" y="32">
                Q-Day
              </text>
              <text className="lane" x="20" y="64">
                Classical signature (secp256k1)
              </text>
              <line className="classical draw" x1="20" y1="80" x2="290" y2="80" pathLength={1} />
              <line className="broken draw later" x1="290" y1="80" x2="500" y2="80" pathLength={1} />
              <text className="label" x="500" y="100" textAnchor="end" style={{ fill: "var(--bad)" }}>
                can be forged
              </text>
              <text className="lane" x="20" y="120">
                Pactum signature (ML-DSA-87)
              </text>
              <line className="pq draw" x1="20" y1="136" x2="500" y2="136" pathLength={1} />
              <text className="label" x="500" y="152" textAnchor="end" style={{ fill: "var(--brand)" }}>
                still holds
              </text>
            </svg>
          </div>
          <div className="compare">
            {[
              { name: "Classical signature", bytes: 64, color: "#8a93ad" },
              { name: "ML-DSA-87 signature", bytes: 4627, color: "var(--brand)" },
            ].map((r) => (
              <div className="bar" key={r.name}>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <span className="small" style={{ fontWeight: 600 }}>
                    {r.name}
                  </span>
                  <span className="small muted">{r.bytes.toLocaleString()} bytes</span>
                </div>
                <div className="track">
                  <div className="fill" style={{ width: inView ? `${Math.max((r.bytes / 4627) * 100, 1.5)}%` : 0, background: r.color }} />
                </div>
              </div>
            ))}
            <span className="xs faint">Drawn to scale. Every Pactum signature carries both; the contract checks the post-quantum one.</span>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ───────────── live from the contract ───────────── */
function Live() {
  const activity = useQuery({ queryKey: ["activity"], queryFn: () => pactumActivity(5), refetchInterval: 30_000 });
  const recent = useQuery({
    queryKey: ["recent", activity.data?.recent.join(",")],
    enabled: !!activity.data,
    queryFn: async () => (await Promise.all(activity.data!.recent.map((id) => getAgreement(id)))).filter((a): a is Agreement => !!a),
  });

  return (
    <section className="section">
      <div className="wrap">
        <Reveal className="section-head">
          <span className="live-dot">Live from QoreChain testnet</span>
          <h2 className="heading">Recent activity</h2>
          <p className="muted small">
            Read straight from the{" "}
            <a href={explorerAddress(PACTUM.address)} target="_blank" rel="noreferrer">
              Pactum contract
            </a>
            . Titles are not shown here.
          </p>
        </Reveal>
        <div className="stats">
          <div className="card stat">
            <div className="num">{activity.data ? activity.data.agreements.toString() : "–"}</div>
            <div className="what">Agreements recorded</div>
          </div>
          <div className="card stat">
            <div className="num">{activity.data ? activity.data.signatures.toString() : "–"}</div>
            <div className="what">ML-DSA-87 signatures verified on chain</div>
          </div>
          <div className="card stat">
            <div className="num">4,627</div>
            <div className="what">Bytes in every post-quantum signature</div>
          </div>
        </div>
        {activity.isError && <p className="small faint">QoreChain did not answer just now. The figures appear when it does.</p>}
        {activity.data && activity.data.agreements === 0n && (
          <p className="muted">
            No agreements yet. <Link to="/new">Be the first.</Link>
          </p>
        )}
        {recent.data && recent.data.length > 0 && (
          <div className="card list-card">
            <ul className="ruled">
              {recent.data.map((a) => {
                const signed = a.seals.filter((s) => s.response === Response.Signed).length;
                return (
                  <li key={a.id}>
                    <Link to={`/a/${a.id}`} className="agreement-row">
                      <Seal seed={a.id} detail="compact" microprint={false} size={40} />
                      <div style={{ minWidth: 0 }}>
                        <div className="hash" style={{ color: "var(--text)", fontWeight: 500 }}>
                          {a.id.slice(0, 14)}…{a.id.slice(-6)}
                        </div>
                        <div className="xs faint">
                          {plural(a.parties.length, "signer")}, {signed} signed, {formatRelative(fromUnix(a.createdAt))}
                        </div>
                      </div>
                      <StatusLabel status={a.status} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
