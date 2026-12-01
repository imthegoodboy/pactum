import { Link } from "react-router-dom";
import { ByteScale } from "../components/Proof";
import { Seal } from "../components/Seal";
import { explorerAddress, NETWORK, PACTUM } from "../lib/config";

export function Home() {
  return (
    <div className="wrap stack-lg" style={{ gap: 96 }}>
      <section className="hero">
        <div className="hero-copy">
          <h1 className="display hero-title">Agreements a quantum computer can’t forge.</h1>
          <p className="lede">
            Pactum records who signed which document, with post-quantum ML-DSA-87 signatures made in your QoreX wallet. A
            smart contract on QoreChain checks every signature before it records it. Your file never leaves your device.
          </p>
          <div className="row" style={{ marginTop: 8 }}>
            <Link className="btn large sign" to="/new">
              Start an agreement
            </Link>
            <Link className="btn large secondary" to="/verify">
              Verify a document
            </Link>
          </div>
        </div>
        <figure className="hero-seal">
          <Seal seed={PACTUM.address} draw size="100%" label="The guilloché seal of the Pactum contract" />
          <figcaption className="xs faint">
            Every agreement gets its own seal, drawn from its id on chain. This one belongs to the{" "}
            <a href={explorerAddress(PACTUM.address)} target="_blank" rel="noreferrer">
              Pactum contract
            </a>
            .
          </figcaption>
        </figure>
      </section>

      <section className="split">
        <div className="stack prose">
          <h2 className="heading">Why signatures need to change</h2>
          <p>
            Contracts, leases and property papers stay important for decades. The signatures on them today rely on RSA or
            elliptic-curve keys, and a large enough quantum computer can derive those private keys from the public ones.
          </p>
          <p>
            Once that happens, anyone could produce a signature that looks exactly like yours, dated whenever they like. Old
            signatures would stop proving anything.
          </p>
          <p>
            ML-DSA is the signature standard NIST published in 2024 to survive that. Pactum uses its strongest level,
            ML-DSA-87, through QoreChain, where every account carries one.
          </p>
        </div>
        <div className="sheet" style={{ alignSelf: "start" }}>
          <ByteScale />
        </div>
      </section>

      <section className="stack" style={{ gap: 28 }}>
        <h2 className="heading">How an agreement comes together</h2>
        <ol className="flow">
          <li>
            <span className="flow-n">1</span>
            <h3 className="subheading">Add the document</h3>
            <p className="small muted">
              Your browser computes its SHA-256 fingerprint. The file itself is never uploaded.
            </p>
          </li>
          <li>
            <span className="flow-n">2</span>
            <h3 className="subheading">Name who must sign</h3>
            <p className="small muted">Their QoreChain addresses, an optional title and an optional deadline.</p>
          </li>
          <li>
            <span className="flow-n">3</span>
            <h3 className="subheading">Everyone signs in QoreX</h3>
            <p className="small muted">
              Each party opens the link, adds the same file, and approves. QoreX adds an ML-DSA-87 signature.
            </p>
          </li>
          <li>
            <span className="flow-n">4</span>
            <h3 className="subheading">The contract verifies each one</h3>
            <p className="small muted">
              Pactum checks every signature with QoreChain’s <code>pqcVerify</code> precompile, and the agreement is
              executed once all parties have signed.
            </p>
          </li>
        </ol>
      </section>

      <section className="split">
        <div className="stack">
          <h2 className="heading">What goes on chain</h2>
          <ul className="plain-list">
            <li>The document’s fingerprint, not the document</li>
            <li>The parties’ QoreChain addresses</li>
            <li>The title, only if you give one</li>
            <li>When each party signed, and the transaction that carried it</li>
          </ul>
        </div>
        <div className="stack">
          <h2 className="heading">What never leaves your device</h2>
          <ul className="plain-list">
            <li>The document itself</li>
            <li>Your keys: QoreX signs, Pactum only sees the result</li>
          </ul>
          <p className="small muted">
            Anyone who later holds the same file can confirm it was signed, by whom and when. Without the file, the
            fingerprint reveals nothing about it.
          </p>
        </div>
      </section>

      <section className="sheet split" style={{ alignItems: "center" }}>
        <div className="stack" style={{ gap: 8 }}>
          <h2 className="heading">Nothing to trust but the chain</h2>
          <p className="muted small prose">
            The relayer that pays gas cannot alter or invent a signature: the contract re-checks each one. Every agreement
            page lets you verify the raw signatures in your own browser, and export an evidence file that can be checked
            with no network at all.
          </p>
        </div>
        <dl className="kv">
          <dt>Network</dt>
          <dd>QoreChain testnet, {NETWORK.nativeChainId}</dd>
          <dt>Contract</dt>
          <dd>
            <a className="hash" href={explorerAddress(PACTUM.address)} target="_blank" rel="noreferrer">
              {PACTUM.address}
            </a>
          </dd>
          <dt>Signatures</dt>
          <dd>Hybrid secp256k1 + ML-DSA-87</dd>
        </dl>
      </section>
    </div>
  );
}
