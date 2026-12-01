/**
 * check-proof.ts - ask the deployed Pactum contract to verify any QoreChain
 * hybrid transaction with the live pqcVerify precompile (read-only, no gas).
 *
 *   pnpm check-proof <native tx hash>
 */
import { readFileSync } from "node:fs";
import { bech32 } from "@scure/base";
import { bytesToHex, createPublicClient, getAddress, hexToString, http } from "viem";
import { decodeHybridTxRaw } from "../test/helpers/hybrid.js";

const RPC = "https://rpc-testnet.qore.host";
const REST = "https://api-testnet.qore.host";
const EVM_RPC = "https://evm-testnet.qore.host";

const hash = (process.argv[2] ?? "").replace(/^0x/i, "").toUpperCase();
if (!/^[0-9A-F]{64}$/.test(hash)) {
  console.error("usage: pnpm check-proof <native tx hash>");
  process.exit(1);
}

const deployment = JSON.parse(readFileSync("deployments/qorechain-diana.json", "utf8"));
const abi = JSON.parse(readFileSync("artifacts/contracts/Pactum.sol/Pactum.json", "utf8")).abi;

const res = (await fetch(`${RPC}/tx?hash=0x${hash}`).then((r) => r.json())) as { result?: { tx: string } };
if (!res.result) throw new Error("transaction not found on qorechain-diana");
const d = decodeHybridTxRaw(Uint8Array.from(Buffer.from(res.result.tx, "base64")));

const decoded = (await fetch(`${REST}/cosmos/tx/v1beta1/txs/${hash}`).then((r) => r.json())) as {
  tx: { body: { messages: Array<Record<string, string>> } };
};
const sender = decoded.tx.body.messages[0].from_address ?? decoded.tx.body.messages[0].sender;
const signer = getAddress(bytesToHex(Uint8Array.from(bech32.fromWords(bech32.decode(sender as `qor1${string}`).words))));

const client = createPublicClient({ transport: http(EVM_RPC) });
const [memo, nativeTx, valid] = (await client.readContract({
  address: deployment.address,
  abi,
  functionName: "checkProof",
  args: [signer, { body: bytesToHex(d.body), authInfo: bytesToHex(d.authInfo), classicalSig: bytesToHex(d.classicalSig) }],
})) as [`0x${string}`, `0x${string}`, boolean];

console.log(`contract     ${deployment.address}`);
console.log(`signer       ${sender} (${signer})`);
console.log(`memo         ${memo === "0x" ? "(none)" : JSON.stringify(hexToString(memo))}`);
console.log(`native tx    ${nativeTx} ${nativeTx.slice(2).toUpperCase() === hash ? "(matches)" : "(MISMATCH)"}`);
console.log(`ML-DSA-87    ${valid ? "VALID, verified on chain by Pactum via pqcVerify" : "INVALID"}`);
