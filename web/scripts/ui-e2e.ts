/**
 * ui-e2e.ts - drive the real Pactum web app in a real browser, against the
 * live QoreChain testnet, with two wallets.
 *
 * The wallets are @qorechain/qorex-wallet-mock: QoreChain's official test
 * double of QoreX. It injects the same `window.qorex` objects and signs for
 * real (hybrid secp256k1 + ML-DSA-87), deriving accounts exactly as QoreX
 * does. Every transaction below lands on qorechain-diana.
 *
 *   pnpm dev            (in another terminal)
 *   pnpm ui-e2e         SHOTS_DIR=… to keep screenshots elsewhere
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createQorexMock } from "@qorechain/qorex-wallet-mock";
import {
  createClient,
  deriveNativeAccount,
  deriveUnifiedAccount,
  derivePqcCanonical,
  directSignerFromPrivateKey,
  ensurePqcRegistered,
  generateMnemonic,
} from "@qorechain/sdk";
import { chromium, type BrowserContext, type Page } from "playwright-core";
import { waitForNativeTx } from "../src/lib/chain";
import { NETWORK } from "../src/lib/config";
import { broadcastNative, sendMsg } from "../server/native";

const BASE = process.env.UI_BASE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR ?? "ui-shots";
mkdirSync(SHOTS, { recursive: true });

const env = (file: string) =>
  Object.fromEntries(
    readFileSync(file, "utf8")
      .split(/\r?\n/)
      .filter((l) => /^[A-Z0-9_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
  );

const step = (s: string) => console.log(`\n▸ ${s}`);
const ok = (s: string) => console.log(`  ✓ ${s}`);
const shot = (page: Page, name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });

/** A QoreX-style account (m/44'/118'), funded, with its canonical ML-DSA-87 key registered. */
async function qorexAccount(funderMnemonic: string) {
  const mnemonic = generateMnemonic();
  const native = await deriveNativeAccount(mnemonic);
  return { mnemonic, native, funderMnemonic };
}

async function main() {
  console.log(`UI end-to-end against ${BASE} on ${NETWORK.nativeChainId}`);

  step("Two QoreX wallets, funded, with registered ML-DSA-87 keys");
  const funderMnemonic = env("../contracts/.env").QORE_MNEMONIC;
  const funder = await deriveUnifiedAccount(funderMnemonic, 0);
  const alice = await qorexAccount(funderMnemonic);
  const bob = await qorexAccount(funderMnemonic);
  const fund = await broadcastNative(funder, [
    sendMsg(funder.cosmos, alice.native.address, 2_000_000n),
    sendMsg(funder.cosmos, bob.native.address, 2_000_000n),
  ]);
  assert.equal(fund.code, 0, fund.rawLog);
  await waitForNativeTx(fund.txHash);
  const client = createClient();
  for (const who of [alice, bob]) {
    const signer = await directSignerFromPrivateKey(who.native.privateKey, "qor");
    const pqcKeypair = derivePqcCanonical(who.native.address, who.mnemonic);
    const tx = await client.connectTx(signer, { pqcKeypair });
    await ensurePqcRegistered(tx, {
      pqcKeypair,
      rest: NETWORK.rest,
      fee: { amount: [{ denom: "uqor", amount: "60000" }], gas: "600000" },
    });
  }
  ok(`alice ${alice.native.address}`);
  ok(`bob   ${bob.native.address}`);

  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const wallet = async (mnemonic: string, viewport = { width: 1440, height: 1000 }): Promise<BrowserContext> => {
    const ctx = await browser.newContext({ viewport, acceptDownloads: true });
    await ctx.addInitScript({ content: createQorexMock({ profile: "current", mnemonic }).initScript() });
    return ctx;
  };

  const docBytes = Buffer.from(
    `%PDF-1.4\n% Pactum UI e2e\n1 0 obj << /Type /Catalog >> endobj\n% ${new Date().toISOString()} ${randomBytes(24).toString("hex")}\n%%EOF\n`,
  );
  const docFile = { name: "flat-4b-lease.pdf", mimeType: "application/pdf", buffer: docBytes };
  const title = `Flat 4B lease ${randomBytes(2).toString("hex")}`;

  try {
    // ── Alice creates ─────────────────────────────────────────────
    step("Alice creates an agreement in the browser");
    const a = await (await wallet(alice.mnemonic)).newPage();
    await a.goto(`${BASE}/new`);
    await a.getByRole("button", { name: "Connect QoreX" }).last().click();
    await a.getByText("You, the creator").waitFor();
    await a.locator('input[type="file"]').first().setInputFiles(docFile);
    await a.getByText("fingerprinted on this device").waitFor();
    await a.fill("#label", title);
    await a.fill("#party", bob.native.address);
    await a.getByRole("button", { name: "Add signer", exact: true }).click();
    await a.getByText("Has a registered ML-DSA-87 key").waitFor({ timeout: 20_000 });
    await a.getByText("7 days").click();
    await shot(a, "1-create-filled");
    await a.getByRole("button", { name: "Sign and create" }).click();
    await a.waitForURL(/\/a\/0x[0-9a-f]{64}$/, { timeout: 180_000 });
    await a.getByText("Agreement created.").waitFor({ timeout: 30_000 });
    const agreementUrl = a.url();
    ok(`created and sealed: ${agreementUrl}`);
    await shot(a, "2-agreement-created");

    // ── Bob signs ────────────────────────────────────────────────
    step("Bob opens the link, adds his copy and signs");
    const b = await (await wallet(bob.mnemonic)).newPage();
    await b.goto(agreementUrl);
    await b.getByRole("button", { name: "Connect QoreX" }).last().click();
    await b.getByText("You are asked to sign").waitFor();
    await b.getByLabel("Add your copy of the document").setInputFiles({ ...docFile, buffer: Buffer.from("not the same file") });
    await b.getByText("is not the document in this agreement").waitFor();
    ok("a different file is refused before signing");
    await b.getByLabel("Add your copy of the document").setInputFiles(docFile);
    await b.getByText("Your copy matches").waitFor();
    await b.getByRole("button", { name: "Sign agreement" }).click();
    await b.getByText("Executed", { exact: true }).waitFor({ timeout: 180_000 });
    ok("signed, sealed, and the agreement shows Executed");
    await shot(b, "3-agreement-executed");

    step("Bob verifies Alice's signature independently");
    await b.getByRole("button", { name: "Verify this signature yourself" }).first().click();
    await b.locator(".checks .check").nth(4).waitFor({ timeout: 60_000 });
    const failed = await b.locator(".check.fail .check-title").allTextContents();
    assert.equal(failed.length, 0, `verification checks failed: ${failed.join(", ")}`);
    assert.ok((await b.locator(".check.pass").count()) >= 5);
    ok("all five checks pass, including ML-DSA-87 in the browser and the live contract check");
    await shot(b, "4-verification");

    step("Evidence file: download, then verify it offline on /verify");
    const [download] = await Promise.all([
      b.waitForEvent("download"),
      b.getByRole("button", { name: "Download evidence file" }).click(),
    ]);
    const evidencePath = join(SHOTS, download.suggestedFilename());
    await download.saveAs(evidencePath);
    const v = await (await wallet(bob.mnemonic)).newPage();
    await v.goto(`${BASE}/verify`);
    await v.locator('input[type="file"]').first().setInputFiles(docFile);
    await v.getByText(title).waitFor({ timeout: 30_000 });
    ok("the document finds its agreement by fingerprint");
    await v.locator('input[accept*="json"]').setInputFiles(evidencePath);
    await v.getByLabel("Add it to check it matches").setInputFiles(docFile);
    await v.getByRole("button", { name: "Verify evidence" }).click();
    await v.getByText("Every check passed").waitFor({ timeout: 30_000 });
    ok("evidence file verifies with no network: ids, document, both ML-DSA-87 signatures");
    await shot(v, "5-verify-evidence");

    step("Alice sees it under My agreements");
    await a.goto(`${BASE}/me`);
    await a.getByText(title).waitFor({ timeout: 30_000 });
    ok("listed from the contract");
    await shot(a, "6-my-agreements");

    // ── Phone layout ─────────────────────────────────────────────
    step("Phone layout: no horizontal overflow on any page");
    const phone = await (await wallet(alice.mnemonic, { width: 390, height: 844 })).newPage();
    for (const [name, path] of [
      ["home", "/"],
      ["new", "/new"],
      ["verify", "/verify"],
      ["agreement", new URL(agreementUrl).pathname],
      ["mine", "/me"],
    ] as const) {
      await phone.goto(`${BASE}${path}`);
      await phone.waitForTimeout(2500);
      const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      await shot(phone, `m-${name}`);
      assert.ok(overflow <= 0, `${path} overflows by ${overflow}px at 390px wide`);
      ok(`${path} fits a 390px screen`);
    }
  } finally {
    await browser.close();
  }
  console.log("\nAll UI end-to-end checks passed.");
}

main().catch((err) => {
  console.error("\nUI E2E FAILED:", err);
  process.exitCode = 1;
});
