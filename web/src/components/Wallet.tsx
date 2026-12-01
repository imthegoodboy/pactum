import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { QOREX_DOWNLOAD_URLS } from "@qorechain/qorex-types";
import { shortAddress } from "../lib/address";
import { connectQorex, currentAccount, waitForQorex, WalletError, type WalletAccount } from "../lib/qorex";

type WalletState =
  | { status: "detecting" }
  | { status: "absent" }
  | { status: "disconnected"; error?: string }
  | { status: "connecting" }
  | { status: "connected"; account: WalletAccount };

interface WalletApi {
  state: WalletState;
  account?: WalletAccount;
  connect(): Promise<void>;
  disconnect(): void;
  /** Re-read the active QoreX account (it emits no change events). */
  refresh(): Promise<WalletAccount | undefined>;
}

const WalletContext = createContext<WalletApi | null>(null);
const REMEMBER = "pactum.wallet.connected";

const remembered = () => {
  try {
    return localStorage.getItem(REMEMBER) === "1";
  } catch {
    return false;
  }
};
const remember = (on: boolean) => {
  try {
    if (on) localStorage.setItem(REMEMBER, "1");
    else localStorage.removeItem(REMEMBER);
  } catch {
    // storage unavailable: the user just reconnects next time
  }
};

export function WalletProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<WalletState>({ status: "detecting" });

  useEffect(() => {
    let live = true;
    (async () => {
      const present = await waitForQorex();
      if (!live) return;
      if (!present) return setState({ status: "absent" });
      if (!remembered()) return setState({ status: "disconnected" });
      try {
        const account = await currentAccount();
        if (live) setState({ status: "connected", account });
      } catch {
        if (live) setState({ status: "disconnected" });
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const account = await currentAccount();
      setState((s) =>
        s.status === "connected" && s.account.address === account.address ? s : { status: "connected", account },
      );
      return account;
    } catch {
      return undefined;
    }
  }, []);

  // QoreX does not announce account switches; check when the tab regains focus.
  useEffect(() => {
    if (state.status !== "connected") return;
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [state.status, refresh]);

  const connect = useCallback(async () => {
    setState({ status: "connecting" });
    try {
      const account = await connectQorex();
      remember(true);
      setState({ status: "connected", account });
    } catch (err) {
      const e = err instanceof WalletError ? err : undefined;
      if (e?.code === "NOT_INSTALLED") return setState({ status: "absent" });
      setState({ status: "disconnected", error: e?.message ?? "QoreX did not connect." });
    }
  }, []);

  const disconnect = useCallback(() => {
    remember(false);
    setState({ status: "disconnected" });
  }, []);

  const api = useMemo<WalletApi>(
    () => ({ state, account: state.status === "connected" ? state.account : undefined, connect, disconnect, refresh }),
    [state, connect, disconnect, refresh],
  );
  return <WalletContext.Provider value={api}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletApi {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet outside WalletProvider");
  return ctx;
}

export function WalletButton() {
  const { state, connect, disconnect } = useWallet();
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (menu.current && !menu.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  switch (state.status) {
    case "detecting":
      return <span className="faint small">Looking for QoreX…</span>;
    case "absent":
      return (
        <a className="btn secondary" href={QOREX_DOWNLOAD_URLS.chrome} target="_blank" rel="noreferrer">
          Install QoreX
        </a>
      );
    case "connecting":
      return (
        <button className="btn secondary" disabled>
          <span className="spinner" aria-hidden /> Connecting
        </button>
      );
    case "disconnected":
      return (
        <button className="btn" onClick={() => void connect()} title={state.error}>
          Connect QoreX
        </button>
      );
    case "connected":
      return (
        <div style={{ position: "relative" }} ref={menu}>
          <button className="btn secondary" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <span className="status executed" aria-hidden>
              <span className="glyph" style={{ width: 8, height: 8 }} />
            </span>
            <span className="hash" style={{ color: "var(--ink)" }}>
              {shortAddress(state.account.address, 8, 5)}
            </span>
          </button>
          {open && (
            <div
              className="sheet"
              role="dialog"
              aria-label="Wallet"
              style={{ position: "absolute", right: 0, top: "calc(100% + 8px)", width: 300, zIndex: 20, display: "grid", gap: 12 }}
            >
              <div className="small muted">Connected with QoreX on QoreChain testnet</div>
              <div className="hash">{state.account.address}</div>
              <div className="row">
                <button className="btn secondary" onClick={() => void navigator.clipboard?.writeText(state.account.address)}>
                  Copy address
                </button>
                <button
                  className="btn quiet"
                  onClick={() => {
                    setOpen(false);
                    disconnect();
                  }}
                >
                  Disconnect
                </button>
              </div>
            </div>
          )}
        </div>
      );
  }
}

/** Inline prompt used inside pages that need a wallet. */
export function ConnectPrompt({ reason }: { reason: string }) {
  const { state, connect } = useWallet();
  if (state.status === "absent") {
    return (
      <div className="notice warn">
        <div className="notice-body">
          <span>
            <strong>QoreX is not installed in this browser.</strong> {reason}
          </span>
          <span className="row">
            <a href={QOREX_DOWNLOAD_URLS.chrome} target="_blank" rel="noreferrer">
              Chrome, Brave or Edge
            </a>
            <a href={QOREX_DOWNLOAD_URLS.firefox} target="_blank" rel="noreferrer">
              Firefox
            </a>
            <span className="faint">On a phone, open this page in the QoreX app's browser.</span>
          </span>
        </div>
      </div>
    );
  }
  return (
    <div className="notice stamp">
      <div className="notice-body">
        <span>{reason}</span>
        <span>
          <button className="btn" onClick={() => void connect()} disabled={state.status === "connecting" || state.status === "detecting"}>
            Connect QoreX
          </button>
        </span>
        {state.status === "disconnected" && state.error && <span className="small">{state.error}</span>}
      </div>
    </div>
  );
}
