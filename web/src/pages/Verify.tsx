import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import type { Hex } from "viem";
import { Note, StatusLabel } from "../components/Bits";
import { FileCard, FileDrop } from "../components/FileDrop";
import { Reveal } from "../components/Motion";
import { Seal } from "../components/Seal";
import { evmToQor, shortAddress } from "../lib/address";
import { Response } from "../lib/agreement";
import { agreementIdsForDocument, getAgreement } from "../lib/chain";
import type { HashedDocument } from "../lib/document";
import { verifyEvidence, type Evidence, type EvidenceCheck } from "../lib/evidence";
import { formatDate, fromUnix } from "../lib/format";

export function Verify() {
  const location = useLocation();
  const dropped = (location.state as { doc?: HashedDocument } | null)?.doc;
  return (
    <div className="wrap page stack-lg" style={{ gap: "clamp(56px, 8vw, 96px)" }}>
      <header className="page-head" style={{ marginBottom: 0 }}>
        <h1 className="title">Verify</h1>
        <p className="lede">
          Check whether a document was signed through Pactum, by whom and when. The file is fingerprinted on this device; only
          its fingerprint is looked up on QoreChain.
        </p>
      </header>
      <DocumentLookup initial={dropped} />
      <EvidenceCheckSection />
    </div>
  );
}

function DocumentLookup({ initial }: { initial?: HashedDocument }) {
  const [doc, setDoc] = useState<HashedDocument | undefined>(initial);
  const q = useQuery({
    queryKey: ["byDocument", doc?.hash],
    enabled: !!doc,
    queryFn: async () => {
      const ids = await agreementIdsForDocument(doc!.hash);
      const all = await Promise.all(ids.map((id) => getAgreement(id)));
      return all.filter((a): a is NonNullable<typeof a> => !!a).reverse();
    },
  });

  return (
    <section className="card form-card" aria-labelledby="v-doc">
      <h2 id="v-doc" className="heading">
        Check a document
      </h2>
      {doc ? <FileCard doc={doc} onClear={() => setDoc(undefined)} /> : <FileDrop onHashed={setDoc} />}
      {doc && q.isLoading && (
        <div className="row small muted" style={{ gap: 10 }}>
          <span className="spinner" aria-hidden /> Looking up this fingerprint on QoreChain…
        </div>
      )}
      {q.isError && (
        <Note tone="bad" role="alert">
          Could not reach QoreChain: {(q.error as Error).message.split("\n")[0]}
        </Note>
      )}
      {q.data && q.data.length === 0 && (
        <Note>
          <strong>No Pactum agreement uses this exact file.</strong>
          <span>A file that was edited in any way, even re-saved, has a different fingerprint.</span>
        </Note>
      )}
      {q.data && q.data.length > 0 && (
        <Reveal>
          <p className="small muted" style={{ marginBottom: 6 }}>
            Signed in {q.data.length === 1 ? "one agreement" : `${q.data.length} agreements`}:
          </p>
          <div className="card list-card"><ul className="ruled">
            {q.data.map((a) => (
              <li key={a.id}>
                <Link to={`/a/${a.id}`} className="agreement-row">
                  <Seal seed={a.id} detail="compact" microprint={false} size={50} />
                  <div style={{ minWidth: 0 }}>
                    <div className="row-title">{a.label || "Untitled agreement"}</div>
                    <div className="xs faint">
                      Created {formatDate(fromUnix(a.createdAt))} by {shortAddress(evmToQor(a.creator))}.{" "}
                      {a.seals.filter((s) => s.response === Response.Signed).length} of {a.parties.length} signed.
                    </div>
                  </div>
                  <StatusLabel status={a.status} />
                </Link>
              </li>
            ))}
          </ul></div>
        </Reveal>
      )}
    </section>
  );
}

function EvidenceCheckSection() {
  const [evidence, setEvidence] = useState<{ name: string; e: Evidence }>();
  const [doc, setDoc] = useState<HashedDocument>();
  const [result, setResult] = useState<{ busy: boolean; checks?: EvidenceCheck[]; error?: string }>({ busy: false });

  async function loadEvidence(file: File | undefined) {
    setResult({ busy: false });
    if (!file) return;
    try {
      const e = JSON.parse(await file.text()) as Evidence;
      if (e.format !== "pactum-evidence/1") throw new Error();
      setEvidence({ name: file.name, e });
    } catch {
      setResult({ busy: false, error: `${file.name} is not a Pactum evidence file.` });
    }
  }

  async function run() {
    if (!evidence) return;
    setResult({ busy: true });
    try {
      setResult({ busy: false, checks: await verifyEvidence(evidence.e, doc?.hash as Hex | undefined) });
    } catch (err) {
      setResult({ busy: false, error: (err as Error).message });
    }
  }

  const allOk = result.checks?.every((c) => c.ok);

  return (
    <section className="card form-card" aria-labelledby="v-ev">
      <h2 id="v-ev" className="heading">
        Check an evidence file
      </h2>
      <p className="muted prose">
        Evidence files are downloaded from an agreement’s page. Checking one uses no network at all: every signature is
        verified with ML-DSA-87 right here, from the raw transactions and keys inside the file.
      </p>
      <div className="split" style={{ gap: 28 }}>
        <div className="stack" style={{ gap: 4 }}>
          <span className="subheading">The evidence file</span>
          {evidence ? (
            <div className="file-line" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
              <div>
                <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{evidence.name}</div>
                <div className="xs faint">
                  {evidence.e.agreement.terms.label || "Untitled agreement"}, {evidence.e.responses.length} signed response
                  {evidence.e.responses.length === 1 ? "" : "s"}
                </div>
              </div>
              <button className="link-btn" onClick={() => setEvidence(undefined)}>
                Change
              </button>
            </div>
          ) : (
            <label className="dropzone compact">
              <input type="file" accept="application/json,.json" onChange={(e) => void loadEvidence(e.target.files?.[0])} />
              <span className="dz-title">Choose the evidence file or <span>browse</span></span>
              <span className="dz-hint">pactum-…-evidence.json, from an agreement page</span>
            </label>
          )}
        </div>
        <div className="stack" style={{ gap: 4 }}>
          <span className="subheading">The document, if you have it</span>
          {doc ? <FileCard doc={doc} onClear={() => setDoc(undefined)} /> : <FileDrop compact onHashed={setDoc} title="Add it to check it matches" />}
        </div>
      </div>
      <span>
        <button className="btn" disabled={!evidence || result.busy} onClick={() => void run()}>
          {result.busy ? (
            <>
              <span className="spinner" aria-hidden style={{ borderTopColor: "#fff" }} /> Verifying
            </>
          ) : (
            "Verify evidence"
          )}
        </button>
      </span>
      {result.error && (
        <Note tone="bad" role="alert">
          {result.error}
        </Note>
      )}
      {result.checks && (
        <div className="stack" style={{ gap: 18 }}>
          <Note tone={allOk ? "ok" : "bad"}>
            <strong>
              {allOk
                ? "Every check passed. These signatures were made by the listed parties’ ML-DSA-87 keys over exactly these terms."
                : "At least one check failed. Do not rely on this evidence file."}
            </strong>
          </Note>
          <ul className="checks">
            {result.checks.map((c, i) => (
              <li key={i} className={`check ${c.ok ? "pass" : "fail"}`} style={{ animationDelay: `${i * 90}ms` }}>
                <span className="tick" aria-hidden>
                  {c.ok ? "✓" : "✕"}
                </span>
                <div>
                  <div className="check-title">{c.title}</div>
                  <div className="check-detail">{c.detail}</div>
                </div>
              </li>
            ))}
          </ul>
          <p className="xs faint">
            The keys come from the file, as the contract recorded them. To tie them to the parties on QoreChain, open the
            agreement here and verify a signature: that reads them from the contract’s own records.
          </p>
        </div>
      )}
    </section>
  );
}
