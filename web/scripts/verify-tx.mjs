/**
 * verify-tx.mjs - independently verify the ML-DSA-87 half of a QoreChain
 * hybrid-signed transaction.
 *
 *   node scripts/verify-tx.mjs <TX_HASH>
 *
 * 1. Fetch the raw transaction (TxRaw) from CometBFT RPC.
 * 2. Remove the PQCHybridSignature extension from the body bytes, byte-exact.
 * 3. Rebuild the hybrid sign bytes with @qorechain/pqc.
 * 4. Verify the ML-DSA-87 signature against the account's key registered on
 *    chain, (a) locally and (b) through the pqcVerify EVM precompile (eth_call).
 */
import { hybridSignBytes, mldsa87, shake256 } from "@qorechain/pqc";
import { createPublicClient, http, toHex } from "viem";

const CHAIN_ID = "qorechain-diana";
const RPC = "https://rpc-testnet.qore.host";
const REST = "https://api-testnet.qore.host";
const EVM_RPC = "https://evm-testnet.qore.host";
const PQC_VERIFY = "0x0000000000000000000000000000000000000a01";
const PQC_EXT_TYPE = "/qorechain.pqc.v1.PQCHybridSignature";

const PQC_ABI = [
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
];

// ---- minimal protobuf reader (enough to split TxRaw / TxBody / Any) --------
function readVarint(buf, pos) {
  let result = 0n;
  let shift = 0n;
  for (;;) {
    const b = buf[pos++];
    result |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) return [result, pos];
    shift += 7n;
  }
}

/** Every top-level field of a message: number, wire type, raw span and payload. */
function fields(buf) {
  const out = [];
  let pos = 0;
  while (pos < buf.length) {
    const start = pos;
    const [key, p1] = readVarint(buf, pos);
    pos = p1;
    const num = Number(key >> 3n);
    const wire = Number(key & 7n);
    let payload;
    if (wire === 0) {
      [, pos] = readVarint(buf, pos);
    } else if (wire === 2) {
      const [len, p2] = readVarint(buf, pos);
      payload = buf.subarray(p2, p2 + Number(len));
      pos = p2 + Number(len);
    } else if (wire === 1) {
      pos += 8;
    } else if (wire === 5) {
      pos += 4;
    } else {
      throw new Error(`unsupported wire type ${wire}`);
    }
    out.push({ num, wire, start, end: pos, payload });
  }
  return out;
}

const b64 = (s) => Uint8Array.from(Buffer.from(s, "base64"));
const concat = (parts) => Uint8Array.from(Buffer.concat(parts.map((p) => Buffer.from(p))));

// ---- main ------------------------------------------------------------------
const hash = (process.argv[2] ?? "").replace(/^0x/i, "").toUpperCase();
if (!/^[0-9A-F]{64}$/.test(hash)) {
  console.error("usage: node scripts/verify-tx.mjs <TX_HASH>");
  process.exit(1);
}

const rpcRes = await fetch(`${RPC}/tx?hash=0x${hash}`).then((r) => r.json());
if (!rpcRes.result) throw new Error(`tx not found: ${JSON.stringify(rpcRes.error ?? rpcRes)}`);
const txRaw = b64(rpcRes.result.tx);

const raw = fields(txRaw);
const bodyBytes = raw.find((f) => f.num === 1).payload;
const authInfoBytes = raw.find((f) => f.num === 2).payload;
const ecdsaSig = raw.find((f) => f.num === 3)?.payload;

// Find the PQC extension (TxBody field 1023, extension_options) and cut it out.
let pqcSig;
const kept = [];
for (const f of fields(bodyBytes)) {
  if (f.num === 1023 && f.wire === 2) {
    const any = fields(f.payload);
    const typeUrl = Buffer.from(any.find((a) => a.num === 1).payload).toString();
    if (typeUrl === PQC_EXT_TYPE) {
      const ext = fields(any.find((a) => a.num === 2).payload);
      // PQCHybridSignature: 1 algorithm_id, 2 pqc_signature, 3 pqc_public_key
      pqcSig = ext.find((e) => e.num === 2).payload;
      continue;
    }
  }
  kept.push(bodyBytes.subarray(f.start, f.end));
}
if (!pqcSig) throw new Error("no PQCHybridSignature extension: this transaction is classical only");
const bodyWithoutPqc = concat(kept);

// Signer: first message's sender, then its registered ML-DSA-87 key.
const decoded = await fetch(`${REST}/cosmos/tx/v1beta1/txs/${hash}`).then((r) => r.json());
const msg0 = decoded.tx.body.messages[0];
const signer = msg0.from_address ?? msg0.sender ?? msg0.signer;
const reg = await fetch(`${REST}/qorechain/pqc/v1/account/${signer}`).then((r) => r.json());
if (!reg.found) throw new Error(`${signer} has no registered PQC key`);
const pubkey = b64(reg.account.public_key);

// Try the current sign-bytes version first, then the legacy one.
let message;
let version;
for (const v of ["v2", "v1"]) {
  const m = hybridSignBytes(v, CHAIN_ID, bodyWithoutPqc, authInfoBytes);
  if (mldsa87.verify(pubkey, m, pqcSig)) {
    message = m;
    version = v;
    break;
  }
}

console.log(`tx            ${hash}`);
console.log(`signer        ${signer}`);
console.log(`ECDSA sig     ${ecdsaSig?.length ?? 0} bytes`);
console.log(`ML-DSA-87 sig ${pqcSig.length} bytes`);
console.log(`ML-DSA pubkey ${pubkey.length} bytes`);
console.log(`local verify  ${message ? `VALID (sign bytes ${version})` : "INVALID"}`);

if (message) {
  const client = createPublicClient({ transport: http(EVM_RPC) });
  try {
    const onchain = await client.readContract({
      address: PQC_VERIFY,
      abi: PQC_ABI,
      functionName: "pqcVerify",
      args: [toHex(pubkey), toHex(pqcSig), toHex(message)],
    });
    console.log(`pqcVerify     ${onchain ? "VALID (checked by the chain's EVM precompile)" : "INVALID"}`);
  } catch (err) {
    console.log(`pqcVerify     call failed: ${err.shortMessage ?? String(err).slice(0, 200)}`);
  }
  console.log(`sigil seed    ${Buffer.from(shake256(pqcSig, 32)).toString("hex")}`);
}
