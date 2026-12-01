import { PACTUM_ABI, PACTUM_DEPLOYMENT } from "../generated/pactum.js";

/** QoreChain testnet (qorechain-diana). Every endpoint sends CORS headers. */
export const NETWORK = {
  nativeChainId: "qorechain-diana",
  evmChainId: 9800,
  rpc: "https://rpc-testnet.qore.host",
  rest: "https://api-testnet.qore.host",
  evmRpc: "https://evm-testnet.qore.host",
  explorer: "https://explore.qore.network",
  faucet: "https://dashboard.qorechain.io/faucet",
  denom: "uqor",
  bech32Prefix: "qor",
} as const;

export const PACTUM = {
  address: PACTUM_DEPLOYMENT.address as `0x${string}`,
  deploymentBlock: BigInt(PACTUM_DEPLOYMENT.deploymentBlock),
  deploymentTx: PACTUM_DEPLOYMENT.deploymentTx as `0x${string}`,
  abi: PACTUM_ABI,
} as const;

export const PQC_PRECOMPILES = {
  verify: "0x0000000000000000000000000000000000000a01",
  keyStatus: "0x0000000000000000000000000000000000000a02",
} as const;

export const LIMITS = {
  maxParties: 16,
  maxLabelBytes: 80,
  /** Hashing reads the whole file into memory; keep it sane on phones. */
  maxFileBytes: 200 * 1024 * 1024,
} as const;

/** The two-minute demo, recorded from this app on the testnet. */
export const DEMO_VIDEO = "https://youtu.be/xuBBu5oahBo";

export const explorerTx = (hash: string) => `${NETWORK.explorer}/tx/${hash}`;
export const explorerAddress = (addr: string) => `${NETWORK.explorer}/address/${addr}`;
