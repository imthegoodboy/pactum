import { encodeAbiParameters, keccak256, toBytes, type Address, type Hex } from "viem";

export type Action = "create" | "sign" | "decline" | "cancel";
export const ACTIONS: readonly Action[] = ["create", "sign", "decline", "cancel"];

export interface Terms {
  docHash: Hex;
  parties: Address[];
  deadline: bigint;
  salt: Hex;
  label: string;
}

export enum Status {
  None = 0,
  Open = 1,
  Executed = 2,
  Declined = 3,
  Cancelled = 4,
  Expired = 5,
}

export enum Response {
  Pending = 0,
  Signed = 1,
  Declined = 2,
}

export interface Seal {
  response: Response;
  sealedAt: bigint;
  sealedBlock: bigint;
  nativeTx: Hex;
  /** keccak256 of the ML-DSA-87 key that verified it (the key is in the event log). */
  keyHash: Hex;
}

export interface Agreement {
  id: Hex;
  docHash: Hex;
  creator: Address;
  deadline: bigint;
  createdAt: bigint;
  closedAt: bigint;
  status: Status;
  signedCount: number;
  cancelTx: Hex;
  cancelBlock: bigint;
  cancelKeyHash: Hex;
  label: string;
  parties: readonly Address[];
  seals: readonly Seal[];
}

export const ID_DOMAIN = keccak256(toBytes("Pactum.Agreement.v1"));
export const ZERO_HASH: Hex = `0x${"00".repeat(32)}`;

/** Same derivation as Pactum.agreementId (abi.encode of every term). */
export function computeAgreementId(terms: Terms, evmChainId: number, contract: Address): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "bytes32" },
        { type: "uint256" },
        { type: "address" },
        { type: "bytes32" },
        { type: "bytes32" },
        { type: "uint64" },
        { type: "bytes32" },
        { type: "bytes32" },
      ],
      [
        ID_DOMAIN,
        BigInt(evmChainId),
        contract,
        terms.docHash,
        keccak256(encodeAbiParameters([{ type: "address[]" }], [terms.parties])),
        terms.deadline,
        terms.salt,
        keccak256(toBytes(terms.label)),
      ],
    ),
  );
}

export function buildMemo(action: Action, id: Hex): string {
  return `pactum:v1:${action}:${id.toLowerCase()}`;
}

const MEMO_RE = /^pactum:v1:(create|sign|decline|cancel):(0x[0-9a-f]{64})$/;

export function parseMemo(memo: string): { action: Action; id: Hex } | undefined {
  const m = MEMO_RE.exec(memo);
  return m ? { action: m[1] as Action, id: m[2] as Hex } : undefined;
}

export function randomSalt(): Hex {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return `0x${Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")}`;
}

export function labelBytes(label: string): number {
  return new TextEncoder().encode(label).length;
}

export const STATUS_TEXT: Record<Status, string> = {
  [Status.None]: "Unknown",
  [Status.Open]: "Awaiting signatures",
  [Status.Executed]: "Executed",
  [Status.Declined]: "Declined",
  [Status.Cancelled]: "Withdrawn",
  [Status.Expired]: "Expired",
};
