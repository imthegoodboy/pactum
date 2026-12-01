/**
 * admin.ts - operate the Pactum relayer from the terminal.
 *
 *   pnpm admin init                     create RELAYER_MNEMONIC in .env (once)
 *   pnpm admin status                   relayer address, balance, window
 *   pnpm admin register                 register the relayer's ML-DSA-87 key
 *   pnpm admin fund <qor1…> <QOR>       send QOR from the deployer (contracts/.env)
 *   pnpm admin relay <tx hash> [terms.json]
 *                                       seal a Pactum action (anyone can do this)
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { deriveUnifiedAccount, generateMnemonic } from "@qorechain/sdk";
import { broadcastNative, ensurePqcKey, sendMsg } from "../server/native";
import { createRelayer, RelayError } from "../server/relayer";

const ENV = ".env";

function readEnv(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  return Object.fromEntries(
    readFileSync(path, "utf8")
      .split(/\r?\n/)
      .filter((l) => /^[A-Z0-9_]+=/.test(l))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
  );
}

function relayerMnemonic(): string {
  const m = process.env.RELAYER_MNEMONIC ?? readEnv(ENV).RELAYER_MNEMONIC;
  if (!m) throw new Error("RELAYER_MNEMONIC is not set: run `pnpm admin init` first");
  return m;
}

export function funderMnemonic(): string {
  const m = process.env.FUNDER_MNEMONIC ?? readEnv("../contracts/.env").QORE_MNEMONIC;
  if (!m) throw new Error("No funder: set FUNDER_MNEMONIC or QORE_MNEMONIC in contracts/.env");
  return m;
}

const QOR = 1_000_000n;

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  switch (cmd) {
    case "init": {
      if (readEnv(ENV).RELAYER_MNEMONIC) {
        console.log("RELAYER_MNEMONIC already set; not overwriting.");
      } else {
        const mnemonic = generateMnemonic(256);
        const prev = existsSync(ENV) ? readFileSync(ENV, "utf8").replace(/\s*$/, "\n") : "";
        writeFileSync(ENV, `${prev}# Relayer account (testnet only). Never commit.\nRELAYER_MNEMONIC=${mnemonic}\n`);
        console.log("RELAYER_MNEMONIC written to .env");
      }
      const acc = await deriveUnifiedAccount(relayerMnemonic(), 0);
      console.log(`relayer: ${acc.cosmos} (${acc.evm})`);
      return;
    }
    case "status": {
      console.log(JSON.stringify(await createRelayer(relayerMnemonic()).info(), null, 2));
      return;
    }
    case "register": {
      const acc = await deriveUnifiedAccount(relayerMnemonic(), 0);
      console.log(`${acc.cosmos}: ${await ensurePqcKey(acc)}`);
      return;
    }
    case "fund": {
      const [to, amount] = args;
      if (!to?.startsWith("qor1") || !amount) throw new Error("usage: pnpm admin fund <qor1…> <QOR>");
      const funder = await deriveUnifiedAccount(funderMnemonic(), 0);
      const res = await broadcastNative(funder, [sendMsg(funder.cosmos, to, BigInt(Math.round(Number(amount) * 1e6)))]);
      if (res.code !== 0) throw new Error(`transfer failed: ${res.rawLog}`);
      console.log(`sent ${amount} QOR to ${to}: ${res.txHash}`);
      return;
    }
    case "relay": {
      const [txHash, termsFile] = args;
      const terms = termsFile ? JSON.parse(readFileSync(termsFile, "utf8")) : undefined;
      const out = await createRelayer(relayerMnemonic()).relay({ txHash, terms });
      console.log(JSON.stringify(out, null, 2));
      return;
    }
    default:
      console.log(readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]);
  }
}

main().catch((err) => {
  console.error(err instanceof RelayError ? `${err.code}: ${err.message}` : err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

export { QOR };
