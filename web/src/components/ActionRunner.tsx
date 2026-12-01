import { useCallback, useRef, useState } from "react";
import type { Hex } from "viem";
import { type Action, type Terms } from "../lib/agreement";
import { waitForNativeTx } from "../lib/chain";
import { explorerTx, NETWORK } from "../lib/config";
import { addPending, removePending } from "../lib/pending";
import { signAction, WalletError } from "../lib/qorex";
import { sealOnChain, SealError, type SealResult } from "../lib/relayClient";
import { Steps, type StepState } from "./Bits";

type Phase = "idle" | "wallet" | "including" | "sealing" | "done" | "failed";

export interface RunState {
  phase: Phase;
  failedAt?: Phase;
  error?: string;
  errorCode?: string;
  txHash?: string;
  result?: SealResult;
}

interface RunArgs {
  address: string;
  action: Action;
  agreementId: Hex;
  terms?: Terms;
}

const VERB: Record<Action, string> = {
  create: "Sign and create the agreement",
  sign: "Sign the agreement",
  decline: "Decline the agreement",
  cancel: "Withdraw the agreement",
};

/**
 * The three steps every Pactum action goes through, with recovery: once QoreX
 * has broadcast the signature, a failure later on never loses it; the
 * transaction hash is kept so sealing can be retried.
 */
export function useAction(onSealed?: (r: SealResult) => void) {
  const [state, setState] = useState<RunState>({ phase: "idle" });
  const last = useRef<RunArgs>();

  const seal = useCallback(
    async (args: RunArgs, txHash: string) => {
      try {
        setState({ phase: "including", txHash });
        await waitForNativeTx(txHash, 60_000);
        setState({ phase: "sealing", txHash });
        const result = await sealOnChain(txHash, args.action === "create" ? args.terms : undefined);
        removePending(txHash);
        setState({ phase: "done", txHash, result });
        onSealed?.(result);
      } catch (err) {
        setState((s) => ({
          phase: "failed",
          failedAt: s.phase,
          txHash,
          error: err instanceof Error ? err.message : String(err),
          errorCode: err instanceof SealError ? err.code : undefined,
        }));
      }
    },
    [onSealed],
  );

  const run = useCallback(
    async (args: RunArgs) => {
      last.current = args;
      setState({ phase: "wallet" });
      let txHash: string;
      try {
        ({ txHash } = await signAction(args.address, args.action, args.agreementId));
      } catch (err) {
        setState({
          phase: "failed",
          failedAt: "wallet",
          error: err instanceof Error ? err.message : String(err),
          errorCode: err instanceof WalletError ? err.code : undefined,
        });
        return;
      }
      addPending({ txHash, action: args.action, agreementId: args.agreementId, terms: args.terms });
      await seal(args, txHash);
    },
    [seal],
  );

  /** Retry sealing a transaction that is already signed and broadcast. */
  const resume = useCallback(
    async (args: RunArgs, txHash: string) => {
      last.current = args;
      await seal(args, txHash);
    },
    [seal],
  );

  const reset = useCallback(() => setState({ phase: "idle" }), []);

  return { state, run, resume, reset, lastArgs: last };
}

export function ActionProgress({
  state,
  action,
  onRetrySeal,
}: {
  state: RunState;
  action: Action;
  onRetrySeal?: () => void;
}) {
  if (state.phase === "idle") return null;
  const order: Phase[] = ["wallet", "including", "sealing"];
  const at = state.phase === "failed" ? state.failedAt! : state.phase;
  const idx = state.phase === "done" ? 3 : order.indexOf(at);
  const stepState = (i: number): StepState =>
    state.phase === "failed" && i === idx ? "failed" : i < idx ? "done" : i === idx ? "active" : "pending";

  const signedButUnsealed = state.phase === "failed" && state.failedAt !== "wallet" && state.txHash;

  return (
    <div className="stack" style={{ gap: 12 }}>
      <Steps
        steps={[
          {
            title: `Approve in QoreX: ${VERB[action].toLowerCase()}`,
            detail: idx === 0 && state.phase !== "failed" ? "QoreX adds your ML-DSA-87 signature. The network fee is a fraction of a test QOR." : undefined,
            state: stepState(0),
          },
          {
            title: "Included on QoreChain",
            detail: state.txHash ? (
              <a href={explorerTx(state.txHash)} target="_blank" rel="noreferrer">
                {state.txHash.slice(0, 16)}…
              </a>
            ) : undefined,
            state: stepState(1),
          },
          {
            title: "Verified and sealed by the Pactum contract",
            detail:
              state.phase === "done" && state.result?.evmTx ? (
                <a href={explorerTx(state.result.evmTx)} target="_blank" rel="noreferrer">
                  {state.result.evmTx.slice(0, 18)}…
                </a>
              ) : state.phase === "done" ? (
                "Already sealed."
              ) : idx === 2 ? (
                "The contract checks your ML-DSA-87 signature with QoreChain's pqcVerify precompile."
              ) : undefined,
            state: stepState(2),
          },
        ]}
      />
      {state.phase === "failed" && (
        <div className={`notice ${signedButUnsealed ? "warn" : "bad"}`} role="alert">
          <div className="notice-body">
            {signedButUnsealed ? (
              <>
                <span>
                  <strong>Your signature is on QoreChain, but it is not sealed yet.</strong> {state.error}
                </span>
                <span className="small">
                  Nothing is lost: this browser remembers the transaction, and anyone can seal it later from its hash.
                </span>
                {onRetrySeal && state.errorCode !== "AlreadyResponded" && (
                  <span>
                    <button className="btn" onClick={onRetrySeal}>
                      Try sealing again
                    </button>
                  </span>
                )}
              </>
            ) : (
              <>
                <span>{state.error}</span>
                {state.errorCode === "INSUFFICIENT_FUNDS" && (
                  <span>
                    <a href={NETWORK.faucet} target="_blank" rel="noreferrer">
                      Get free test QOR from the faucet
                    </a>
                  </span>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
