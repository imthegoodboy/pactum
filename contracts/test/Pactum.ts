import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, it } from "node:test";

import { bech32 } from "@scure/base";
import type { UnifiedAccount } from "@qorechain/sdk";
import { network } from "hardhat";
import { bytesToHex, getAddress, keccak256, toBytes, type Address, type Hex } from "viem";

import { CHAIN_ID, decodeHybridTxRaw, newAccount, signHybrid, type SignedHybrid } from "./helpers/hybrid.js";

const PQC_VERIFY = "0x0000000000000000000000000000000000000a01";
const PQC_KEY_STATUS = "0x0000000000000000000000000000000000000a02";

const Status = { None: 0, Open: 1, Executed: 2, Declined: 3, Cancelled: 4, Expired: 5 } as const;
const Response = { Pending: 0, Signed: 1, Declined: 2 } as const;

const DOC = keccak256(toBytes("sha256 of a rental agreement (any 32 bytes work here)"));

describe("Pactum", async () => {
  const { viem, networkHelpers } = await network.create();
  const publicClient = await viem.getPublicClient();

  let alice: UnifiedAccount;
  let bob: UnifiedAccount;
  let carol: UnifiedAccount;
  let mallory: UnifiedAccount; // never registers a PQC key

  // Precompile doubles at the real precompile addresses.
  async function installPrecompiles() {
    const mock = await viem.deployContract("MockQorePQC");
    const code = await publicClient.getCode({ address: mock.address });
    await networkHelpers.setCode(PQC_VERIFY, code!);
    await networkHelpers.setCode(PQC_KEY_STATUS, code!);
    return {
      verify: await viem.getContractAt("MockQorePQC", PQC_VERIFY),
      keys: await viem.getContractAt("MockQorePQC", PQC_KEY_STATUS),
    };
  }

  let pqc: Awaited<ReturnType<typeof installPrecompiles>>;

  async function register(acc: UnifiedAccount) {
    await pqc.keys.write.setKey([acc.evm as Address, bytesToHex(acc.pqc.publicKey)]);
  }

  /** Sign as `acc` and let the precompile double accept that exact triple. */
  async function signed(acc: UnifiedAccount, memo: string): Promise<SignedHybrid> {
    const s = signHybrid(acc, memo);
    await pqc.verify.write.allow([bytesToHex(s.pqcPublicKey), bytesToHex(s.pqcSignature), bytesToHex(s.signBytes)]);
    return s;
  }

  const memo = (action: string, id: Hex) => `pactum:v1:${action}:${id}`;

  function terms(parties: UnifiedAccount[], extra: Partial<{ deadline: bigint; label: string; salt: Hex }> = {}) {
    return {
      docHash: DOC,
      parties: parties.map((p) => getAddress(p.evm)),
      deadline: extra.deadline ?? 0n,
      salt: extra.salt ?? keccak256(toBytes(`salt-${Math.random()}`)),
      label: extra.label ?? "Flat 4B lease",
    };
  }

  async function deploy() {
    return viem.deployContract("Pactum", [CHAIN_ID]);
  }

  async function created(pactum: Awaited<ReturnType<typeof deploy>>, parties: UnifiedAccount[], extra = {}) {
    const t = terms(parties, extra);
    const id = await pactum.read.agreementId([t]);
    const s = await signed(parties[0], memo("create", id));
    await pactum.write.create([t, s.proof]);
    return { t, id, s };
  }

  before(async () => {
    pqc = await installPrecompiles();
    [alice, bob, carol, mallory] = await Promise.all([newAccount(), newAccount(), newAccount(), newAccount()]);
    await register(alice);
    await register(bob);
    await register(carol);
  });

  describe("happy path", () => {
    it("creates an agreement; the creator's create transaction is their signature", async () => {
      const pactum = await deploy();
      const t = terms([alice, bob]);
      const id = await pactum.read.agreementId([t]);
      const s = await signed(alice, memo("create", id));

      await viem.assertions.emitWithArgs(pactum.write.create([t, s.proof]), pactum, "Signed", [
        id,
        getAddress(alice.evm),
        `0x${s.txHash.toLowerCase()}`,
      ]);

      const a = await pactum.read.getAgreement([id]);
      assert.equal(a.status, Status.Open);
      assert.equal(a.creator, getAddress(alice.evm));
      assert.equal(a.docHash, DOC);
      assert.equal(a.label, "Flat 4B lease");
      assert.equal(a.signedCount, 1);
      assert.equal(a.seals[0].response, Response.Signed);
      // The contract rebuilt the native transaction hash from the proof.
      assert.equal(a.seals[0].nativeTx, `0x${s.txHash.toLowerCase()}`);
      assert.equal(a.seals[1].response, Response.Pending);
      assert.equal(await pactum.read.nativeTxUsed([`0x${s.txHash.toLowerCase()}`]), true);
    });

    it("executes once every party has signed", async () => {
      const pactum = await deploy();
      const { id } = await created(pactum, [alice, bob, carol]);

      const b = await signed(bob, memo("sign", id));
      await pactum.write.sign([id, getAddress(bob.evm), b.proof]);
      assert.equal(await pactum.read.statusOf([id]), Status.Open);

      const c = await signed(carol, memo("sign", id));
      await viem.assertions.emitWithArgs(pactum.write.sign([id, getAddress(carol.evm), c.proof]), pactum, "Executed", [id]);

      const a = await pactum.read.getAgreement([id]);
      assert.equal(a.status, Status.Executed);
      assert.equal(a.signedCount, 3);
      assert.ok(a.closedAt > 0n);
      assert.deepEqual(
        a.seals.map((x) => x.response),
        [Response.Signed, Response.Signed, Response.Signed],
      );
    });

    it("a single-party agreement is a self-attestation, executed at creation", async () => {
      const pactum = await deploy();
      const { id } = await created(pactum, [alice]);
      assert.equal(await pactum.read.statusOf([id]), Status.Executed);
    });

    it("indexes agreements by party and by document", async () => {
      const pactum = await deploy();
      const one = await created(pactum, [alice, bob]);
      const two = await created(pactum, [bob, carol]);

      assert.equal(await pactum.read.agreementCountOf([getAddress(bob.evm)]), 2n);
      assert.deepEqual(await pactum.read.agreementsOf([getAddress(bob.evm), 0n, 10n]), [one.id, two.id]);
      assert.deepEqual(await pactum.read.agreementsOf([getAddress(bob.evm), 1n, 10n]), [two.id]);
      assert.deepEqual(await pactum.read.agreementsOf([getAddress(bob.evm), 5n, 10n]), []);
      assert.deepEqual(await pactum.read.agreementsOf([getAddress(alice.evm), 0n, 10n]), [one.id]);
      assert.deepEqual(await pactum.read.agreementsForDocument([DOC]), [one.id, two.id]);
    });
  });

  describe("closing", () => {
    it("a decline closes the agreement and blocks further signatures", async () => {
      const pactum = await deploy();
      const { id } = await created(pactum, [alice, bob, carol]);

      const b = await signed(bob, memo("decline", id));
      await viem.assertions.emitWithArgs(pactum.write.decline([id, getAddress(bob.evm), b.proof]), pactum, "Declined", [
        id,
        getAddress(bob.evm),
        `0x${b.txHash.toLowerCase()}`,
      ]);
      assert.equal(await pactum.read.statusOf([id]), Status.Declined);

      const c = await signed(carol, memo("sign", id));
      await viem.assertions.revertWithCustomErrorWithArgs(
        pactum.write.sign([id, getAddress(carol.evm), c.proof]),
        pactum,
        "AgreementNotOpen",
        [id, Status.Declined],
      );
    });

    it("the creator can cancel an open agreement", async () => {
      const pactum = await deploy();
      const { id } = await created(pactum, [alice, bob]);
      const x = await signed(alice, memo("cancel", id));
      await pactum.write.cancel([id, x.proof]);
      const a = await pactum.read.getAgreement([id]);
      assert.equal(a.status, Status.Cancelled);
      assert.equal(a.cancelTx, `0x${x.txHash.toLowerCase()}`);
    });

    it("nobody but the creator can cancel", async () => {
      const pactum = await deploy();
      const { id } = await created(pactum, [alice, bob]);
      const x = await signed(bob, memo("cancel", id)); // Bob signs a cancel for Alice's agreement
      await viem.assertions.revertWithCustomErrorWithArgs(pactum.write.cancel([id, x.proof]), pactum, "InvalidPqcSignature", [
        getAddress(alice.evm),
      ]);
    });

    it("expires after the deadline", async () => {
      const pactum = await deploy();
      const now = BigInt(await networkHelpers.time.latest());
      const { id } = await created(pactum, [alice, bob], { deadline: now + 3600n });
      await networkHelpers.time.increase(3601);
      assert.equal(await pactum.read.statusOf([id]), Status.Expired);

      const b = await signed(bob, memo("sign", id));
      await viem.assertions.revertWithCustomErrorWithArgs(
        pactum.write.sign([id, getAddress(bob.evm), b.proof]),
        pactum,
        "AgreementNotOpen",
        [id, Status.Expired],
      );
    });
  });

  describe("authentication", () => {
    it("rejects a proof whose memo names another agreement", async () => {
      const pactum = await deploy();
      const one = await created(pactum, [alice, bob]);
      const two = await created(pactum, [alice, bob]);
      const b = await signed(bob, memo("sign", one.id));
      await viem.assertions.revertWithCustomError(pactum.write.sign([two.id, getAddress(bob.evm), b.proof]), pactum, "WrongMemo");
    });

    it("rejects a proof whose memo names another action", async () => {
      const pactum = await deploy();
      const { id } = await created(pactum, [alice, bob]);
      const b = await signed(bob, memo("sign", id));
      await viem.assertions.revertWithCustomError(pactum.write.decline([id, getAddress(bob.evm), b.proof]), pactum, "WrongMemo");
    });

    it("a relayer cannot change the terms: any change changes the id the creator signed", async () => {
      const pactum = await deploy();
      const t = terms([alice, bob]);
      const id = await pactum.read.agreementId([t]);
      const s = await signed(alice, memo("create", id));
      for (const tampered of [
        { ...t, label: "Flat 4B lease (amended)" },
        { ...t, parties: [t.parties[0], getAddress(carol.evm)] },
        { ...t, deadline: 9_999_999_999n },
        { ...t, docHash: keccak256(toBytes("another document")) },
      ]) {
        await viem.assertions.revertWithCustomError(pactum.write.create([tampered, s.proof]), pactum, "WrongMemo");
      }
    });

    it("rejects one party's signature submitted for another party", async () => {
      const pactum = await deploy();
      const { id } = await created(pactum, [alice, bob, carol]);
      const c = await signed(carol, memo("sign", id));
      await viem.assertions.revertWithCustomErrorWithArgs(
        pactum.write.sign([id, getAddress(bob.evm), c.proof]),
        pactum,
        "InvalidPqcSignature",
        [getAddress(bob.evm)],
      );
    });

    it("rejects a signature the ML-DSA-87 verifier does not accept", async () => {
      const pactum = await deploy();
      const { id } = await created(pactum, [alice, bob]);
      const b = signHybrid(bob, memo("sign", id)); // never allowed in the verifier double
      await viem.assertions.revertWithCustomErrorWithArgs(
        pactum.write.sign([id, getAddress(bob.evm), b.proof]),
        pactum,
        "InvalidPqcSignature",
        [getAddress(bob.evm)],
      );
    });

    it("rejects parties without a registered ML-DSA-87 key", async () => {
      const pactum = await deploy();
      const { id } = await created(pactum, [alice, mallory]);
      const m = await signed(mallory, memo("sign", id));
      await viem.assertions.revertWithCustomErrorWithArgs(
        pactum.write.sign([id, getAddress(mallory.evm), m.proof]),
        pactum,
        "PqcKeyNotRegistered",
        [getAddress(mallory.evm)],
      );
    });

    it("rejects outsiders and double responses", async () => {
      const pactum = await deploy();
      const { id } = await created(pactum, [alice, bob]);
      const c = await signed(carol, memo("sign", id));
      await viem.assertions.revertWithCustomErrorWithArgs(
        pactum.write.sign([id, getAddress(carol.evm), c.proof]),
        pactum,
        "NotAParty",
        [id, getAddress(carol.evm)],
      );
      const a = await signed(alice, memo("sign", id));
      await viem.assertions.revertWithCustomErrorWithArgs(
        pactum.write.sign([id, getAddress(alice.evm), a.proof]),
        pactum,
        "AlreadyResponded",
        [id, getAddress(alice.evm)],
      );
    });

    it("refuses to create the same agreement twice", async () => {
      const pactum = await deploy();
      const { t, id } = await created(pactum, [alice, bob]);
      const again = await signed(alice, memo("create", id));
      await viem.assertions.revertWithCustomErrorWithArgs(pactum.write.create([t, again.proof]), pactum, "AgreementExists", [id]);
    });
  });

  describe("terms validation", () => {
    it("rejects bad terms", async () => {
      const pactum = await deploy();
      const dummy = signHybrid(alice, "irrelevant").proof;
      const base = terms([alice, bob]);
      const now = BigInt(await networkHelpers.time.latest());
      const cases: Array<[string, typeof base]> = [
        ["NoParties", { ...base, parties: [] }],
        ["DuplicateParty", { ...base, parties: [base.parties[0], base.parties[0]] }],
        ["ZeroParty", { ...base, parties: [base.parties[0], "0x0000000000000000000000000000000000000000"] }],
        ["LabelTooLong", { ...base, label: "x".repeat(81) }],
        ["EmptyDocument", { ...base, docHash: `0x${"00".repeat(32)}` }],
        ["DeadlineInPast", { ...base, deadline: now }],
        ["TooManyParties", { ...base, parties: Array.from({ length: 17 }, (_, i) => getAddress(`0x${(i + 1).toString(16).padStart(40, "0")}`)) }],
      ];
      for (const [error, t] of cases) {
        await viem.assertions.revertWithCustomError(pactum.write.create([t, dummy]), pactum, error);
      }
    });
  });

  describe("transaction parsing", () => {
    it("rejects a classical-only transaction (no ML-DSA-87 extension)", async () => {
      const pactum = await deploy();
      const t = terms([alice, bob]);
      const id = await pactum.read.agreementId([t]);
      const s = signHybrid(alice, memo("create", id));
      // The same body with its PQC extension field (1023) removed.
      const withoutExt = removeField(Buffer.from(s.proof.body.slice(2), "hex"), 1023);
      await viem.assertions.revertWithCustomError(
        pactum.write.create([t, { ...s.proof, body: bytesToHex(withoutExt) }]),
        pactum,
        "MissingPqcSignature",
      );
    });

    it("rejects truncated bytes", async () => {
      const pactum = await deploy();
      const t = terms([alice, bob]);
      const id = await pactum.read.agreementId([t]);
      const s = signHybrid(alice, memo("create", id));
      const cut = s.proof.body.slice(0, s.proof.body.length - 40) as Hex;
      await viem.assertions.revertWithCustomError(pactum.write.create([t, { ...s.proof, body: cut }]), pactum, "MalformedTx");
    });

    it("reads a real QoreX-signed testnet transaction byte for byte", async () => {
      const fixture = JSON.parse(readFileSync(new URL("./fixtures/qorex-testnet-tx.json", import.meta.url), "utf8"));
      const raw = Uint8Array.from(Buffer.from(fixture.txRawBase64, "base64"));
      const pubkey = Uint8Array.from(Buffer.from(fixture.pqcPublicKeyBase64, "base64"));
      const d = decodeHybridTxRaw(raw);
      assert.equal(d.txHash, fixture.txHash);

      // The fixture's signer, in the 20-byte form the EVM uses.
      const signer = getAddress(bytesToHex(Uint8Array.from(bech32.fromWords(bech32.decode(fixture.signer).words))));
      await pqc.keys.write.setKey([signer, bytesToHex(pubkey)]);
      await pqc.verify.write.allow([bytesToHex(pubkey), bytesToHex(d.pqcSignature!), bytesToHex(d.signBytes)]);

      const pactum = await deploy();
      const [memoOut, nativeTx, valid] = await pactum.read.checkProof([
        signer,
        { body: bytesToHex(d.body), authInfo: bytesToHex(d.authInfo), classicalSig: bytesToHex(d.classicalSig) },
      ]);
      assert.equal(memoOut, "0x"); // a plain transfer has no memo
      assert.equal(nativeTx, `0x${fixture.txHash.toLowerCase()}`);
      assert.equal(valid, true);
    });
  });

  describe("precompiles", () => {
    it("fails closed when the PQC precompiles are absent", async () => {
      const pactum = await deploy();
      const t = terms([alice, bob]);
      const id = await pactum.read.agreementId([t]);
      const s = await signed(alice, memo("create", id));
      await networkHelpers.setCode(PQC_KEY_STATUS, "0x");
      try {
        await viem.assertions.revertWithCustomError(pactum.write.create([t, s.proof]), pactum, "PqcPrecompileUnavailable");
      } finally {
        pqc = await installPrecompiles();
        await register(alice);
        await register(bob);
        await register(carol);
      }
    });
  });
});

// ── protobuf helper for the parsing tests ───────────────────────────────
/** Drop every occurrence of a length-delimited field from a message. */
function removeField(buf: Uint8Array, fieldNumber: number): Uint8Array {
  const parts: Buffer[] = [];
  let pos = 0;
  while (pos < buf.length) {
    const start = pos;
    let key = 0;
    let shift = 0;
    for (;;) {
      const b = buf[pos++];
      key += (b & 0x7f) * 2 ** shift;
      if (!(b & 0x80)) break;
      shift += 7;
    }
    let len = 0;
    shift = 0;
    for (;;) {
      const b = buf[pos++];
      len += (b & 0x7f) * 2 ** shift;
      if (!(b & 0x80)) break;
      shift += 7;
    }
    pos += len;
    if (Math.floor(key / 8) !== fieldNumber) parts.push(Buffer.from(buf.subarray(start, pos)));
  }
  return Uint8Array.from(Buffer.concat(parts));
}
