/**
 * show.ts - print an agreement exactly as the Pactum contract stores it.
 *
 *   pnpm show <agreement id>
 */
import { evmToQor } from "../src/lib/address";
import { Response, STATUS_TEXT } from "../src/lib/agreement";
import { findSealingTx, getAgreement } from "../src/lib/chain";
import { explorerTx } from "../src/lib/config";

const id = process.argv[2] as `0x${string}`;
if (!/^0x[0-9a-fA-F]{64}$/.test(id ?? "")) {
  console.error("usage: pnpm show <agreement id>");
  process.exit(1);
}
const a = await getAgreement(id);
if (!a) {
  console.error("no such agreement on chain");
  process.exit(1);
}
console.log(`agreement  ${a.id}`);
console.log(`label      ${a.label || "(none)"}`);
console.log(`status     ${STATUS_TEXT[a.status]}`);
console.log(`document   ${a.docHash}`);
console.log(`created    ${new Date(Number(a.createdAt) * 1000).toISOString()}`);
for (let i = 0; i < a.parties.length; i++) {
  const s = a.seals[i];
  const who = evmToQor(a.parties[i]);
  if (s.response === Response.Pending) {
    console.log(`party ${i}    ${who}  pending`);
    continue;
  }
  const evmTx = await findSealingTx(a.id, a.parties[i], s.sealedBlock);
  console.log(`party ${i}    ${who}  ${Response[s.response].toLowerCase()}`);
  console.log(`  native   ${explorerTx(s.nativeTx.slice(2).toUpperCase())}`);
  if (evmTx) console.log(`  sealed   ${explorerTx(evmTx)}`);
}
