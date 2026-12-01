/**
 * POST /api/relay  { txHash, terms? }
 *
 * Seals a QoreX-signed Pactum action on chain. The server fetches the
 * transaction from QoreChain itself; the client only names it.
 */
import { clientIp, json, rateLimited, readJsonBody } from "../server/http";
import { getRelayer, RelayError, type RelayInput } from "../server/relayer";

export async function POST(req: Request): Promise<Response> {
  if (rateLimited(clientIp(req))) {
    return json({ error: "RATE_LIMITED", message: "Too many requests. Wait a minute and try again." }, 429);
  }
  try {
    const input = await readJsonBody<RelayInput>(req);
    const result = await getRelayer().relay(input);
    return json(result, result.status === "sealed" ? 201 : 200);
  } catch (err) {
    if (err instanceof RelayError) return json({ error: err.code, message: err.message }, err.httpStatus);
    const status = (err as { httpStatus?: number }).httpStatus ?? 500;
    console.error("relay failed:", err);
    return json({ error: "INTERNAL", message: status === 500 ? "The relayer hit an unexpected error." : String((err as Error).message) }, status);
  }
}
