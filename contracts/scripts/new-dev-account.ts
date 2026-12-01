/**
 * new-dev-account.ts - create a fresh TESTNET-ONLY deployer account.
 *
 * Writes QORE_MNEMONIC and PRIVATE_KEY (same account, m/44'/60'/0'/0/0) into
 * .env, which is git-ignored, and prints only the public addresses.
 * Refuses to run if .env already holds a real PRIVATE_KEY, so an existing
 * account is never overwritten.
 *
 * Usage: pnpm dev-account
 */
import { readFileSync, writeFileSync } from "node:fs";
import { deriveUnifiedAccount, generateMnemonic } from "@qorechain/sdk";

const ENV = ".env";
const PLACEHOLDER = "0x" + "0".repeat(64);

const env = readFileSync(ENV, "utf8");
const current = /^PRIVATE_KEY=(.*)$/m.exec(env)?.[1]?.trim();
if (current && current !== PLACEHOLDER) {
  console.error("PRIVATE_KEY in .env is already set; not overwriting it.");
  process.exit(1);
}

const mnemonic = generateMnemonic(256);
const acc = await deriveUnifiedAccount(mnemonic, 0);

const next = env
  .replace(/^PRIVATE_KEY=.*$/m, `PRIVATE_KEY=${acc.privateKey}`)
  .replace(/^QORE_MNEMONIC=.*$/m, `QORE_MNEMONIC=${mnemonic}`);
writeFileSync(ENV, next);

console.log("New testnet deployer account written to .env (keep it private):");
console.log(`  native: ${acc.cosmos}`);
console.log(`  evm:    ${acc.evm}`);
console.log("Fund the native address at https://dashboard.qorechain.io/faucet, then run: pnpm window register");
