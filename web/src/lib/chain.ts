/**
 * Read access to QoreChain for the browser, the relayer and the scripts.
 * Everything here is read-only and comes straight from the chain.
 */
import {
  createPublicClient,
  defineChain,
  getAddress,
  http,
  parseEventLogs,
  type Address,
  type Hex,
} from "viem";
import type { Agreement, Seal } from "./agreement.js";
import { NETWORK, PACTUM, PQC_PRECOMPILES } from "./config.js";
import { base64ToBytes } from "./hybridTx.js";

export const qorechainDiana = defineChain({
  id: NETWORK.evmChainId,
  name: "QoreChain Testnet (diana)",
  nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: [NETWORK.evmRpc] } },
  blockExplorers: { default: { name: "QoreChain Explorer", url: NETWORK.explorer } },
  testnet: true,
});

export const publicClient = createPublicClient({
  chain: qorechainDiana,
  transport: http(NETWORK.evmRpc, { retryCount: 3, retryDelay: 400, timeout: 20_000 }),
});

export class ChainError extends Error {
  constructor(
    message: string,
    readonly code: "NOT_FOUND" | "NETWORK" | "BAD_RESPONSE" = "NETWORK",
  ) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** fetch JSON with a timeout and a few retries on network errors and 5xx. */
export async function getJson<T>(url: string, { retries = 3, timeoutMs = 15_000 } = {}): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctl.signal, headers: { accept: "application/json" } });
      if (res.status >= 500) throw new ChainError(`HTTP ${res.status} from ${new URL(url).host}`);
      return (await res.json()) as T;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await sleep(400 * 2 ** attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof ChainError ? lastErr : new ChainError(`cannot reach ${new URL(url).host}`);
}

// ─────────────────────────── native lane ───────────────────────────

export interface NativeTx {
  hash: string;
  height: number;
  code: number;
  log: string;
  txRaw: Uint8Array;
}

interface RpcTxResponse {
  result?: { hash: string; height: string; tx: string; tx_result: { code: number; log: string } };
  error?: { message: string; data?: string };
}

/** One lookup by hash; undefined while the node has not indexed it yet. */
export async function fetchNativeTx(hash: string): Promise<NativeTx | undefined> {
  const h = hash.replace(/^0x/i, "").toUpperCase();
  const res = await getJson<RpcTxResponse>(`${NETWORK.rpc}/tx?hash=0x${h}`);
  if (!res.result) return undefined;
  return {
    hash: res.result.hash.toUpperCase(),
    height: Number(res.result.height),
    code: res.result.tx_result.code,
    log: res.result.tx_result.log,
    txRaw: base64ToBytes(res.result.tx),
  };
}

/** Poll until the transaction is indexed (QoreX may return before inclusion). */
export async function waitForNativeTx(hash: string, timeoutMs = 45_000): Promise<NativeTx> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const tx = await fetchNativeTx(hash);
    if (tx) return tx;
    if (Date.now() > deadline) throw new ChainError(`transaction ${hash} was not found on ${NETWORK.nativeChainId}`, "NOT_FOUND");
    await sleep(1200);
  }
}

const blockTimeCache = new Map<number, Date>();

export async function nativeBlockTime(height: number): Promise<Date> {
  const hit = blockTimeCache.get(height);
  if (hit) return hit;
  const res = await getJson<{ result?: { block: { header: { time: string } } } }>(`${NETWORK.rpc}/block?height=${height}`);
  if (!res.result) throw new ChainError(`block ${height} not found`, "NOT_FOUND");
  const t = new Date(res.result.block.header.time);
  blockTimeCache.set(height, t);
  return t;
}

/** Spendable QOR of a native account, in uqor. */
export async function nativeBalance(qor: string): Promise<bigint> {
  const res = await getJson<{ balances?: Array<{ denom: string; amount: string }> }>(
    `${NETWORK.rest}/cosmos/bank/v1beta1/balances/${qor}`,
  );
  const b = res.balances?.find((x) => x.denom === NETWORK.denom);
  return b ? BigInt(b.amount) : 0n;
}

// ─────────────────────────── PQC precompiles ───────────────────────────

const KEY_STATUS_ABI = [
  {
    type: "function",
    name: "pqcKeyStatus",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [
      { name: "registered", type: "bool" },
      { name: "algorithmId", type: "uint8" },
      { name: "pubkey", type: "bytes" },
    ],
  },
] as const;

const VERIFY_ABI = [
  {
    type: "function",
    name: "pqcVerify",
    stateMutability: "view",
    inputs: [
      { name: "pubkey", type: "bytes" },
      { name: "signature", type: "bytes" },
      { name: "message", type: "bytes" },
    ],
    outputs: [{ name: "valid", type: "bool" }],
  },
] as const;

export interface PqcKey {
  registered: boolean;
  algorithmId: number;
  publicKey: Hex;
}

export async function pqcKeyStatus(account: Address): Promise<PqcKey> {
  const [registered, algorithmId, publicKey] = await publicClient.readContract({
    address: PQC_PRECOMPILES.keyStatus,
    abi: KEY_STATUS_ABI,
    functionName: "pqcKeyStatus",
    args: [account],
  });
  return { registered, algorithmId, publicKey };
}

/** Ask the chain's own ML-DSA verifier (eth_call, no gas). */
export async function pqcVerifyOnChain(publicKey: Hex, signature: Hex, message: Hex): Promise<boolean> {
  return publicClient.readContract({
    address: PQC_PRECOMPILES.verify,
    abi: VERIFY_ABI,
    functionName: "pqcVerify",
    args: [publicKey, signature, message],
  });
}

// ─────────────────────────── Pactum contract ───────────────────────────

export async function getAgreement(id: Hex): Promise<Agreement | undefined> {
  try {
    const a = await publicClient.readContract({ address: PACTUM.address, abi: PACTUM.abi, functionName: "getAgreement", args: [id] });
    return {
      id: a.id,
      docHash: a.docHash,
      creator: getAddress(a.creator),
      deadline: a.deadline,
      createdAt: a.createdAt,
      closedAt: a.closedAt,
      status: a.status,
      signedCount: a.signedCount,
      cancelTx: a.cancelTx,
      cancelBlock: a.cancelBlock,
      cancelKeyHash: a.cancelKeyHash,
      label: a.label,
      parties: a.parties.map((p) => getAddress(p)),
      seals: a.seals.map((s) => ({ ...s }) as Seal),
    };
  } catch (err) {
    if (err instanceof Error && /UnknownAgreement/.test(err.message)) return undefined;
    throw err;
  }
}

export async function agreementIdsOf(party: Address): Promise<Hex[]> {
  const count = await publicClient.readContract({
    address: PACTUM.address,
    abi: PACTUM.abi,
    functionName: "agreementCountOf",
    args: [party],
  });
  const ids: Hex[] = [];
  const page = 100n;
  for (let offset = 0n; offset < count; offset += page) {
    const chunk = await publicClient.readContract({
      address: PACTUM.address,
      abi: PACTUM.abi,
      functionName: "agreementsOf",
      args: [party, offset, page],
    });
    ids.push(...chunk);
  }
  return ids;
}

export async function agreementIdsForDocument(docHash: Hex): Promise<Hex[]> {
  return [
    ...(await publicClient.readContract({
      address: PACTUM.address,
      abi: PACTUM.abi,
      functionName: "agreementsForDocument",
      args: [docHash],
    })),
  ];
}

export interface SealEvent {
  /** The EVM transaction in which the contract verified and recorded it. */
  evmTx: Hex;
  /** The ML-DSA-87 key the contract verified it with, from the event log. */
  publicKey: Hex;
}

/**
 * The event the contract emitted when it sealed a party's response (or the
 * creator's withdrawal), found from the block the contract recorded. It holds
 * the exact key used, so the signature stays checkable after key rotation.
 */
export async function findSealEvent(id: Hex, party: Address | "cancel", block: bigint): Promise<SealEvent | undefined> {
  if (block === 0n) return undefined;
  const logs = await publicClient.getLogs({ address: PACTUM.address, fromBlock: block, toBlock: block });
  if (party === "cancel") {
    const hit = parseEventLogs({ abi: PACTUM.abi, logs, eventName: "Cancelled" }).find(
      (e) => e.args.id.toLowerCase() === id.toLowerCase(),
    );
    return hit && { evmTx: hit.transactionHash, publicKey: hit.args.pqcPublicKey };
  }
  const hit = parseEventLogs({ abi: PACTUM.abi, logs, eventName: ["Signed", "Declined"] }).find(
    (e) => e.args.id.toLowerCase() === id.toLowerCase() && getAddress(e.args.party) === getAddress(party),
  );
  return hit && { evmTx: hit.transactionHash, publicKey: hit.args.pqcPublicKey };
}

/** The EVM transaction that sealed a party's response. */
export async function findSealingTx(id: Hex, party: Address, sealedBlock: bigint): Promise<Hex | undefined> {
  return (await findSealEvent(id, party, sealedBlock))?.evmTx;
}

/** The terms' salt, from the AgreementCreated event (in the creator's sealing block). */
export async function findCreationSalt(id: Hex, block: bigint): Promise<Hex | undefined> {
  const logs = await publicClient.getLogs({ address: PACTUM.address, fromBlock: block, toBlock: block });
  const hit = parseEventLogs({ abi: PACTUM.abi, logs, eventName: "AgreementCreated" }).find(
    (e) => e.args.id.toLowerCase() === id.toLowerCase(),
  );
  return hit?.args.salt;
}

/** Totals and the newest agreements, straight from the contract. */
export async function pactumActivity(limit = 6): Promise<{ agreements: bigint; signatures: bigint; recent: Hex[] }> {
  const [agreements, signatures, recent] = await Promise.all([
    publicClient.readContract({ address: PACTUM.address, abi: PACTUM.abi, functionName: "agreementCount" }),
    publicClient.readContract({ address: PACTUM.address, abi: PACTUM.abi, functionName: "signatureCount" }),
    publicClient.readContract({ address: PACTUM.address, abi: PACTUM.abi, functionName: "recentAgreements", args: [BigInt(limit)] }),
  ]);
  return { agreements, signatures, recent: [...recent] };
}

/** Re-run the contract's own verification of a proof, live (eth_call). */
export async function checkProofOnChain(
  account: Address,
  proof: { body: Hex; authInfo: Hex; classicalSig: Hex },
): Promise<{ memo: Hex; nativeTx: Hex; valid: boolean }> {
  const [memo, nativeTx, valid] = await publicClient.readContract({
    address: PACTUM.address,
    abi: PACTUM.abi,
    functionName: "checkProof",
    args: [account, proof],
  });
  return { memo, nativeTx, valid };
}
