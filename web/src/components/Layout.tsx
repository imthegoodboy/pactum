import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, ScrollRestoration, useLocation } from "react-router-dom";
import { QOREX_DOWNLOAD_URLS } from "@qorechain/qorex-types";
import { DEMO_VIDEO, explorerAddress, NETWORK, PACTUM } from "../lib/config";
import { WalletButton } from "./Wallet";

const REPO = "https://github.com/imthegoodboy/pactum";

function Mark() {
  return (
    <svg viewBox="-50 -50 100 100" aria-hidden>
      <g fill="none" strokeWidth="3.2" strokeLinecap="round">
        <circle r="44" stroke="var(--line)" />
        <circle r="35" stroke="var(--line)" strokeOpacity=".35" />
        <path stroke="var(--stamp)" d="M0-26C14-26 26-14 26 0S14 26 0 26-26 14-26 0-14-26 0-26Z" strokeDasharray="5 3.2" />
        <path stroke="var(--text)" d="M-10-13h12c6.5 0 10 3.6 10 9s-3.5 9-10 9h-12M-10-13v28" />
      </g>
    </svg>
  );
}

function NavBar() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => setOpen(false), [location.pathname, location.hash]);

  return (
    <header className={`nav-bar ${scrolled || open ? "scrolled" : ""}`}>
      <div className="wrap">
        <Link to="/" className="wordmark" aria-label="Pactum home">
          <Mark />
          Pactum
        </Link>
        <nav className="nav-links" aria-label="Main">
          <Link to="/#how">How it works</Link>
          <NavLink to="/verify">Verify</NavLink>
          <NavLink to="/me">My agreements</NavLink>
        </nav>
        <div className="nav-actions">
          <Link to="/new" className="btn small hide-sm">
            New agreement
          </Link>
          <WalletButton />
          <button className="nav-toggle" aria-expanded={open} aria-label="Menu" onClick={() => setOpen((o) => !o)}>
            <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden>
              {open ? (
                <path d="M5 5l12 12M17 5L5 17" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              ) : (
                <path d="M3 7h16M3 15h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              )}
            </svg>
          </button>
        </div>
      </div>
      <nav className={`nav-sheet ${open ? "open" : ""}`} aria-label="Menu">
        <Link to="/new">New agreement</Link>
        <Link to="/verify">Verify a document</Link>
        <Link to="/me">My agreements</Link>
        <Link to="/#how">How it works</Link>
      </nav>
    </header>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <div className="wrap">
        <div className="footer-top">
          <div className="footer-brand">
            <Link to="/" className="wordmark" aria-label="Pactum home">
              <Mark />
              Pactum
            </Link>
            <p>Post-quantum document signing on QoreChain. Every signature is ML-DSA-87, verified on chain.</p>
          </div>
          <div>
            <h2>Use it</h2>
            <ul>
              <li>
                <Link to="/new">Start an agreement</Link>
              </li>
              <li>
                <Link to="/verify">Verify a document</Link>
              </li>
              <li>
                <Link to="/me">My agreements</Link>
              </li>
              <li>
                <a href={DEMO_VIDEO} target="_blank" rel="noreferrer">
                  Watch the demo
                </a>
              </li>
            </ul>
          </div>
          <div>
            <h2>Check our work</h2>
            <ul>
              <li>
                <a href={explorerAddress(PACTUM.address)} target="_blank" rel="noreferrer">
                  The contract on QoreChain
                </a>
              </li>
              <li>
                <a href={REPO} target="_blank" rel="noreferrer">
                  Source code
                </a>
              </li>
              <li>
                <a href={`${REPO}/blob/main/docs/AUDIT.md`} target="_blank" rel="noreferrer">
                  Security audit
                </a>
              </li>
            </ul>
          </div>
          <div>
            <h2>Network</h2>
            <ul>
              <li>QoreChain testnet, {NETWORK.nativeChainId}</li>
              <li>
                <a href={NETWORK.faucet} target="_blank" rel="noreferrer">
                  Free test QOR
                </a>
              </li>
              <li>
                <a href={QOREX_DOWNLOAD_URLS.chrome} target="_blank" rel="noreferrer">
                  Install QoreX
                </a>
              </li>
            </ul>
          </div>
        </div>
        <div className="footer-fine">
          <span>Testnet only. Your documents never leave your device. No accounts, cookies or analytics.</span>
          <span>Built for Build Before Q-Day, 2026.</span>
        </div>
      </div>
    </footer>
  );
}

/** Scroll to #hash targets after navigation (React Router does not). */
function HashScroll() {
  const { hash, pathname } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const el = document.getElementById(hash.slice(1));
    if (el) setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  }, [hash, pathname]);
  return null;
}

export function Layout() {
  return (
    <div className="site">
      <a className="visually-hidden" href="#content">
        Skip to content
      </a>
      <NavBar />
      <main id="content">
        <Outlet />
      </main>
      <Footer />
      <ScrollRestoration />
      <HashScroll />
    </div>
  );
}
