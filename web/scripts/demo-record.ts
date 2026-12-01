/**
 * demo-record.ts - record the demo video's scenes from the live app.
 *
 * Two QoreX-derived test wallets (@qorechain/qorex-wallet-mock, real hybrid
 * signing) use the real site against the QoreChain testnet; every transaction
 * in the video is real. Frames come from the browser's screencast (sharper
 * than page video recording); demo/assemble.py turns them into the film.
 *
 *   DEMO_BASE=https://pactum-eight.vercel.app pnpm exec tsx scripts/demo-record.ts
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createQorexMock } from "@qorechain/qorex-wallet-mock";
import {
  createClient,
  deriveNativeAccount,
  derivePqcCanonical,
  deriveUnifiedAccount,
  directSignerFromPrivateKey,
  ensurePqcRegistered,
  generateMnemonic,
} from "@qorechain/sdk";
import { chromium, type BrowserContext, type CDPSession, type Locator, type Page } from "playwright-core";
import { waitForNativeTx } from "../src/lib/chain";
import { NETWORK } from "../src/lib/config";
import { broadcastNative, sendMsg } from "../server/native";

const BASE = process.env.DEMO_BASE ?? "https://pactum-eight.vercel.app";
const OUT = join("..", "demo", "out", "frames");
const VIEW = { width: 1600, height: 900 };
const SCALE = 1.2; // 1920 x 1080 device pixels

const env = (file: string) =>
  Object.fromEntries(
    readFileSync(file, "utf8")
      .split(/\r?\n/)
      .filter((l) => /^[A-Z0-9_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
  );
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── a visible pointer, since headless browsers draw none ────────────────
const CURSOR = `
(() => {
  const add = () => {
    if (document.getElementById("demo-cursor")) return;
    const c = document.createElement("div");
    c.id = "demo-cursor";
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l15 10-7 1.3L8.6 20z" fill="#151b30" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    Object.assign(c.style, { position: "fixed", left: "0px", top: "0px", zIndex: 2147483647, pointerEvents: "none",
      transform: "translate(-3px,-2px)", filter: "drop-shadow(0 2px 3px rgba(0,0,0,.25))" });
    document.documentElement.appendChild(c);
    const s = window.__cursor || { x: innerWidth * 0.62, y: innerHeight * 0.55 };
    window.__cursor = s;
    c.style.left = s.x + "px"; c.style.top = s.y + "px";
  };
  window.__cursorMove = (x, y, ms) => new Promise((done) => {
    add();
    const c = document.getElementById("demo-cursor");
    const s = window.__cursor; const x0 = s.x, y0 = s.y; const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms); const e = k < 0.5 ? 2*k*k : 1 - Math.pow(-2*k + 2, 2) / 2;
      s.x = x0 + (x - x0) * e; s.y = y0 + (y - y0) * e;
      c.style.left = s.x + "px"; c.style.top = s.y + "px";
      k < 1 ? requestAnimationFrame(step) : done();
    };
    requestAnimationFrame(step);
  });
  window.__cursorClick = () => {
    const s = window.__cursor; const r = document.createElement("div");
    Object.assign(r.style, { position: "fixed", left: (s.x - 18) + "px", top: (s.y - 18) + "px", width: "36px", height: "36px",
      borderRadius: "50%", border: "2px solid #5b3fc4", zIndex: 2147483646, pointerEvents: "none",
      transition: "transform 450ms ease, opacity 450ms ease", transform: "scale(.4)", opacity: "1" });
    document.documentElement.appendChild(r);
    requestAnimationFrame(() => { r.style.transform = "scale(1.4)"; r.style.opacity = "0"; });
    setTimeout(() => r.remove(), 500);
  };
  window.__smoothScroll = (to, ms) => new Promise((done) => {
    const y0 = scrollY; const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms); const e = k < 0.5 ? 4*k*k*k : 1 - Math.pow(-2*k + 2, 3) / 2;
      scrollTo(0, y0 + (to - y0) * e);
      k < 1 ? requestAnimationFrame(step) : done();
    };
    requestAnimationFrame(step);
  });
  document.addEventListener("DOMContentLoaded", add);
})();
`;

declare global {
  interface Window {
    __cursorMove(x: number, y: number, ms: number): Promise<void>;
    __cursorClick(): void;
    __smoothScroll(to: number, ms: number): Promise<void>;
  }
}

async function point(page: Page, target: Locator, ms = 700) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error("target not visible");
  await page.evaluate(([x, y, t]) => window.__cursorMove(x, y, t), [box.x + box.width / 2, box.y + box.height / 2, ms] as const);
}

async function click(page: Page, target: Locator, ms = 700) {
  await point(page, target, ms);
  await sleep(120);
  await page.evaluate(() => window.__cursorClick());
  await target.click();
}

async function type(page: Page, target: Locator, text: string, delay = 38) {
  await click(page, target);
  await target.pressSequentially(text, { delay });
}

async function scrollTo(page: Page, selector: string, offset = 90, ms = 1400) {
  await page.evaluate(
    ([sel, off, t]) => {
      const el = document.querySelector(sel as string) as HTMLElement;
      return window.__smoothScroll(el.getBoundingClientRect().top + scrollY - (off as number), t as number);
    },
    [selector, offset, ms] as const,
  );
}

// ── screencast recorder ─────────────────────────────────────────────────
class Recorder {
  private session?: CDPSession;
  private frames: Array<{ file: string; t: number }> = [];
  private marks: Array<{ start: number; end?: number }> = [];
  private dir = "";
  private n = 0;
  private t0 = 0;

  constructor(private page: Page) {}

  async start(scene: string) {
    this.dir = join(OUT, scene);
    rmSync(this.dir, { recursive: true, force: true });
    mkdirSync(this.dir, { recursive: true });
    this.frames = [];
    this.marks = [];
    this.n = 0;
    this.t0 = Date.now() / 1000;
    this.session = await this.page.context().newCDPSession(this.page);
    this.session.on("Page.screencastFrame", (f) => {
      const file = `${String(this.n++).padStart(5, "0")}.jpg`;
      writeFileSync(join(this.dir, file), Buffer.from(f.data, "base64"));
      this.frames.push({ file, t: f.metadata.timestamp ?? Date.now() / 1000 });
      void this.session?.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => undefined);
    });
    await this.session.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
    // A nudge so the first frame arrives even on a static page.
    await this.page.evaluate(() => window.scrollBy(0, 0));
  }

  /** Mark a stretch the editor may speed up (waiting on the chain). */
  fastStart() {
    this.marks.push({ start: Date.now() / 1000 });
  }
  fastEnd() {
    const m = this.marks[this.marks.length - 1];
    if (m && m.end === undefined) m.end = Date.now() / 1000;
  }

  async stop() {
    const end = Date.now() / 1000;
    await this.session?.send("Page.stopScreencast").catch(() => undefined);
    await this.session?.detach().catch(() => undefined);
    writeFileSync(join(this.dir, "meta.json"), JSON.stringify({ start: this.t0, end, frames: this.frames, fast: this.marks }, null, 1));
    console.log(`  recorded ${this.frames.length} frames, ${(end - this.t0).toFixed(1)}s`);
  }
}

async function qorexAccount() {
  const mnemonic = generateMnemonic();
  return { mnemonic, native: await deriveNativeAccount(mnemonic) };
}

async function main() {
  console.log(`Recording against ${BASE}`);
  const funder = await deriveUnifiedAccount(env("../contracts/.env").QORE_MNEMONIC, 0);
  const alice = await qorexAccount();
  const bob = await qorexAccount();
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
    await ensurePqcRegistered(tx, { pqcKeypair, rest: NETWORK.rest, fee: { amount: [{ denom: "uqor", amount: "60000" }], gas: "600000" } });
  }
  console.log(`wallets ready: ${alice.native.address}, ${bob.native.address}`);

  const doc = {
    name: "Flat-4B-Lease-2027.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(`%PDF-1.4\n% Lease, Flat 4B, 2027\n1 0 obj << /Type /Catalog >> endobj\n% ${randomBytes(24).toString("hex")}\n%%EOF\n`),
  };
  const draft = { ...doc, name: "Flat-4B-Lease-2027-draft.pdf", buffer: Buffer.from(`%PDF-1.4\n% draft ${randomBytes(8).toString("hex")}\n%%EOF\n`) };

  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const wallet = async (mnemonic: string): Promise<BrowserContext> => {
    const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: SCALE, acceptDownloads: true });
    await ctx.addInitScript({ content: createQorexMock({ profile: "current", mnemonic }).initScript() });
    await ctx.addInitScript({ content: CURSOR });
    return ctx;
  };

  try {
    const a = await (await wallet(alice.mnemonic)).newPage();
    const recA = new Recorder(a);

    // ── landing ──────────────────────────────────────────────────────
    console.log("scene: landing");
    await a.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await a.evaluate(() => window.__cursorMove(innerWidth * 0.7, innerHeight * 0.75, 10));
    await a.reload({ waitUntil: "domcontentloaded" });
    await recA.start("landing");
    await sleep(4200); // hero fades in, the seal draws itself
    await point(a, a.getByRole("link", { name: "Start an agreement" }).first(), 900);
    await sleep(1500);
    await scrollTo(a, ".section.alt", 0, 1800);
    await sleep(3600);
    await scrollTo(a, "#how", 0, 1600);
    await sleep(3400);
    await scrollTo(a, ".timeline", 220, 1600);
    await sleep(4200);
    await scrollTo(a, ".stats", 220, 1600);
    await sleep(4300);
    await recA.stop();

    // ── create ───────────────────────────────────────────────────────
    console.log("scene: create");
    await a.goto(`${BASE}/new`, { waitUntil: "networkidle" });
    await recA.start("create");
    await sleep(900);
    await click(a, a.getByRole("button", { name: "Connect QoreX" }).last());
    await a.getByText("You, the creator").waitFor();
    await sleep(900);
    await point(a, a.locator(".dropzone").first());
    await a.evaluate(() => window.__cursorClick());
    await a.locator('input[type="file"]').first().setInputFiles(doc);
    await a.getByText("fingerprinted on this device").waitFor();
    await sleep(1800);
    await type(a, a.locator("#party"), bob.native.address, 14);
    await click(a, a.getByRole("button", { name: "Add signer", exact: true }), 500);
    await a.getByText("Has a registered ML-DSA-87 key").waitFor({ timeout: 20_000 });
    await sleep(900);
    await type(a, a.locator("#label"), "Flat 4B lease, 2027", 45);
    await click(a, a.getByText("7 days"), 600);
    await sleep(2600); // the preview, with its seal
    await click(a, a.getByRole("button", { name: "Sign and create" }));
    recA.fastStart();
    await a.waitForURL(/\/a\/0x[0-9a-f]{64}$/, { timeout: 180_000 });
    await a.getByText("Agreement created.").waitFor({ timeout: 30_000 });
    recA.fastEnd();
    await sleep(3800); // seal stamps in
    const agreementUrl = a.url();
    await recA.stop();

    // ── second signer ────────────────────────────────────────────────
    console.log("scene: sign");
    const b = await (await wallet(bob.mnemonic)).newPage();
    const recB = new Recorder(b);
    await b.goto(agreementUrl, { waitUntil: "networkidle" });
    await recB.start("sign");
    await sleep(900);
    await click(b, b.getByRole("button", { name: "Connect QoreX" }).last());
    await b.getByText("You are asked to sign").waitFor();
    await sleep(500);
    await point(b, b.getByLabel("Add your copy of the document"));
    await b.evaluate(() => window.__cursorClick());
    await b.getByLabel("Add your copy of the document").setInputFiles(draft);
    await b.getByText("is not the document in this agreement").waitFor();
    await sleep(2200);
    await b.evaluate(() => window.__cursorClick());
    await b.getByLabel("Add your copy of the document").setInputFiles(doc);
    await b.getByText("Your copy matches").waitFor();
    await sleep(1300);
    await click(b, b.getByRole("button", { name: "Sign agreement" }));
    recB.fastStart();
    await b.getByText("Executed", { exact: true }).waitFor({ timeout: 180_000 });
    recB.fastEnd();
    await sleep(800);
    await b.evaluate(() => window.__smoothScroll(0, 900));
    await sleep(2600);
    await recB.stop();

    // ── verify a signature ───────────────────────────────────────────
    console.log("scene: verify");
    await recB.start("verify");
    await sleep(400);
    await click(b, b.getByRole("button", { name: "Verify this signature yourself" }).first(), 900);
    await b.locator(".checks .check").nth(4).waitFor({ timeout: 60_000 });
    await sleep(600);
    await scrollTo(b, ".checks", 260, 900);
    await sleep(3600);
    await recB.stop();

    // ── evidence ─────────────────────────────────────────────────────
    console.log("scene: evidence");
    await recB.start("evidence");
    await sleep(300);
    const [download] = await Promise.all([
      b.waitForEvent("download"),
      click(b, b.getByRole("button", { name: "Download evidence file" }), 800),
    ]);
    const evidencePath = join(OUT, download.suggestedFilename());
    await download.saveAs(evidencePath);
    await sleep(900);
    await b.goto(`${BASE}/verify`, { waitUntil: "networkidle" });
    await sleep(700);
    await point(b, b.locator(".dropzone").first());
    await b.evaluate(() => window.__cursorClick());
    await b.locator('input[type="file"]').first().setInputFiles(doc);
    await b.getByText("Flat 4B lease, 2027").waitFor({ timeout: 30_000 });
    await sleep(1600);
    await scrollTo(b, "#v-ev", 100, 1100);
    await point(b, b.locator('input[accept*="json"]').locator(".."));
    await b.evaluate(() => window.__cursorClick());
    await b.locator('input[accept*="json"]').setInputFiles(evidencePath);
    await b.getByLabel("Add it to check it matches").setInputFiles(doc);
    await sleep(500);
    await click(b, b.getByRole("button", { name: "Verify evidence" }), 600);
    await b.getByText("Every check passed").waitFor({ timeout: 30_000 });
    await sleep(600);
    await scrollTo(b, ".checks", 300, 900);
    await sleep(2600);
    await recB.stop();

    // ── my agreements ────────────────────────────────────────────────
    console.log("scene: mine");
    await a.goto(`${BASE}/me`, { waitUntil: "networkidle" });
    await a.getByText("Flat 4B lease, 2027").waitFor({ timeout: 30_000 });
    await recA.start("mine");
    await sleep(1200);
    await point(a, a.getByText("Flat 4B lease, 2027").first(), 1000);
    await sleep(3800);
    await recA.stop();

    writeFileSync(join(OUT, "run.json"), JSON.stringify({ base: BASE, agreement: agreementUrl, recordedAt: new Date().toISOString() }, null, 2));
    console.log(`done: ${agreementUrl}`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("RECORDING FAILED:", err);
  process.exitCode = 1;
});
