/**
 * shots.ts - screenshot pages the way a visitor sees them: scroll through
 * first so scroll-driven pieces have played, then capture.
 *
 *   SHOTS_DIR=… UI_BASE=http://localhost:5173 pnpm shots [/path …]
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";

const BASE = process.env.UI_BASE ?? "http://localhost:5173";
const OUT = process.env.SHOTS_DIR ?? "ui-shots";
const paths = process.argv.slice(2).length ? process.argv.slice(2) : ["/", "/new", "/verify", "/me"];
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  for (const [label, viewport] of [
    ["desktop", { width: 1440, height: 900 }],
    ["phone", { width: 390, height: 844 }],
  ] as const) {
    const page = await (await browser.newContext({ viewport, deviceScaleFactor: label === "phone" ? 2 : 1 })).newPage();
    for (const p of paths) {
      await page.goto(`${BASE}${p}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(2600);
      // Scroll down in steps so reveals and scroll-linked drawings play.
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < height; y += viewport.height / 2) {
        await page.evaluate((top) => window.scrollTo(0, top), y);
        await page.waitForTimeout(160);
      }
      await page.waitForTimeout(900);
      const name = `${label}${p === "/" ? "-home" : p.replace(/[^a-z0-9]+/gi, "-").slice(0, 40)}`;
      await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });
      // The first screen, as it looks on arrival.
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(OUT, `${name}-top.png`) });
      console.log(`captured ${name}`);
    }
  }
} finally {
  await browser.close();
}
