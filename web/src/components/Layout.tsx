import { NavLink, Outlet, Link, ScrollRestoration } from "react-router-dom";
import { explorerAddress, NETWORK, PACTUM } from "../lib/config";
import { WalletButton } from "./Wallet";

function Mark() {
  return (
    <svg viewBox="-50 -50 100 100" aria-hidden>
      <g fill="none" strokeWidth="3.2" strokeLinecap="round">
        <circle r="44" stroke="var(--line)" />
        <circle r="35" stroke="var(--line)" strokeOpacity=".35" />
        <path
          stroke="var(--stamp)"
          d="M0-26C14-26 26-14 26 0S14 26 0 26-26 14-26 0-14-26 0-26Z"
          strokeDasharray="5 3.2"
        />
        <path stroke="var(--ink)" d="M-10-13h12c6.5 0 10 3.6 10 9s-3.5 9-10 9h-12M-10-13v28" />
      </g>
    </svg>
  );
}

export function Layout() {
  return (
    <div className="site">
      <header className="masthead">
        <div className="wrap">
          <Link to="/" className="wordmark" aria-label="Pactum home">
            <Mark />
            Pactum
          </Link>
          <nav className="nav" aria-label="Main">
            <NavLink to="/new">New agreement</NavLink>
            <NavLink to="/verify">Verify</NavLink>
            <NavLink to="/me">My agreements</NavLink>
          </nav>
          <WalletButton />
        </div>
      </header>
      <main>
        <Outlet />
      </main>
      <footer className="footer">
        <div className="wrap">
          <span>
            Runs on QoreChain testnet ({NETWORK.nativeChainId}). Contract{" "}
            <a href={explorerAddress(PACTUM.address)} target="_blank" rel="noreferrer">
              {PACTUM.address}
            </a>
          </span>
          <span className="row" style={{ gap: 18 }}>
            <a href="https://github.com/imthegoodboy/pactum" target="_blank" rel="noreferrer">
              Source code
            </a>
            <a href={NETWORK.faucet} target="_blank" rel="noreferrer">
              Test QOR faucet
            </a>
          </span>
        </div>
      </footer>
      <ScrollRestoration />
    </div>
  );
}
