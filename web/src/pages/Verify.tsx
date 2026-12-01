import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import type { Hex } from "viem";
import { StatusLabel } from "../components/Bits";
import { FileCard, FileDrop } from "../components/FileDrop";
import { Seal } from "../components/Seal";
import { evmToQor, shortAddress } from "../lib/address";
import { agreementIdsForDocument, getAgreement } from "../lib/chain";
import type { HashedDocument } from "../lib/document";
import { verifyEvidence, type Evidence, type EvidenceCheck } from "../lib/evidence";
import { formatDate, fromUnix } from "../lib/format";

export function Verify() {
  return (
    <div className="wrap stack-lg" style={{ gap: 64 }}>
      <header className="stack" style={{ gap: 10 }}>
        <h1 className="title">Verify</h1>
        <p className="muted prose">
          Check whether a document was signed through Pactum, by whom and when. The file is fingerprinted on this device;
          only its fingerprint is looked up on QoreChain.
        </p>
      </header>
      <DocumentLookup />
      <EvidenceCheckSection />
    </div>
  );
}

function DocumentLookup() {
  const [doc, setDoc] = useState<HashedDocument>();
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
    <section className="stack" aria-labelledby="v-doc">
      <h2 id="v-doc" className="heading">
        Check a document
      </h2>
      {doc ? <FileCard doc={doc} onClear={() => setDoc(undefined)} /> : <FileDrop onHashed={setDoc} />}
      {doc && q.isLoading && (
        <div className="row small muted">
          <span className="spinner" aria-hidden /> Looking up this fingerprint on QoreChain…
        </div>
      )}
      {q.isError && (
        <div className="notice bad" role="alert">
          Could not reach QoreChain: {(q.error as Error).message.split("\n")[0]}
        </div>
      )}
      {q.data && q.data.length === 0 && (
        <div className="notice">
          No Pactum agreement on QoreChain testnet uses this exact file. A file that was edited in any way, even
          re-saved, has a different fingerprint.
        </div>
      )}
      {q.data && q.data.length > 0 && (
        <ul className="agreement-list">
          {q.data.map((a) => (
            <li key={a.id}>
              <Link to={`/a/${a.id}`} className="agreement-row">
                <Seal seed={a.id} detail="compact" microprint={false} size={52} />
                <div style={{ minWidth: 0 }}>
                  <div className="row-title">{a.label || "Untitled agreement"}</div>
                  <div className="xs faint">
                    Created {formatDate(fromUnix(a.createdAt))} by {shortAddress(evmToQor(a.creator))}.{" "}
                    {a.seals.filter((s) => s.response === 1).length} of {a.parties.length} signed.
                  </div>
                </div>
                <StatusLabel status={a.status} />
              </Link>
            </li>
          ))}
        </ul>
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
    <section className="stack" aria-labelledby="v-ev">
      <h2 id="v-ev" className="heading">
        Check an evidence file
      </h2>
      <p className="muted prose small">
        Evidence files are downloaded from an agreement’s page. Checking one uses no network at all: every signature is
        verified with ML-DSA-87 right here, from the raw transactions inside the file.
      </p>
      <div className="split" style={{ gap: 20 }}>
        <div className="stack" style={{ gap: 8 }}>
          <span className="small" style={{ fontWeight: 600 }}>
            Evidence file
          </span>
          {evidence ? (
            <div className="file-card" style={{ gridTemplateColumns: "1fr auto" }}>
              <div>
                <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{evidence.name}</div>
                <div className="xs faint">
                  {evidence.e.agreement.terms.label || "Untitled agreement"}, {evidence.e.responses.length} signed response
                  {evidence.e.responses.length === 1 ? "" : "s"}
                </div>
              </div>
              <button className="btn quiet" onClick={() => setEvidence(undefined)}>
                Change
              </button>
            </div>
          ) : (
            <label className="drop" style={{ minHeight: 120 }}>
              <input type="file" accept="application/json,.json" onChange={(e) => void loadEvidence(e.target.files?.[0])} />
              <span className="drop-title">Choose the evidence file</span>
              <span className="small faint">pactum-…-evidence.json</span>
            </label>
          )}
        </div>
        <div className="stack" style={{ gap: 8 }}>
          <span className="small" style={{ fontWeight: 600 }}>
            The document (optional)
          </span>
          {doc ? (
            <FileCard doc={doc} onClear={() => setDoc(undefined)} />
          ) : (
            <FileDrop compact onHashed={setDoc} title="Add it to check it matches" />
          )}
        </div>
      </div>
      <span>
        <button className="btn" disabled={!evidence || result.busy} onClick={() => void run()}>
          {result.busy ? (
            <>
              <span className="spinner" aria-hidden /> Verifying
            </>
          ) : (
            "Verify evidence"
          )}
        </button>
      </span>
      {result.error && (
        <div className="notice bad" role="alert">
          {result.error}
        </div>
      )}
      {result.checks && (
        <div className="sheet stack">
          <div className={`notice ${allOk ? "ok" : "bad"}`}>
            {allOk
              ? "Every check passed. These signatures were made by the listed parties' ML-DSA-87 keys over exactly these terms."
              : "At least one check failed. Do not rely on this evidence file."}
          </div>
          <ul className="checks">
            {result.checks.map((c, i) => (
              <li key={i} className={`check ${c.ok ? "pass" : "fail"}`}>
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
            The public keys come from the file. To confirm they are the parties' registered keys, open the agreement on
            Pactum and verify a signature there, which reads the keys from QoreChain.
          </p>
        </div>
      )}
    </section>
  );
}
