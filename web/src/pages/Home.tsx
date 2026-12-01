import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { getAddress, type Hex } from "viem";
import { StatusLabel, Tick } from "../components/Bits";
import { Reveal, RisingLines, useInView, useScrollProgress } from "../components/Motion";
import { GuillocheBand, Seal } from "../components/Seal";
import { computeAgreementId, Response, Status, type Agreement } from "../lib/agreement";
import { getAgreement, pactumActivity } from "../lib/chain";
import { explorerAddress, NETWORK, PACTUM } from "../lib/config";
import { DocumentError, hashDocument } from "../lib/document";
import { formatRelative, fromUnix, plural } from "../lib/format";

export function Home() {
  return (
    <>
      <DropAnywhere />
      <Hero />
      <QDay />
      <HowItWorks />
      <Uses />
      <Ledger />
      <Privacy />
      <Closing />
    </>
  );
}

/* ─────────────────────────── drop a document anywhere ─────────────────────────── */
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
        <div className="stack" style={{ justifyItems: "center" }}>
          <p className="display" style={{ fontSize: "clamp(1.8rem, 4vw, 2.6rem)" }}>
            {error}
          </p>
          <button className="link-btn">Close</button>
        </div>
      </div>
    );
  }
  if (!over) return null;
  return (
    <div className="drop-veil" aria-live="polite">
      <div className="stack" style={{ justifyItems: "center", gap: 14 }}>
        <p className="display">{busy ? "Fingerprinting…" : "Release to check this document"}</p>
        <p className="muted">It stays on this device. Pactum looks up its SHA-256 fingerprint on QoreChain.</p>
      </div>
    </div>
  );
}

/* ─────────────────────────── hero ─────────────────────────── */
function Hero() {
  return (
    <section className="wrap hero">
      <div className="hero-copy">
        <h1 className="display hero-title">
          <RisingLines lines={["Agreements a", "quantum computer", "can’t forge."]} />
        </h1>
        <p className="lede">
          Pactum records who signed which document with ML-DSA-87, the post-quantum signature in your QoreX wallet. A smart
          contract on QoreChain checks every signature before it records it. Your file never leaves your device.
        </p>
        <div className="hero-actions">
          <Link className="btn large sign" to="/new">
            Start an agreement
          </Link>
          <Link className="btn text large" to="/verify">
            Verify a document
          </Link>
        </div>
        <p className="hero-drop">
          <svg width="22" height="26" viewBox="0 0 22 26" aria-hidden>
            <path d="M2 1h12l6 6v18H2z M14 1v6h6" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M11 11v8m-3.5-3.5L11 19l3.5-3.5" fill="none" stroke="var(--stamp)" strokeWidth="1.4" />
          </svg>
          Or drop any document on this page to see whether it was signed.
        </p>
      </div>
      <figure className="hero-seal">
        <Seal seed={PACTUM.address} draw turning size="100%" label="The guilloché seal of the Pactum contract" />
        <figcaption className="xs faint">
          Every agreement gets its own seal, drawn from its id on chain. This one belongs to the{" "}
          <a href={explorerAddress(PACTUM.address)} target="_blank" rel="noreferrer">
            Pactum contract
          </a>
          .
        </figcaption>
      </figure>
    </section>
  );
}

/* ─────────────────────────── Q-Day: scroll-drawn timeline ─────────────────────────── */
function QDay() {
  const { ref, progress } = useScrollProgress<HTMLDivElement>(0.55);
  const x0 = 40;
  const x1 = 960;
  const q = 520;
  const head = x0 + (x1 - x0) * progress;
  const years = [2026, 2031, 2036, 2041, 2046];

  return (
    <section className="plate home-section" aria-labelledby="qday-title">
      <div className="wrap">
        <Reveal className="section-intro">
          <p className="kicker">Harvest now, forge later</p>
          <h2 id="qday-title" className="heading">
            A signature has to outlive the keys behind it.
          </h2>
          <p className="lede">
            Every public key ever published is already on record, waiting for a quantum computer large enough to break it.
            On that day, classical signatures stop proving who signed. A lease or a loan signed today has to stay provable
            long after.
          </p>
        </Reveal>

        <div className="qday" ref={ref}>
          <svg viewBox="0 0 1000 300" role="img" aria-label="Timeline: a classical signature becomes forgeable at Q-Day; an ML-DSA-87 signature still holds.">
            <defs>
              <clipPath id="qday-reveal">
                <rect x="0" y="0" width={head + 2} height="300" />
              </clipPath>
            </defs>
            <line className="axis" x1={x0} y1="252" x2={x1} y2="252" />
            {years.map((y, i) => {
              const x = x0 + ((x1 - x0) / (years.length - 1)) * i;
              return (
                <g key={y}>
                  <line className="axis" x1={x} y1="246" x2={x} y2="258" />
                  <text className="tick-label" x={x} y="282" textAnchor="middle">
                    {i === 0 ? "Signed today" : y}
                  </text>
                </g>
              );
            })}
            <line className="qline" x1={q} y1="26" x2={q} y2="252" />
            <text className="qlabel" x={q + 10} y="44">
              Q-Day
            </text>
            <text className="tick-label" x={q + 10} y="64">
              date unknown
            </text>

            <g clipPath="url(#qday-reveal)">
              <text className="lane-label strong" x={x0} y="96">
                Classical signature, secp256k1
              </text>
              <line className="classical" x1={x0} y1="112" x2={q} y2="112" />
              <line className="broken" x1={q} y1="112" x2={x1} y2="112" />
              <text className="lane-label" x={q + 14} y="140" style={{ fill: "#e8a2ad" }}>
                anyone can forge it from here
              </text>

              <text className="lane-label strong" x={x0} y="176">
                Pactum signature, ML-DSA-87
              </text>
              <line className="pq" x1={x0} y1="192" x2={x1} y2="192" />
              <text className="lane-label" x={x1} y="220" textAnchor="end" style={{ fill: "#cdbff0" }}>
                still holds
              </text>
            </g>
            {progress > 0 && progress < 1 && (
              <>
                <circle cx={Math.min(head, head < q ? head : q)} cy="112" r="4.5" fill={head < q ? "var(--plate-soft)" : "#e8a2ad"} />
                <circle cx={head} cy="192" r="5" fill="#b7a3e6" />
              </>
            )}
          </svg>
        </div>

        <div className="qday-notes">
          <Reveal as="p" delay={0}>
            <strong>4,627 bytes, not 64</strong>A classical signature is 64 bytes. An ML-DSA-87 signature is 4,627: a lattice
            signature built to resist quantum attack. Every Pactum signature carries both.
          </Reveal>
          <Reveal as="p" delay={120}>
            <strong>A NIST standard</strong>ML-DSA was published by NIST in 2024 as FIPS 204. Pactum uses its strongest
            parameter set, ML-DSA-87, through the key every QoreChain account carries.
          </Reveal>
          <Reveal as="p" delay={240}>
            <strong>Checked twice on chain</strong>QoreChain verifies the post-quantum half of every transaction, and the
            Pactum contract checks it again with the <code style={{ color: "#cdbff0" }}>pqcVerify</code> precompile.
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ─────────────────────────── how it works: a scroll story ─────────────────────────── */
const STEPS = [
  {
    title: "Add the document",
    text: "Your browser computes its SHA-256 fingerprint. The file itself is never uploaded, not even to Pactum.",
  },
  {
    title: "Name who must sign",
    text: "Their QoreChain addresses, an optional title and a deadline. All of it goes into the agreement’s id, and the id is what you sign: nobody can change a term afterwards.",
  },
  {
    title: "Everyone signs in QoreX",
    text: "Each party opens the link, adds the same file, and approves. QoreX adds an ML-DSA-87 signature to the classical one.",
  },
  {
    title: "The contract checks every signature",
    text: "Pactum rebuilds the exact bytes each wallet signed, reads the signer’s key from QoreChain’s registry and verifies it with the pqcVerify precompile.",
  },
  {
    title: "Sealed, for good",
    text: "When the last party signs, the agreement is executed. The record, the signatures and the keys that verified them stay on chain.",
  },
];

function HowItWorks() {
  const [active, setActive] = useState(0);
  const refs = useRef<Array<HTMLLIElement | null>>([]);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.step));
        }
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <section id="how" className="home-section" aria-labelledby="how-title">
      <div className="wrap">
        <Reveal className="section-intro">
          <p className="kicker">How it works</p>
          <h2 id="how-title" className="heading">
            From a file on your laptop to a signature that lasts.
          </h2>
        </Reveal>
        <div className="story">
          <ol className="story-steps">
            {STEPS.map((s, i) => (
              <li
                key={s.title}
                ref={(el) => {
                  refs.current[i] = el;
                }}
                data-step={i}
                className={`story-step ${active === i ? "active" : ""}`}
              >
                <span className="n">{i + 1}</span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
                <div className="story-inline">
                  <StepVisual step={i} />
                </div>
              </li>
            ))}
          </ol>
          <div className="story-stage" aria-hidden>
            <StepVisual key={active} step={active} />
          </div>
        </div>
      </div>
    </section>
  );
}

const SAMPLE_TEXT = "Lease agreement, Flat 4B. Signed with Pactum.";
const SAMPLE_PARTIES = [PACTUM.address, "0x115956980411D3bD9f0d2676b5D5336366C44616"] as const;

function useSampleHash(): string | undefined {
  const [hash, setHash] = useState<string>();
  useEffect(() => {
    let live = true;
    void crypto.subtle?.digest("SHA-256", new TextEncoder().encode(SAMPLE_TEXT)).then((d) => {
      if (live) setHash(`0x${Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("")}`);
    });
    return () => {
      live = false;
    };
  }, []);
  return hash;
}

/** Characters settle left to right into the real value. */
function Settling({ value, run }: { value: string; run: boolean }) {
  const [n, setN] = useState(0);
  const [, force] = useState(0);
  useEffect(() => {
    if (!run) return;
    setN(0);
    let i = 0;
    const t = setInterval(() => {
      i += 2;
      setN(i);
      force((x) => x + 1);
      if (i >= value.length) clearInterval(t);
    }, 28);
    return () => clearInterval(t);
  }, [value, run]);
  const hex = "0123456789abcdef";
  const rest = Array.from({ length: Math.max(0, value.length - n) }, () => hex[Math.floor(Math.random() * 16)]).join("");
  return (
    <span className="vis-hash">
      {value.slice(0, n)}
      <span className="unsettled">{rest}</span>
    </span>
  );
}

function StepVisual({ step }: { step: number }) {
  const { ref, inView } = useInView<HTMLDivElement>(0.4, "0px");
  const sample = useSampleHash();
  const [on, setOn] = useState(0);

  useEffect(() => {
    if (!inView || step !== 3) return;
    setOn(0);
    const timers = [1, 2, 3, 4].map((k) => setTimeout(() => setOn(k), 380 * k));
    return () => timers.forEach(clearTimeout);
  }, [inView, step]);

  let body: ReactNode = null;
  if (step === 0) {
    body = (
      <div className="vis-doc">
        <div className="sheet-glyph">
          {[90, 70, 84, 60, 76].map((w, i) => (
            <i key={i} style={{ width: `${w}%` }} />
          ))}
        </div>
        <div className="stack" style={{ gap: 6 }}>
          <span className="xs faint">SHA-256 of “{SAMPLE_TEXT}”</span>
          {sample && <Settling value={sample} run={inView} />}
        </div>
      </div>
    );
  } else if (step === 1) {
    const id = sample
      ? computeAgreementId(
          { docHash: sample as Hex, parties: SAMPLE_PARTIES.map((p) => getAddress(p)), deadline: 0n, salt: `0x${"11".repeat(32)}`, label: "" },
          NETWORK.evmChainId,
          PACTUM.address,
        )
      : undefined;
    body = (
      <div className="stack" style={{ gap: 14 }}>
        <dl className="kv" style={{ gridTemplateColumns: "110px minmax(0,1fr)" }}>
          <dt>Fingerprint</dt>
          <dd className="hash">{sample?.slice(0, 26)}…</dd>
          <dt>Parties</dt>
          <dd className="hash">2 QoreChain addresses</dd>
          <dt>Deadline</dt>
          <dd className="small">None</dd>
        </dl>
        <span className="xs faint">The agreement id: keccak256 of every term, computed in your browser</span>
        {id && <Settling value={id} run={inView} />}
      </div>
    );
  } else if (step === 2) {
    body = (
      <div className="vis-bars">
        {[
          { name: "Classical signature", algo: "secp256k1", bytes: 64, tone: "var(--ink-faint)" },
          { name: "Post-quantum signature", algo: "ML-DSA-87", bytes: 4627, tone: "var(--stamp)" },
        ].map((r) => (
          <div className="vis-bar" key={r.name}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span className="small">
                <strong>{r.name}</strong> <span className="faint">{r.algo}</span>
              </span>
              <span className="small" style={{ fontVariantNumeric: "tabular-nums" }}>
                {r.bytes.toLocaleString()} bytes
              </span>
            </div>
            <div className="track">
              <div className="fill" style={{ width: inView ? `${Math.max((r.bytes / 4627) * 100, 1.2)}%` : 0, background: r.tone }} />
            </div>
          </div>
        ))}
        <span className="xs faint">Drawn to scale. QoreX adds both to every Pactum transaction.</span>
      </div>
    );
  } else if (step === 3) {
    const rows = [
      <>The memo names this agreement and this action</>,
      <>
        The signer’s key, read from <code>pqcKeyStatus</code>
      </>,
      <>
        The signature, verified by <code>pqcVerify</code>
      </>,
      <>The native transaction, burnt so it cannot be replayed</>,
    ];
    body = (
      <ul className="vis-checks">
        {rows.map((r, i) => (
          <li key={i} className={on > i ? "on" : ""}>
            <span className="tick">{on > i && <Tick />}</span>
            <span className="small">{r}</span>
          </li>
        ))}
      </ul>
    );
  } else {
    body = (
      <div className="vis vis-sealed" style={{ position: "relative" }}>
        <div style={{ position: "relative", width: "min(260px, 70%)" }}>
          {inView && <Seal seed={PACTUM.address} stamp size="100%" />}
          {inView && <span className="stamp-ring" />}
        </div>
        <StatusLabel status={Status.Executed} />
      </div>
    );
  }

  return (
    <div ref={ref} className="vis">
      {body}
    </div>
  );
}

/* ─────────────────────────── uses ─────────────────────────── */
const USES = [
  ["A lease", "Landlord and tenant sign the same PDF. Years later, either can prove what was agreed."],
  ["Freelance work", "Agree the brief and the fee before the first hour is billed."],
  ["Money lent to a friend", "A clear record of who lent what, and when, signed by both."],
  ["Proof you had it first", "Sign alone to timestamp a design, a manuscript or an invention."],
  ["Offer letters and NDAs", "The company and the candidate sign; the letter never sits on a server."],
  ["Club and board decisions", "Up to sixteen signers on one resolution, each with their own key."],
];

function Uses() {
  return (
    <section className="home-section" style={{ paddingTop: 0 }} aria-labelledby="uses-title">
      <div className="wrap">
        <Reveal className="section-intro">
          <p className="kicker">What people sign</p>
          <h2 id="uses-title" className="heading">
            Anything you might need to prove in ten years.
          </h2>
        </Reveal>
        <ul className="uses">
          {USES.map(([t, d], i) => (
            <Reveal as="li" key={t} delay={(i % 2) * 90}>
              <h3>{t}</h3>
              <p>{d}</p>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ─────────────────────────── live from the contract ─────────────────────────── */
function Ledger() {
  const activity = useQuery({ queryKey: ["activity"], queryFn: () => pactumActivity(6), refetchInterval: 30_000 });
  const recent = useQuery({
    queryKey: ["recent", activity.data?.recent.join(",")],
    enabled: !!activity.data,
    queryFn: async () => (await Promise.all(activity.data!.recent.map((id) => getAgreement(id)))).filter((a): a is Agreement => !!a),
  });

  return (
    <section className="home-section section-rule" aria-labelledby="ledger-title" style={{ borderTop: 0 }}>
      <div className="wrap">
        <div className="ledger-head">
          <div className="section-intro" style={{ marginBottom: 0 }}>
            <span className="live-dot">Live from QoreChain testnet</span>
            <h2 id="ledger-title" className="heading">
              Read straight from the contract.
            </h2>
          </div>
          <div className="figures">
            <div className="figure">
              <span className="num">{activity.data ? activity.data.agreements.toString() : "–"}</span>
              <span className="what">agreements recorded</span>
            </div>
            <div className="figure">
              <span className="num">{activity.data ? activity.data.signatures.toString() : "–"}</span>
              <span className="what">ML-DSA-87 signatures verified on chain</span>
            </div>
          </div>
        </div>
        {activity.isError && <p className="small faint">QoreChain did not answer just now. The figures will appear when it does.</p>}
        {activity.data && activity.data.agreements === 0n && (
          <p className="muted">
            No agreements on this contract yet. <Link to="/new">The first one could be yours.</Link>
          </p>
        )}
        {recent.data && recent.data.length > 0 && (
          <ul className="ruled">
            {recent.data.map((a) => {
              const signed = a.seals.filter((s) => s.response === Response.Signed).length;
              return (
                <li key={a.id}>
                  <Link to={`/a/${a.id}`} className="agreement-row">
                    <Seal seed={a.id} detail="compact" microprint={false} size={46} />
                    <div style={{ minWidth: 0 }}>
                      <div className="hash" style={{ color: "var(--ink)" }}>
                        {a.id.slice(0, 18)}…{a.id.slice(-6)}
                      </div>
                      <div className="xs faint">
                        {plural(a.parties.length, "party", "parties")}, {signed} signed, created {formatRelative(fromUnix(a.createdAt))}
                      </div>
                    </div>
                    <StatusLabel status={a.status} />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <p className="xs faint" style={{ marginTop: 16 }}>
          Titles are not shown here, though anyone can read them on chain. Contract{" "}
          <a href={explorerAddress(PACTUM.address)} target="_blank" rel="noreferrer" className="hash">
            {PACTUM.address}
          </a>
        </p>
      </div>
    </section>
  );
}

/* ─────────────────────────── privacy ─────────────────────────── */
function Privacy() {
  return (
    <section className="home-section" style={{ paddingTop: 0 }} aria-label="Privacy">
      <div className="wrap split">
        <Reveal className="stack">
          <h2 className="heading">What goes on chain</h2>
          <ul className="uses" style={{ gridTemplateColumns: "1fr" }}>
            <li>
              <p>The document’s SHA-256 fingerprint, which reveals nothing without the file</p>
            </li>
            <li>
              <p>The parties’ QoreChain addresses, and when each one signed</p>
            </li>
            <li>
              <p>A title, only if you choose to give one</p>
            </li>
            <li>
              <p>The signed transactions and the keys that verified them</p>
            </li>
          </ul>
        </Reveal>
        <Reveal className="stack" delay={120}>
          <h2 className="heading">What never leaves your device</h2>
          <ul className="uses" style={{ gridTemplateColumns: "1fr" }}>
            <li>
              <p>The document itself. You send it to the other parties however you like.</p>
            </li>
            <li>
              <p>Your keys. QoreX signs; Pactum only ever sees the signed result.</p>
            </li>
            <li>
              <p>Anything about you. No accounts, cookies or analytics.</p>
            </li>
          </ul>
        </Reveal>
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="home-section" style={{ paddingTop: 0 }}>
      <div className="wrap">
        <GuillocheBand seed={PACTUM.address.slice(0, 20)} height={30} className="no-print" />
        <Reveal className="closing" style={{ marginTop: 48 }}>
          <p className="display">Sign something that will still be true in 2046.</p>
          <div className="hero-actions">
            <Link className="btn large sign" to="/new">
              Start an agreement
            </Link>
            <Link className="btn text large" to="/verify">
              Check a document
            </Link>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
