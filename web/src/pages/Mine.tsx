import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { getAddress } from "viem";
import { Skeleton, StatusLabel } from "../components/Bits";
import { Seal } from "../components/Seal";
import { ConnectPrompt, useWallet } from "../components/Wallet";
import { Response, Status, type Agreement } from "../lib/agreement";
import { agreementIdsOf, getAgreement } from "../lib/chain";
import { formatDate, formatRelative, fromUnix } from "../lib/format";

export function Mine() {
  const { account } = useWallet();

  const q = useQuery({
    queryKey: ["mine", account?.evm],
    enabled: !!account,
    queryFn: async () => {
      const ids = await agreementIdsOf(account!.evm);
      const all = await Promise.all(ids.map((id) => getAgreement(id)));
      return all.filter((a): a is Agreement => !!a).sort((x, y) => Number(y.createdAt - x.createdAt));
    },
    refetchInterval: 20_000,
  });

  if (!account) {
    return (
      <div className="wrap stack" style={{ maxWidth: 680 }}>
        <h1 className="title">My agreements</h1>
        <ConnectPrompt reason="Connect QoreX to see the agreements your account is a party to. They are read from the Pactum contract." />
      </div>
    );
  }

  const me = getAddress(account.evm);
  const mine = q.data ?? [];
  const myResponse = (a: Agreement) => a.seals[a.parties.indexOf(me)]?.response ?? Response.Pending;
  const waitingForMe = mine.filter((a) => a.status === Status.Open && myResponse(a) === Response.Pending);
  const waitingForOthers = mine.filter((a) => a.status === Status.Open && myResponse(a) !== Response.Pending);
  const closed = mine.filter((a) => a.status !== Status.Open);

  return (
    <div className="wrap stack-lg">
      <header className="row" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
        <div className="stack" style={{ gap: 6 }}>
          <h1 className="title">My agreements</h1>
          <p className="muted small">Every agreement where {account.address.slice(0, 12)}… is a party, read from the contract.</p>
        </div>
        <Link to="/new" className="btn sign">
          New agreement
        </Link>
      </header>

      {q.isLoading && (
        <div className="stack">
          <Skeleton height={64} />
          <Skeleton height={64} />
        </div>
      )}
      {q.isError && (
        <div className="notice bad" role="alert">
          Could not read your agreements from QoreChain: {(q.error as Error).message.split("\n")[0]}
        </div>
      )}
      {q.data && mine.length === 0 && (
        <div className="sheet stack" style={{ maxWidth: 620 }}>
          <p>No agreements include this account yet.</p>
          <p className="small muted">
            Start one, or open a link someone sent you. Agreements appear here as soon as the contract records them.
          </p>
          <span>
            <Link to="/new" className="btn sign">
              Start an agreement
            </Link>
          </span>
        </div>
      )}

      {waitingForMe.length > 0 && <Group title="Waiting for your signature" items={waitingForMe} me={me} />}
      {waitingForOthers.length > 0 && <Group title="Waiting for others" items={waitingForOthers} me={me} />}
      {closed.length > 0 && <Group title="Closed" items={closed} me={me} />}
    </div>
  );
}

function Group({ title, items, me }: { title: string; items: Agreement[]; me: `0x${string}` }) {
  return (
    <section className="stack" style={{ gap: 10 }}>
      <h2 className="subheading">
        {title} <span className="faint">({items.length})</span>
      </h2>
      <ul className="agreement-list">
        {items.map((a) => {
          const signed = a.seals.filter((s) => s.response === Response.Signed).length;
          const deadline = a.deadline > 0n && a.status === Status.Open ? `, closes ${formatRelative(fromUnix(a.deadline))}` : "";
          return (
            <li key={a.id}>
              <Link to={`/a/${a.id}`} className="agreement-row">
                <Seal seed={a.id} detail="compact" microprint={false} size={52} />
                <div style={{ minWidth: 0 }}>
                  <div className="row-title">{a.label || "Untitled agreement"}</div>
                  <div className="xs faint">
                    {a.creator === me ? "You created it" : "Sent to you"} {formatDate(fromUnix(a.createdAt))}. {signed} of{" "}
                    {a.parties.length} signed{deadline}.
                  </div>
                </div>
                <StatusLabel status={a.status} />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
