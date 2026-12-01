/**
 * GET /api/health: whether the relayer is configured and ready. Everything it
 * reports is public chain state anyway (address, balance, window).
 */
import { json } from "../server/http";
import { getRelayer, RelayError } from "../server/relayer";

export async function GET(): Promise<Response> {
  try {
    const info = await getRelayer().info();
    return json({ ok: true, relayer: info }, 200, { "cache-control": "public, max-age=15" });
  } catch (err) {
    if (err instanceof RelayError) return json({ ok: false, error: err.code, message: err.message }, err.httpStatus);
    return json({ ok: false, error: "UNAVAILABLE", message: "Cannot read the relayer's state from QoreChain." }, 503);
  }
}
