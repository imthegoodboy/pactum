/**
 * e2e.ts - end-to-end test of Pactum on the live QoreChain testnet.
 *
 * Creates three fresh accounts, funds them from the deployer, registers their
 * ML-DSA-87 keys, then runs every flow through the real relayer and the real
 * contract and checks the on-chain state after each step. Nothing is mocked.
 *
 *   pnpm e2e                       relayer in-process
 *   E2E_RELAY_URL=http://localhost:5173 pnpm e2e    through the HTTP API
 */
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { mldsa87 } from "@qorechain/pqc";
import { deriveUnifiedAccount, generateMnemonic, type UnifiedAccount } from "@qorechain/sdk";
import { getAddress, hexToBytes, hexToString, type Hex } from "viem";
import { evmToQor } from "../src/lib/address";
import { buildMemo, computeAgreementId, Response, Status, type Action, type Terms } from "../src/lib/agreement";
import { checkProofOnChain, findSealingTx, getAgreement, pqcKeyStatus, waitForNativeTx } from "../src/lib/chain";
import { explorerTx, NETWORK, PACTUM } from "../src/lib/config";
import { decodeHybridTx, toContractProof } from "../src/lib/hybridTx";
import { broadcastNative, ensurePqcKey, sendMsg } from "../server/native";
import { createRelayer, RelayError, type RelayOutput, type TermsJson } from "../server/relayer";

const env = Object.fromEntries(
  readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((l) => /^[A-Z0-9_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);
const deployerEnv = Object.fromEntries(
  readFileSync("../contracts/.env", "utf8")
    .split(/\r?\n/)
    .filter((l) => /^[A-Z0-9_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);

const relayer = createRelayer(env.RELAYER_MNEMONIC);
const RELAY_URL = process.env.E2E_RELAY_URL;

const step = (s: string) => console.log(`\n▸ ${s}`);
const ok = (s: string) => console.log(`  ✓ ${s}`);

async function relay(txHash: string, terms?: Terms): Promise<RelayOutput> {
  const termsJson: TermsJson | undefined = terms && {
    docHash: terms.docHash,
    parties: terms.parties,
    deadline: terms.deadline.toString(),
    salt: terms.salt,
    label: terms.label,
  };
  if (!RELAY_URL) return relayer.relay({ txHash, terms: termsJson });
  const res = await fetch(`${RELAY_URL}/api/relay`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ txHash, terms: termsJson }),
  });
  const body = await res.json();
  if (!res.ok) throw new RelayError(res.status, body.error, body.message);
  return body;
}

/** Exactly what the web app asks QoreX to sign: a 1 uqor self-transfer with the memo. */
async function act(who: UnifiedAccount, action: Action, id: Hex): Promise<string> {
  const res = await broadcastNative(who, [sendMsg(who.cosmos, who.cosmos, 1n)], { memo: buildMemo(action, id) });
  assert.equal(res.code, 0, `native tx failed: ${res.rawLog}`);
  await waitForNativeTx(res.txHash);
  return res.txHash;
}

async function expectRelayError(p: Promise<unknown>, code: string) {
  try {
    await p;
  } catch (err) {
    assert.ok(err instanceof RelayError, `expected RelayError, got ${err}`);
    assert.equal(err.code, code, `expected ${code}, got ${err.code}: ${err.message}`);
    return;
  }
  assert.fail(`expected ${code}, but the call succeeded`);
}

function newTerms(parties: UnifiedAccount[], label: string, doc: Buffer): Terms {
  return {
    docHash: `0x${createHash("sha256").update(doc).digest("hex")}`,
    parties: parties.map((p) => getAddress(p.evm)),
    deadline: BigInt(Math.floor(Date.now() / 1000) + 7 * 24 * 3600),
    salt: `0x${randomBytes(32).toString("hex")}`,
    label,
  };
}

async function main() {
  console.log(`Pactum ${PACTUM.address} on ${NETWORK.nativeChainId}${RELAY_URL ? ` via ${RELAY_URL}` : ""}`);

  step("Three fresh accounts, funded and with registered ML-DSA-87 keys");
  const funder = await deriveUnifiedAccount(deployerEnv.QORE_MNEMONIC, 0);
  const [alice, bob, carol] = await Promise.all([0, 1, 2].map(() => deriveUnifiedAccount(generateMnemonic(), 0)));
  const fund = await broadcastNative(funder, [alice, bob, carol].map((a) => sendMsg(funder.cosmos, a.cosmos, 2_000_000n)));
  assert.equal(fund.code, 0, fund.rawLog);
  await waitForNativeTx(fund.txHash);
  for (const a of [alice, bob, carol]) await ensurePqcKey(a);
  for (const a of [alice, bob, carol]) {
    const k = await pqcKeyStatus(getAddress(a.evm));
    assert.ok(k.registered, `${a.cosmos} key not visible through pqcKeyStatus`);
  }
  ok(`alice ${alice.cosmos}`);
  ok(`bob   ${bob.cosmos}`);
  ok(`carol ${carol.cosmos}`);

  // ── Flow 1: three-party agreement, executed ───────────────────────────
  step("Alice creates a three-party agreement");
  const doc1 = Buffer.from(`Pactum e2e lease ${new Date().toISOString()}\n${randomBytes(64).toString("hex")}`);
  const t1 = newTerms([alice, bob, carol], "E2E lease", doc1);
  const id1 = computeAgreementId(t1, NETWORK.evmChainId, PACTUM.address);
  const onchainId = await (await import("../src/lib/chain")).publicClient.readContract({
    address: PACTUM.address,
    abi: PACTUM.abi,
    functionName: "agreementId",
    args: [t1],
  });
  assert.equal(id1, onchainId, "local id derivation differs from the contract's");
  ok(`agreement id ${id1} (local derivation matches the contract)`);

  const c1 = await act(alice, "create", id1);
  const r1 = await relay(c1, t1);
  assert.equal(r1.status, "sealed");
  ok(`create sealed: native ${c1}, EVM ${r1.evmTx}`);

  step("The relayer cannot be fooled by altered terms");
  await expectRelayError(relay(c1, { ...t1, label: "E2E lease (tampered)" }), "TERMS_MISMATCH");
  ok("tampered label refused before reaching the chain");

  step("Relaying the same transaction again is idempotent");
  assert.equal((await relay(c1, t1)).status, "already-sealed");
  ok("already-sealed, no second transaction");

  step("Bob and Carol sign");
  const s1 = await act(bob, "sign", id1);
  assert.equal((await relay(s1)).status, "sealed");
  let a1 = await getAgreement(id1);
  assert.equal(a1?.status, Status.Open);
  const s2 = await act(carol, "sign", id1);
  assert.equal((await relay(s2)).status, "sealed");
  a1 = await getAgreement(id1);
  assert.ok(a1);
  assert.equal(a1.status, Status.Executed);
  assert.equal(a1.signedCount, 3);
  assert.deepEqual(
    a1.seals.map((s) => s.response),
    [Response.Signed, Response.Signed, Response.Signed],
  );
  assert.equal(a1.seals[1].nativeTx.slice(2).toUpperCase(), s1);
  ok("executed: 3 of 3 signatures sealed, native tx hashes recorded by the contract");

  step("Independent verification of Bob's signature, three ways");
  const native = await waitForNativeTx(s1);
  const d = decodeHybridTx(native.txRaw, NETWORK.nativeChainId);
  const key = await pqcKeyStatus(getAddress(bob.evm));
  assert.ok(mldsa87.verify(hexToBytes(key.publicKey), d.signBytes!, d.pqcSignature!));
  ok("ML-DSA-87 verifies locally (FIPS 204 implementation)");
  const live = await checkProofOnChain(getAddress(bob.evm), toContractProof(d));
  assert.ok(live.valid);
  assert.equal(hexToString(live.memo), buildMemo("sign", id1));
  ok("the contract re-verifies it live through pqcVerify");
  const sealing = await findSealingTx(id1, getAddress(bob.evm), a1.seals[1].sealedBlock);
  assert.ok(sealing);
  ok(`sealing EVM transaction found from the recorded block: ${sealing}`);

  step("Executed agreements refuse more responses");
  const late = await act(bob, "decline", id1);
  await expectRelayError(relay(late), "AgreementNotOpen");
  ok("decline after execution refused (simulated, no gas spent)");

  // ── Flow 2: declined ─────────────────────────────────────────────────
  step("Bob declines a second agreement");
  const t2 = newTerms([alice, bob], "E2E NDA", Buffer.from(`nda ${randomBytes(32).toString("hex")}`));
  const id2 = computeAgreementId(t2, NETWORK.evmChainId, PACTUM.address);
  await relay(await act(alice, "create", id2), t2);
  await relay(await act(bob, "decline", id2));
  const a2 = await getAgreement(id2);
  assert.equal(a2?.status, Status.Declined);
  assert.equal(a2?.seals[1].response, Response.Declined);
  ok("declined and closed");

  step("Carol, not a party, cannot sign it");
  const t3 = newTerms([alice, bob], "E2E outsider check", Buffer.from(`x ${randomBytes(16).toString("hex")}`));
  const id3 = computeAgreementId(t3, NETWORK.evmChainId, PACTUM.address);
  await relay(await act(alice, "create", id3), t3);
  await expectRelayError(relay(await act(carol, "sign", id3)), "NotAParty");
  ok("outsider refused");

  // ── Flow 3: withdrawn ────────────────────────────────────────────────
  step("Bob cannot withdraw Alice's agreement; Alice can");
  await expectRelayError(relay(await act(bob, "cancel", id3)), "InvalidPqcSignature");
  ok("cancel signed by the wrong key refused");
  await relay(await act(alice, "cancel", id3));
  const a3 = await getAgreement(id3);
  assert.equal(a3?.status, Status.Cancelled);
  ok("withdrawn by the creator");

  console.log(`\nAll end-to-end checks passed on ${NETWORK.nativeChainId}.`);
  console.log(`Agreement executed: ${id1}`);
  console.log(`Creator's tx:       ${explorerTx(c1)}`);
  console.log(`Parties:            ${a1.parties.map((p) => evmToQor(p)).join(", ")}`);
}

main().catch((err) => {
  console.error("\nE2E FAILED:", err instanceof RelayError ? `${err.code}: ${err.message}` : err);
  process.exitCode = 1;
});
