import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "react-router-dom";
import { getAddress, type Hex } from "viem";
import { ActionProgress, useAction } from "../components/ActionRunner";
import { Hash, Note, Skeleton, StatusLabel } from "../components/Bits";
import { FileDrop } from "../components/FileDrop";
import { GuillocheFrame } from "../components/GuillocheFrame";
import { preflight } from "../components/preflight";
import { QrCode, ShareLink, SignatureProof } from "../components/Proof";
import { Seal } from "../components/Seal";
import { ConnectPrompt, useWallet } from "../components/Wallet";
import { evmToQor, shortAddress } from "../lib/address";
import { Response, Status, ZERO_HASH, type Action, type Agreement } from "../lib/agreement";
import { getAgreement, publicClient } from "../lib/chain";
import { PACTUM } from "../lib/config";
import { buildEvidence, evidenceFileName } from "../lib/evidence";
import { formatDateTime, formatRelative, fromUnix, plural } from "../lib/format";
import { pendingFor, pendingTerms, removePending, type PendingAction } from "../lib/pending";
import { actionFor } from "../lib/verify";

const ID_RE = /^0x[0-9a-fA-F]{64}$/;

export function AgreementPage() {
  const params = useParams();
  const id = (params.id ?? "").toLowerCase() as Hex;
  const location = useLocation();
  const justCreated = (location.state as { justCreated?: boolean } | null)?.justCreated;

  const q = useQuery({
    queryKey: ["agreement", id],
    queryFn: () => getAgreement(id),
    enabled: ID_RE.test(id),
    refetchInterval: (query) => (query.state.data?.status === Status.Open ? 12_000 : false),
  });

  if (!ID_RE.test(id)) return <Missing text="This link does not contain a valid agreement id." />;
  if (q.isLoading) return <Loading />;
  if (q.isError) {
    return (
      <div className="wrap page">
        <Note tone="bad" role="alert">
          <span>Could not read the agreement from QoreChain: {(q.error as Error).message.split("\n")[0]}</span>
          <span>
            <button className="link-btn" onClick={() => void q.refetch()}>
              Try again
            </button>
          </span>
        </Note>
      </div>
    );
  }
  if (!q.data) return <NotOnChain id={id} onSealed={() => void q.refetch()} />;
  return <AgreementView a={q.data} justCreated={!!justCreated} />;
}

function Loading() {
  return (
    <div className="wrap page agreement-grid" aria-busy>
      <div className="certificate stack">
        <Skeleton width="30%" />
        <Skeleton width="70%" height={44} />
        <Skeleton height={140} />
      </div>
      <Skeleton height={260} />
    </div>
  );
}

function Missing({ text }: { text: string }) {
  return (
    <div className="wrap page stack" style={{ maxWidth: 680 }}>
      <h1 className="title">Agreement not found</h1>
      <p className="lede">{text}</p>
      <p>
        <Link to="/verify">Look it up from the document instead</Link>
      </p>
    </div>
  );
}

/** Not on chain: maybe this browser signed its creation but sealing never finished. */
function NotOnChain({ id, onSealed }: { id: Hex; onSealed(): void }) {
  const { account } = useWallet();
  const pending = pendingFor(id).find((p) => p.action === "create");
  const action = useAction(() => onSealed());
  if (!pending) return <Missing text="No agreement with this id exists on QoreChain testnet. Check that the link is complete." />;
  const terms = pendingTerms(pending);
  const resume = () => void action.resume({ address: account?.address ?? "", action: "create", agreementId: id, terms }, pending.txHash);
  return (
    <div className="wrap page stack" style={{ maxWidth: 680 }}>
      <h1 className="title">Signed, not sealed yet</h1>
      <p className="lede">
        This browser signed the creation of this agreement in QoreX (transaction {pending.txHash.slice(0, 12)}…), but the
        contract has not recorded it yet.
      </p>
      {action.state.phase === "idle" ? (
        <span>
          <button className="btn sign" onClick={resume}>
            Finish sealing
          </button>
        </span>
      ) : (
        <ActionProgress state={action.state} action="create" onRetrySeal={resume} />
      )}
    </div>
  );
}

function timelineText(a: Agreement): string | undefined {
  const closed = a.closedAt > 0n ? formatDateTime(fromUnix(a.closedAt)) : undefined;
  switch (a.status) {
    case Status.Executed:
      return closed && `Executed ${closed}, when the last party signed`;
    case Status.Declined:
      return closed && `Declined ${closed}`;
    case Status.Cancelled:
      return closed && `Withdrawn by the creator ${closed}`;
    case Status.Expired:
      return `Expired ${formatDateTime(fromUnix(a.deadline))} before everyone signed`;
    case Status.Open:
      if (a.deadline === 0n) return "Open for signatures, with no deadline";
      return `Open for signatures until ${formatDateTime(fromUnix(a.deadline))} (${formatRelative(fromUnix(a.deadline))})`;
    default:
      return undefined;
  }
}

function AgreementView({ a, justCreated }: { a: Agreement; justCreated: boolean }) {
  const { account } = useWallet();
  const qc = useQueryClient();
  const refetch = () => void qc.invalidateQueries({ queryKey: ["agreement", a.id] });

  const url = `${window.location.origin}/a/${a.id}`;
  const signed = a.seals.filter((s) => s.response === Response.Signed).length;
  const myIndex = account ? a.parties.findIndex((p) => p === getAddress(account.evm)) : -1;
  const iAmCreator = account ? getAddress(account.evm) === a.creator : false;

  // Press the seal in when a signature has just landed (or on creation).
  const seen = useRef(a.signedCount);
  const [stampKey, setStampKey] = useState(justCreated ? 1 : 0);
  useEffect(() => {
    if (a.signedCount > seen.current) setStampKey((k) => k + 1);
    seen.current = a.signedCount;
  }, [a.signedCount]);

  return (
    <div className="wrap page stack-lg">
      {justCreated && (
        <Note tone="ok" role="status">
          <strong>Agreement created. Your signature is verified and sealed on chain.</strong>
          {a.parties.length > 1 && <span>Send the link to the other {plural(a.parties.length - 1, "party", "parties")}.</span>}
        </Note>
      )}

      <div className="agreement-grid">
        <article className="certificate stack-lg" aria-labelledby="agreement-title">
          <GuillocheFrame seed={a.id} />
          <header className="stack" style={{ gap: 12 }}>
            <StatusLabel status={a.status} />
            <h1 id="agreement-title" className="title" style={{ overflowWrap: "anywhere" }}>
              {a.label || "Untitled agreement"}
            </h1>
            <p className="muted small">
              Created {formatDateTime(fromUnix(a.createdAt))} by <span className="hash">{shortAddress(evmToQor(a.creator), 12, 6)}</span>.{" "}
              {signed} of {a.parties.length} signed.
              {timelineText(a) && (
                <>
                  <br />
                  {timelineText(a)}.
                </>
              )}
            </p>
          </header>

          <section className="stack" style={{ gap: 14 }}>
            <h2 className="subheading">Document</h2>
            <dl className="kv">
              <dt>SHA-256 fingerprint</dt>
              <dd>
                <Hash value={a.docHash} />
              </dd>
              <dt>Agreement id</dt>
              <dd>
                <Hash value={a.id} />
              </dd>
            </dl>
            <DocumentCheck docHash={a.docHash} />
          </section>

          <section className="stack" style={{ gap: 2 }}>
            <h2 className="subheading">Parties</h2>
            <ol className="parties">
              {a.parties.map((p, i) => (
                <PartyRow key={p} a={a} party={p} index={i} isMe={i === myIndex} />
              ))}
            </ol>
          </section>

          {a.status === Status.Cancelled && a.cancelTx !== ZERO_HASH && (
            <section className="stack" style={{ gap: 8 }}>
              <h2 className="subheading">Withdrawn</h2>
              <p className="small muted">The creator withdrew this agreement on {formatDateTime(fromUnix(a.closedAt))}, with a signature.</p>
              <SignatureProof agreement={a} party={a.creator} action="cancel" nativeTx={a.cancelTx} block={a.cancelBlock} keyHash={a.cancelKeyHash} />
            </section>
          )}

          <section className="print-only">
            <div className="row" style={{ alignItems: "center", gap: 18 }}>
              <QrCode url={url} size={96} label="Scan to verify" />
              <div className="xs">
                Scan to verify this agreement on QoreChain:
                <br />
                <span className="hash">{url}</span>
                <br />
                Contract {PACTUM.address}, QoreChain testnet.
              </div>
            </div>
          </section>
        </article>

        <aside className="stack-lg">
          <div className="seal-stage">
            <Seal key={stampKey} seed={a.id} size="100%" stamp={stampKey > 0} />
            {stampKey > 0 && <span key={`ring-${stampKey}`} className="stamp-ring" />}
          </div>

          <section className="card stack no-print">
            <h2 className="card-title">Your part</h2>
            <YourPart a={a} myIndex={myIndex} iAmCreator={iAmCreator} onDone={refetch} />
          </section>

          {a.status === Status.Open && a.parties.length > 1 && (
            <section className="card stack no-print">
              <h2 className="card-title">Share with the other signers</h2>
              <ShareLink url={url} />
            </section>
          )}

          <section className="card stack no-print">
            <h2 className="card-title">Keep a record</h2>
            <p className="small muted">
              The evidence file holds the raw signed transactions and the exact keys that verified them, so anyone can re-check
              every signature later, even without QoreChain.
            </p>
            <div className="row">
              <EvidenceButton a={a} />
              <button className="btn secondary" onClick={() => window.print()}>
                Print the certificate
              </button>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function PartyRow({ a, party, index, isMe }: { a: Agreement; party: `0x${string}`; index: number; isMe: boolean }) {
  const seal = a.seals[index];
  const role = [index === 0 ? "Creator" : undefined, isMe ? "You" : undefined].filter(Boolean).join(", ");
  const state =
    seal.response === Response.Signed
      ? { cls: "signed", text: "Signed" }
      : seal.response === Response.Declined
        ? { cls: "declined", text: "Declined" }
        : a.status === Status.Open
          ? { cls: "pending", text: "Waiting" }
          : { cls: "pending", text: "Did not sign" };

  return (
    <li className="party">
      <div style={{ minWidth: 0 }}>
        <div className="who">{evmToQor(party)}</div>
        {role && <div className="role">{role}</div>}
      </div>
      <div className={`state ${state.cls}`}>{state.text}</div>
      {seal.response !== Response.Pending && (
        <div className="meta">
          <span>Sealed {formatDateTime(fromUnix(seal.sealedAt))}</span>
          <SignatureProof
            agreement={a}
            party={party}
            action={actionFor(a, party, seal.response)}
            nativeTx={seal.nativeTx}
            block={seal.sealedBlock}
            keyHash={seal.keyHash}
          />
        </div>
      )}
    </li>
  );
}

function DocumentCheck({ docHash }: { docHash: Hex }) {
  const [result, setResult] = useState<{ name: string; match: boolean }>();
  if (result) {
    return (
      <div className="no-print">
        <Note tone={result.match ? "ok" : "bad"} role="status">
          {result.match ? (
            <span>
              <strong>{result.name} matches.</strong> It is byte-for-byte the document in this agreement.
            </span>
          ) : (
            <span>
              <strong>{result.name} does not match.</strong> It is not the document in this agreement, not even an edited
              version of it: any change gives a different fingerprint.
            </span>
          )}
          <span>
            <button className="link-btn" onClick={() => setResult(undefined)}>
              Check another file
            </button>
          </span>
        </Note>
      </div>
    );
  }
  return (
    <div className="no-print">
      <FileDrop
        compact
        title="Check a file against this agreement"
        onHashed={(d) => setResult({ name: d.name, match: d.hash.toLowerCase() === docHash.toLowerCase() })}
      />
    </div>
  );
}

function YourPart({ a, myIndex, iAmCreator, onDone }: { a: Agreement; myIndex: number; iAmCreator: boolean; onDone(): void }) {
  const { account, refresh } = useWallet();
  const [docOk, setDocOk] = useState(false);
  const [docError, setDocError] = useState<string>();
  const [confirm, setConfirm] = useState<Action>();
  const [check, setCheck] = useState<{ busy: boolean; error?: ReactNode }>({ busy: false });
  const action = useAction(() => onDone());
  const [current, setCurrent] = useState<Action>("sign");

  // Signatures this browser made that never got sealed.
  const [resumable, setResumable] = useState<PendingAction[]>([]);
  useEffect(() => {
    let live = true;
    (async () => {
      const mine = pendingFor(a.id).filter((p) => p.action !== "create");
      const open: PendingAction[] = [];
      for (const p of mine) {
        const used = await publicClient
          .readContract({ address: PACTUM.address, abi: PACTUM.abi, functionName: "nativeTxUsed", args: [`0x${p.txHash.toLowerCase()}`] })
          .catch(() => false);
        if (used) removePending(p.txHash);
        else open.push(p);
      }
      if (live) setResumable(open);
    })();
    return () => {
      live = false;
    };
  }, [a.id, a.signedCount, a.status]);

  if (!account) return <ConnectPrompt reason="Connect QoreX to sign, if you are a party to this agreement." />;

  async function go(act: Action) {
    setConfirm(undefined);
    setCheck({ busy: true });
    const now = await refresh();
    if (!now || now.address !== account!.address) {
      return setCheck({ busy: false, error: "Your active QoreX account changed. Reload the page to continue with it." });
    }
    try {
      const problem = await preflight(now);
      if (problem) return setCheck({ busy: false, error: problem });
    } catch (err) {
      return setCheck({ busy: false, error: `Could not reach QoreChain: ${(err as Error).message.split("\n")[0]}` });
    }
    setCheck({ busy: false });
    setCurrent(act);
    await action.run({ address: now.address, action: act, agreementId: a.id });
  }

  const progress =
    action.state.phase !== "idle" ? (
      <ActionProgress
        state={action.state}
        action={current}
        onRetrySeal={() => action.state.txHash && void action.resume({ address: account.address, action: current, agreementId: a.id }, action.state.txHash)}
      />
    ) : null;

  const resumeBlock = resumable.length > 0 && action.state.phase === "idle" && (
    <Note tone="warn">
      <strong>A response you signed in this browser is on QoreChain but not sealed yet.</strong>
      <span>
        <button
          className="btn"
          onClick={() => {
            const p = resumable[0];
            setCurrent(p.action);
            void action.resume({ address: account.address, action: p.action, agreementId: a.id }, p.txHash);
          }}
        >
          Finish sealing
        </button>
      </span>
    </Note>
  );

  if (myIndex < 0) {
    return (
      <p className="small muted">
        Your connected account <span className="hash">{shortAddress(account.address)}</span> is not a party to this agreement.
        Anyone can still verify it.
      </p>
    );
  }

  const seal = a.seals[myIndex];
  const errorBlock = check.error && (
    <Note tone="bad" role="alert">
      {check.error}
    </Note>
  );

  if (seal.response !== Response.Pending) {
    return (
      <div className="stack">
        <p className="small">
          {seal.response === Response.Signed
            ? `You signed on ${formatDateTime(fromUnix(seal.sealedAt))}. Your signature is sealed on chain.`
            : `You declined on ${formatDateTime(fromUnix(seal.sealedAt))}.`}
        </p>
        {iAmCreator && a.status === Status.Open && action.state.phase === "idle" && (
          <>
            {confirm === "cancel" ? (
              <Note tone="warn">
                <span>Withdrawing closes the agreement for everyone. It cannot be reopened.</span>
                <span className="row">
                  <button className="btn danger" onClick={() => void go("cancel")}>
                    Withdraw for good
                  </button>
                  <button className="link-btn" onClick={() => setConfirm(undefined)}>
                    Keep it open
                  </button>
                </span>
              </Note>
            ) : (
              <span>
                <button className="link-btn danger" disabled={check.busy} onClick={() => setConfirm("cancel")}>
                  Withdraw this agreement
                </button>
              </span>
            )}
          </>
        )}
        {errorBlock}
        {resumeBlock}
        {progress}
      </div>
    );
  }

  if (a.status !== Status.Open) {
    return <p className="small muted">This agreement is closed and no longer accepts signatures.</p>;
  }

  return (
    <div className="stack">
      {!docOk ? (
        <>
          <p className="small">
            You are asked to sign. First add your copy of the document: Pactum checks, on this device, that it is exactly the one
            in this agreement.
          </p>
          <FileDrop
            compact
            title="Add your copy of the document"
            onHashed={(d) => {
              if (d.hash.toLowerCase() === a.docHash.toLowerCase()) {
                setDocOk(true);
                setDocError(undefined);
              } else {
                setDocError(`${d.name} is not the document in this agreement. Ask the creator for the exact file.`);
              }
            }}
          />
          {docError && (
            <Note tone="bad" role="alert">
              {docError}
            </Note>
          )}
        </>
      ) : (
        <Note tone="ok">Your copy matches the agreement’s fingerprint.</Note>
      )}

      {docOk && action.state.phase === "idle" && confirm !== "decline" && (
        <div className="row">
          <button className="btn sign large" disabled={check.busy} onClick={() => void go("sign")}>
            {check.busy ? (
              <>
                <span className="spinner" aria-hidden style={{ borderTopColor: "#fff" }} /> Checking
              </>
            ) : (
              "Sign agreement"
            )}
          </button>
          <button className="btn secondary large" disabled={check.busy} onClick={() => setConfirm("decline")}>
            Decline
          </button>
        </div>
      )}
      {confirm === "decline" && action.state.phase === "idle" && (
        <Note tone="warn">
          <span>Declining closes the agreement for everyone, and is recorded on chain with your signature.</span>
          <span className="row">
            <button className="btn danger" onClick={() => void go("decline")}>
              Decline for good
            </button>
            <button className="link-btn" onClick={() => setConfirm(undefined)}>
              Go back
            </button>
          </span>
        </Note>
      )}
      {errorBlock}
      {resumeBlock}
      {progress}
    </div>
  );
}

function EvidenceButton({ a }: { a: Agreement }) {
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false });
  async function download() {
    setState({ busy: true });
    try {
      const e = await buildEvidence(a);
      const blob = new Blob([JSON.stringify(e, null, 2)], { type: "application/json" });
      const href = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = href;
      link.download = evidenceFileName(e);
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 2000);
      setState({ busy: false });
    } catch (err) {
      setState({ busy: false, error: (err as Error).message.split("\n")[0] });
    }
  }
  return (
    <>
      <button className="btn" disabled={state.busy} onClick={() => void download()}>
        {state.busy ? (
          <>
            <span className="spinner" aria-hidden style={{ borderTopColor: "#fff" }} /> Collecting proofs
          </>
        ) : (
          "Download evidence file"
        )}
      </button>
      {state.error && (
        <Note tone="bad" role="alert">
          {state.error}
        </Note>
      )}
    </>
  );
}
