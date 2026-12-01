import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "react-router-dom";
import { getAddress, type Hex } from "viem";
import { ActionProgress, useAction } from "../components/ActionRunner";
import { Hash, Skeleton, StatusLabel } from "../components/Bits";
import { FileDrop } from "../components/FileDrop";
import { GuillocheFrame } from "../components/GuillocheFrame";
import { preflight } from "../components/preflight";
import { ShareLink, SignatureProof } from "../components/Proof";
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

  if (!ID_RE.test(id)) {
    return <Missing text="This link does not contain a valid agreement id." />;
  }
  if (q.isLoading) return <Loading />;
  if (q.isError) {
    return (
      <div className="wrap">
        <div className="notice bad" role="alert">
          Could not read the agreement from QoreChain: {(q.error as Error).message.split("\n")[0]}{" "}
          <button className="btn quiet" onClick={() => void q.refetch()}>
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!q.data) return <NotOnChain id={id} onSealed={() => void q.refetch()} />;
  return <AgreementView a={q.data} justCreated={!!justCreated} />;
}

function Loading() {
  return (
    <div className="wrap agreement-grid" aria-busy>
      <div className="certificate stack">
        <Skeleton width="60%" height={40} />
        <Skeleton width="30%" />
        <Skeleton height={120} />
      </div>
      <div className="stack">
        <Skeleton height={220} />
      </div>
    </div>
  );
}

function Missing({ text }: { text: string }) {
  return (
    <div className="wrap stack" style={{ maxWidth: 640 }}>
      <h1 className="title">Agreement not found</h1>
      <p className="muted">{text}</p>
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
  if (!pending) {
    return <Missing text="No agreement with this id exists on QoreChain testnet. Check that the link is complete." />;
  }
  const terms = pendingTerms(pending);
  return (
    <div className="wrap stack" style={{ maxWidth: 680 }}>
      <h1 className="title">Signed, not sealed yet</h1>
      <p className="muted">
        This browser signed the creation of this agreement in QoreX (transaction {pending.txHash.slice(0, 12)}…), but the
        contract has not recorded it yet.
      </p>
      {action.state.phase === "idle" ? (
        <span>
          <button
            className="btn sign"
            onClick={() => void action.resume({ address: account?.address ?? "", action: "create", agreementId: id, terms }, pending.txHash)}
          >
            Finish sealing
          </button>
        </span>
      ) : (
        <ActionProgress state={action.state} action="create" onRetrySeal={() => void action.resume({ address: account?.address ?? "", action: "create", agreementId: id, terms }, pending.txHash)} />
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

  return (
    <div className="wrap stack-lg">
      {justCreated && (
        <div className="notice ok no-print" role="status">
          <div className="notice-body">
            <strong>Agreement created. Your signature is verified and sealed on chain.</strong>
            {a.parties.length > 1 && <span>Send the link below to the other {plural(a.parties.length - 1, "party", "parties")}.</span>}
          </div>
        </div>
      )}

      <div className="agreement-grid">
        <article className="certificate stack-lg" aria-labelledby="agreement-title">
          <GuillocheFrame seed={a.id} />
          <header className="stack" style={{ gap: 10 }}>
            <StatusLabel status={a.status} />
            <h1 id="agreement-title" className="title" style={{ overflowWrap: "anywhere" }}>
              {a.label || "Untitled agreement"}
            </h1>
            <p className="muted small">
              Created {formatDateTime(fromUnix(a.createdAt))} by{" "}
              <span className="hash">{shortAddress(evmToQor(a.creator), 12, 6)}</span>. {signed} of {a.parties.length} signed.
              {timelineText(a) && (
                <>
                  <br />
                  {timelineText(a)}.
                </>
              )}
            </p>
          </header>

          <section className="stack" style={{ gap: 12 }}>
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

          <section className="stack" style={{ gap: 4 }}>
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
              <p className="small muted">The creator withdrew this agreement on {formatDateTime(fromUnix(a.closedAt))}.</p>
              <SignatureProof agreement={a} party={a.creator} action="cancel" nativeTx={a.cancelTx} />
            </section>
          )}
        </article>

        <aside className="stack-lg no-print-aside">
          <div style={{ width: "min(260px, 80%)", margin: "0 auto" }}>
            <Seal seed={a.id} size="100%" />
          </div>

          <div className="action-panel stack no-print">
            <h2 className="subheading">Your part</h2>
            <YourPart a={a} myIndex={myIndex} iAmCreator={iAmCreator} onDone={refetch} />
          </div>

          {a.status === Status.Open && a.parties.length > 1 && (
            <div className="side-section stack no-print">
              <h2 className="subheading">Share</h2>
              <ShareLink url={url} />
            </div>
          )}

          <div className="side-section stack no-print">
            <h2 className="subheading">Keep a record</h2>
            <p className="small muted">
              The evidence file holds the raw signed transactions and public keys, so anyone can re-check every signature
              later, even without QoreChain.
            </p>
            <div className="row">
              <EvidenceButton a={a} />
              <button className="btn secondary" onClick={() => window.print()}>
                Print certificate
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function PartyRow({ a, party, index, isMe }: { a: Agreement; party: `0x${string}`; index: number; isMe: boolean }) {
  const seal = a.seals[index];
  const qor = evmToQor(party);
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
        <div className="who">{qor}</div>
        {role && <div className="role">{role}</div>}
      </div>
      <div className={`state ${state.cls}`}>{state.text}</div>
      {seal.response !== Response.Pending && (
        <div className="meta">
          <span>Sealed {formatDateTime(fromUnix(seal.sealedAt))}</span>
          <div style={{ width: "100%" }}>
            <SignatureProof
              agreement={a}
              party={party}
              action={actionFor(a, party, seal.response)}
              nativeTx={seal.nativeTx}
              sealedBlock={seal.sealedBlock}
            />
          </div>
        </div>
      )}
    </li>
  );
}

function DocumentCheck({ docHash }: { docHash: Hex }) {
  const [result, setResult] = useState<{ name: string; match: boolean }>();
  return (
    <div className="stack no-print" style={{ gap: 8 }}>
      {result ? (
        <div className={`notice ${result.match ? "ok" : "bad"}`} role="status">
          <div className="notice-body">
            <span>
              {result.match ? (
                <>
                  <strong>{result.name} matches.</strong> It is byte-for-byte the document in this agreement.
                </>
              ) : (
                <>
                  <strong>{result.name} does not match.</strong> It is not the document in this agreement, not even an
                  edited version of it: any change gives a different fingerprint.
                </>
              )}
            </span>
            <span>
              <button className="btn quiet" onClick={() => setResult(undefined)}>
                Check another file
              </button>
            </span>
          </div>
        </div>
      ) : (
        <FileDrop
          compact
          title="Check a file against this agreement"
          onHashed={(d) => setResult({ name: d.name, match: d.hash.toLowerCase() === docHash.toLowerCase() })}
        />
      )}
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
    <div className="notice warn">
      <div className="notice-body">
        <span>
          <strong>A response you signed in this browser is on QoreChain but not sealed yet.</strong>
        </span>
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
      </div>
    </div>
  );

  if (myIndex < 0) {
    return (
      <p className="small muted">
        Your connected account <span className="hash">{shortAddress(account.address)}</span> is not a party to this
        agreement. Anyone can still verify it.
      </p>
    );
  }

  const seal = a.seals[myIndex];
  const errorBlock = check.error && (
    <div className="notice bad" role="alert">
      <div className="notice-body">{check.error}</div>
    </div>
  );

  if (seal.response !== Response.Pending) {
    return (
      <div className="stack">
        <p className="small">
          {seal.response === Response.Signed
            ? `You signed on ${formatDateTime(fromUnix(seal.sealedAt))}. Your signature is sealed on chain.`
            : `You declined on ${formatDateTime(fromUnix(seal.sealedAt))}.`}
        </p>
        {iAmCreator && a.status === Status.Open && (
          <>
            {confirm === "cancel" ? (
              <div className="notice warn">
                <div className="notice-body">
                  <span>Withdrawing closes the agreement for everyone. It cannot be reopened.</span>
                  <span className="row">
                    <button className="btn danger" onClick={() => void go("cancel")}>
                      Withdraw for good
                    </button>
                    <button className="btn quiet" onClick={() => setConfirm(undefined)}>
                      Keep it open
                    </button>
                  </span>
                </div>
              </div>
            ) : (
              action.state.phase === "idle" && (
                <span>
                  <button className="btn danger" disabled={check.busy} onClick={() => setConfirm("cancel")}>
                    Withdraw agreement
                  </button>
                </span>
              )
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
            You are asked to sign. First add your copy of the document: Pactum checks it is exactly the one in this
            agreement, on this device.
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
            <div className="notice bad" role="alert">
              {docError}
            </div>
          )}
        </>
      ) : (
        <div className="notice ok">Your copy matches the agreement’s fingerprint.</div>
      )}

      {docOk && action.state.phase === "idle" && confirm !== "decline" && (
        <div className="row">
          <button className="btn sign large" disabled={check.busy} onClick={() => void go("sign")}>
            {check.busy ? (
              <>
                <span className="spinner" aria-hidden /> Checking
              </>
            ) : (
              "Sign agreement"
            )}
          </button>
          <button className="btn quiet" disabled={check.busy} onClick={() => setConfirm("decline")}>
            Decline
          </button>
        </div>
      )}
      {confirm === "decline" && action.state.phase === "idle" && (
        <div className="notice warn">
          <div className="notice-body">
            <span>Declining closes the agreement for everyone, and is recorded on chain with your signature.</span>
            <span className="row">
              <button className="btn danger" onClick={() => void go("decline")}>
                Decline for good
              </button>
              <button className="btn quiet" onClick={() => setConfirm(undefined)}>
                Go back
              </button>
            </span>
          </div>
        </div>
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
      <button className="btn secondary" disabled={state.busy} onClick={() => void download()}>
        {state.busy ? (
          <>
            <span className="spinner" aria-hidden /> Collecting proofs
          </>
        ) : (
          "Download evidence file"
        )}
      </button>
      {state.error && (
        <div className="notice bad small" role="alert" style={{ width: "100%" }}>
          {state.error}
        </div>
      )}
    </>
  );
}
