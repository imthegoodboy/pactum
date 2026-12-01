import { useMemo, useState, type ReactNode } from "react";
import { useQueries } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { getAddress } from "viem";
import { ActionProgress, useAction } from "../components/ActionRunner";
import { Note } from "../components/Bits";
import { FileCard, FileDrop } from "../components/FileDrop";
import { GuillocheFrame } from "../components/GuillocheFrame";
import { preflight } from "../components/preflight";
import { Seal } from "../components/Seal";
import { ConnectPrompt, useWallet } from "../components/Wallet";
import { parseParty, shortAddress } from "../lib/address";
import { computeAgreementId, labelBytes, randomSalt, type Terms } from "../lib/agreement";
import { getAgreement, pqcKeyStatus, publicClient } from "../lib/chain";
import { LIMITS, NETWORK, PACTUM } from "../lib/config";
import type { HashedDocument } from "../lib/document";
import { formatDate, fromUnix } from "../lib/format";

type DeadlineMode = "none" | "7" | "30" | "custom";

function endOfDay(dateStr: string): bigint | undefined {
  const d = new Date(`${dateStr}T23:59:59`);
  return Number.isNaN(d.getTime()) ? undefined : BigInt(Math.floor(d.getTime() / 1000));
}

export function Create() {
  const { account, refresh } = useWallet();
  const navigate = useNavigate();

  const [doc, setDoc] = useState<HashedDocument>();
  const [label, setLabel] = useState("");
  const [others, setOthers] = useState<Array<{ evm: `0x${string}`; qor: string }>>([]);
  const [partyInput, setPartyInput] = useState("");
  const [partyError, setPartyError] = useState<string>();
  const [mode, setMode] = useState<DeadlineMode>("30");
  const [relativeDeadline, setRelativeDeadline] = useState(() => BigInt(Math.floor(Date.now() / 1000) + 30 * 86_400));
  const [customDate, setCustomDate] = useState("");
  const [salt] = useState(randomSalt);
  const [check, setCheck] = useState<{ busy: boolean; error?: ReactNode }>({ busy: false });

  const action = useAction((r) => navigate(`/a/${r.agreementId}`, { state: { justCreated: true } }));
  const locked = action.state.phase !== "idle" && action.state.phase !== "failed";

  const deadline: bigint | undefined =
    mode === "none" ? 0n : mode === "custom" ? (customDate ? endOfDay(customDate) : undefined) : relativeDeadline;

  const terms: Terms | undefined = useMemo(() => {
    if (!doc || !account || deadline === undefined) return undefined;
    return {
      docHash: doc.hash,
      parties: [getAddress(account.evm), ...others.map((o) => o.evm)],
      deadline,
      salt,
      label: label.trim(),
    };
  }, [doc, account, others, deadline, salt, label]);

  const id = terms ? computeAgreementId(terms, NETWORK.evmChainId, PACTUM.address) : undefined;

  const keyStatus = useQueries({
    queries: others.map((o) => ({ queryKey: ["pqcKey", o.evm], queryFn: () => pqcKeyStatus(o.evm), staleTime: 60_000 })),
  });

  const labelLen = labelBytes(label.trim());
  const labelTooLong = labelLen > LIMITS.maxLabelBytes;
  const customInPast = mode === "custom" && deadline !== undefined && deadline <= BigInt(Math.floor(Date.now() / 1000) + 600);

  function addParty() {
    setPartyError(undefined);
    const p = parseParty(partyInput);
    if (!p) return setPartyError("Enter a QoreChain address that starts with qor1 (or its 0x form).");
    if (account && p.evm === getAddress(account.evm)) return setPartyError("You are already a party, as the creator.");
    if (others.some((o) => o.evm === p.evm)) return setPartyError("This address is already on the list.");
    if (others.length + 1 >= LIMITS.maxParties) return setPartyError(`An agreement can have at most ${LIMITS.maxParties} parties.`);
    setOthers([...others, p]);
    setPartyInput("");
  }

  function chooseMode(m: DeadlineMode) {
    setMode(m);
    if (m === "7" || m === "30") setRelativeDeadline(BigInt(Math.floor(Date.now() / 1000) + Number(m) * 86_400));
  }

  async function submit() {
    if (!terms || !id || !account) return;
    setCheck({ busy: true });
    try {
      const now = await refresh();
      if (!now || now.address !== account.address) {
        return setCheck({ busy: false, error: "Your active QoreX account changed. Review the parties and try again." });
      }
      const [problem, existing, onchainId] = await Promise.all([
        preflight(account),
        getAgreement(id),
        publicClient.readContract({ address: PACTUM.address, abi: PACTUM.abi, functionName: "agreementId", args: [terms] }),
      ]);
      if (problem) return setCheck({ busy: false, error: problem });
      if (existing) return navigate(`/a/${id}`);
      if (onchainId !== id) {
        return setCheck({ busy: false, error: "This page and the contract disagree on the agreement id. Reload the page and try again." });
      }
      setCheck({ busy: false });
      await action.run({ address: account.address, action: "create", agreementId: id, terms });
    } catch (err) {
      setCheck({ busy: false, error: `Could not reach QoreChain: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}` });
    }
  }

  const ready = !!terms && !!id && !labelTooLong && !customInPast;
  const solo = others.length === 0;

  return (
    <div className="wrap page">
      <header className="page-head">
        <h1 className="title">New agreement</h1>
        <p className="lede">
          Add the document and the people who must sign it. You sign first, by creating it; the others sign from the link you
          send them.
        </p>
      </header>

      <div className="create-grid">
        <div className="stack-lg">
          <section className="form-section" aria-labelledby="s-doc">
            <h2 id="s-doc">
              <span className="n">1</span> The document
            </h2>
            {doc ? <FileCard doc={doc} onClear={locked ? undefined : () => setDoc(undefined)} /> : <FileDrop onHashed={setDoc} />}
          </section>

          <section className="form-section" aria-labelledby="s-parties">
            <h2 id="s-parties">
              <span className="n">2</span> Who signs
            </h2>
            {!account ? (
              <ConnectPrompt reason="Connect QoreX. As the creator you are the first party, and creating the agreement is your signature." />
            ) : (
              <>
                <ul className="parties">
                  <li className="party">
                    <div>
                      <div className="who">{account.address}</div>
                      <div className="role">You, the creator. Creating the agreement is your signature.</div>
                    </div>
                  </li>
                  {others.map((o, i) => {
                    const ks = keyStatus[i];
                    return (
                      <li className="party" key={o.evm}>
                        <div>
                          <div className="who">{o.qor}</div>
                          <div className="role" style={ks?.data && !ks.data.registered ? { color: "var(--warn)" } : undefined}>
                            {ks?.isLoading
                              ? "Checking QoreChain for their post-quantum key…"
                              : ks?.data?.registered
                                ? "Has a registered ML-DSA-87 key, ready to sign"
                                : ks?.isError
                                  ? "Could not check their key"
                                  : "No ML-DSA-87 key yet: they must finish QoreX setup before they can sign"}
                          </div>
                        </div>
                        {!locked && (
                          <button className="link-btn" onClick={() => setOthers(others.filter((x) => x.evm !== o.evm))}>
                            Remove
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {!locked && (
                  <div className="field">
                    <label htmlFor="party">Add a party</label>
                    <div className="row" style={{ flexWrap: "nowrap", gap: 16, alignItems: "flex-end" }}>
                      <input
                        id="party"
                        className="input mono"
                        placeholder="qor1…"
                        value={partyInput}
                        autoComplete="off"
                        spellCheck={false}
                        aria-invalid={!!partyError}
                        onChange={(e) => setPartyInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addParty();
                          }
                        }}
                      />
                      <button className="btn small" onClick={addParty} disabled={!partyInput.trim()}>
                        Add
                      </button>
                    </div>
                    {partyError ? (
                      <span className="hint" style={{ color: "var(--bad)" }} role="alert">
                        {partyError}
                      </span>
                    ) : (
                      <span className="hint">
                        {solo
                          ? "With nobody else, this records your own signed statement: proof you had this exact file today."
                          : `${others.length + 1} parties. Everyone must sign for the agreement to be executed.`}
                      </span>
                    )}
                  </div>
                )}
              </>
            )}
          </section>

          <section className="form-section" aria-labelledby="s-terms">
            <h2 id="s-terms">
              <span className="n">3</span> Title and deadline
            </h2>
            <div className="field">
              <label htmlFor="label">Title (optional)</label>
              <input
                id="label"
                className="input"
                value={label}
                maxLength={120}
                disabled={locked}
                placeholder="Lease, Flat 4B, 2027"
                aria-invalid={labelTooLong}
                onChange={(e) => setLabel(e.target.value)}
              />
              <span className="hint" style={labelTooLong ? { color: "var(--bad)" } : undefined}>
                Anyone can read the title on chain. Leave it empty to keep the agreement anonymous. {labelLen}/{LIMITS.maxLabelBytes}{" "}
                bytes.
              </span>
            </div>
            <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }} disabled={locked}>
              <legend className="label" style={{ marginBottom: 4 }}>
                Signing deadline
              </legend>
              <div className="choices" role="radiogroup">
                {(
                  [
                    ["7", "7 days"],
                    ["30", "30 days"],
                    ["custom", "Pick a date"],
                    ["none", "No deadline"],
                  ] as const
                ).map(([m, text]) => (
                  <label key={m} className={mode === m ? "on" : ""}>
                    <input type="radio" name="deadline" checked={mode === m} onChange={() => chooseMode(m)} />
                    {text}
                  </label>
                ))}
              </div>
              {mode === "custom" && (
                <input
                  type="date"
                  className="input"
                  style={{ maxWidth: 220 }}
                  value={customDate}
                  min={new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)}
                  onChange={(e) => setCustomDate(e.target.value)}
                  aria-invalid={customInPast}
                />
              )}
              <span className="hint">
                {deadline && deadline > 0n
                  ? `Signatures are accepted until the end of ${formatDate(fromUnix(deadline))}. A signature counts when the contract seals it.`
                  : mode === "none"
                    ? "Open until everyone signs, someone declines, or you withdraw it."
                    : "Choose a date."}
              </span>
            </fieldset>
          </section>

          <section className="form-section" aria-label="Sign">
            {check.error && (
              <Note tone="bad" role="alert">
                {check.error}
              </Note>
            )}
            {(action.state.phase === "idle" || (action.state.phase === "failed" && action.state.failedAt === "wallet")) && (
              <div className="row">
                <button className="btn large sign" disabled={!ready || check.busy} onClick={() => void submit()}>
                  {check.busy ? (
                    <>
                      <span className="spinner" aria-hidden style={{ borderTopColor: "#fff" }} /> Checking
                    </>
                  ) : solo ? (
                    "Sign and record"
                  ) : (
                    "Sign and create"
                  )}
                </button>
                {!ready && <span className="small faint">{!doc ? "Add the document first." : !account ? "Connect QoreX first." : ""}</span>}
              </div>
            )}
            <ActionProgress
              state={action.state}
              action="create"
              onRetrySeal={() =>
                action.state.txHash && terms && id && void action.resume({ address: account!.address, action: "create", agreementId: id, terms }, action.state.txHash)
              }
            />
          </section>
        </div>

        <aside className="sticky" aria-label="Preview">
          <div className="certificate stack" style={{ gap: 18 }}>
            {id && <GuillocheFrame seed={id} />}
            <span className="xs faint">Draft, not yet on chain</span>
            <div style={{ width: "min(210px, 68%)", margin: "0 auto" }}>
              {id ? <Seal key={id} seed={id} size="100%" draw /> : <div className="seal-placeholder">The seal appears once the document and parties are set.</div>}
            </div>
            <h2 className="display" style={{ fontSize: "var(--t-2xl)", textAlign: "center", overflowWrap: "anywhere" }}>
              {label.trim() || "Untitled agreement"}
            </h2>
            <dl className="kv" style={{ gridTemplateColumns: "1fr" }}>
              <dt>Document fingerprint</dt>
              <dd className="hash">{doc?.hash ?? "Not added yet"}</dd>
              <dt>Parties</dt>
              <dd>
                {account ? (
                  <ol style={{ margin: 0, paddingLeft: 20 }} className="small">
                    <li className="hash">{shortAddress(account.address, 12, 8)} (you)</li>
                    {others.map((o) => (
                      <li key={o.evm} className="hash">
                        {shortAddress(o.qor, 12, 8)}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <span className="faint small">Connect QoreX</span>
                )}
              </dd>
              <dt>Deadline</dt>
              <dd className="small">{deadline && deadline > 0n ? formatDate(fromUnix(deadline)) : mode === "none" ? "None" : "Not set"}</dd>
              <dt>Agreement id</dt>
              <dd className="hash">{id ?? "Derived from all of the above"}</dd>
            </dl>
          </div>
        </aside>
      </div>
    </div>
  );
}
