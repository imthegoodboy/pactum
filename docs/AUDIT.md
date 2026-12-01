# Security audit and post-quantum design

## QCAI audit (two stages)

The Pactum contract is audited with QoreChain's QCAI auditor at
<https://dashboard.qorechain.io/audit>, using the **Ethereum (EVM/Solidity)**
setting for both stages. The audited source is the single file
[`docs/audit/Pactum.flat.sol`](audit/Pactum.flat.sol): `HybridTx.sol` and
`Pactum.sol` flattened, exactly as deployed.

| Stage | Date | Source audited | Result | Report |
| --- | --- | --- | --- | --- |
| 1 | 1 Dec 2026, 18:04 (as printed on the report) | first deployment, `0x20ddbB1b…2A1C` | 72/100, medium; 5 findings | [stage-1.pdf](audit/stage-1.pdf) |
| 2 | 1 Dec 2026, 18:26 (as printed on the report) | after the Stage 1 fixes, `0x6595e598Cc0085508Ba4633fCC6013C9f97C8F8B` | 78/100, medium; same 5 categories, memo item now “acceptable, follows best practices” | [stage-2.pdf](audit/stage-2.pdf) |

The readiness rating is produced only by the CosmWasm setting today, so the EVM
setting shows "Not scored for this setting"; that is expected.

### Stage 1 findings and what was done

The fixes changed the contract, so it was redeployed at
`0x6595e598Cc0085508Ba4633fCC6013C9f97C8F8B`. Each finding has a regression
test in `contracts/test/Pactum.ts`, under “QCAI audit stage 1 regressions”.

| # | Severity | Finding | Resolution | Regression test |
| --- | --- | --- | --- | --- |
| 1 | High | Missing access control on `cancel`: “only the creator can call the cancel function” | **False positive, made explicit.** `cancel` is restricted to the creator, by signature rather than by sender: `_authenticate(a.creator, "cancel", id, proof)` reverts unless the proof carries the creator’s own ML-DSA-87 signature over `pactum:v1:cancel:<id>`. A `msg.sender` check would be weaker: it rests on a classical secp256k1 key, which is what a quantum attacker can forge, and it would block the untrusted relayer that QoreX users depend on. The contract now documents that `msg.sender` is never used for authorisation. | `#1 access control is the creator's ML-DSA-87 signature; msg.sender is irrelevant` (a stranger relaying another party’s withdrawal is refused; the creator’s is accepted whoever relays it), and the earlier `nobody but the creator can cancel` |
| 2 | Medium | Potential overflow in array indexing | **Fixed.** Array indexing was already bounds-checked (Solidity 0.8, and `parties[0]` only after `parties.length ≥ 1` is enforced), but `agreementsOf(party, offset, limit)` computed `offset + limit`, which reverted for very large `limit`. It now compares `limit` with the remaining length, so any `limit` works. | `#2 pagination cannot overflow, whatever limit is passed` |
| 3 | Medium | Unchecked precompile return values | **Fixed (hardened).** Return data was already length-checked and ABI-decoded (which rejects non-boolean words). Now: the registered key must be exactly 2,592 bytes (ML-DSA-87, FIPS 204) or the action reverts with `UnexpectedPqcKey`; the signature must be exactly 4,627 bytes or `UnexpectedPqcSignatureLength`; and `pqcVerify` must answer with exactly one 32-byte word or the call fails closed with `PqcPrecompileUnavailable`. | `#3 rejects a registered key that is not an ML-DSA-87 key (2,592 bytes)`, `#3 rejects a signature that is not an ML-DSA-87 signature (4,627 bytes)`, `#3 a precompile answering with anything but one 32-byte bool fails closed` |
| 4 | Low | Unbounded loop in party validation; suggests a mapping | **False positive, documented.** Every party loop is bounded by `MAX_PARTIES = 16`; the duplicate check is at most 120 comparisons in memory. A mapping would add storage writes, costing more gas, for no gain at this size. The bound is now documented on the constant. | `#2 and #4 the largest agreement (16 parties) is created; every party loop is bounded` (asserts it stays under 3,000,000 gas) |
| 5 | Info | Explain why the memo is compared by hash | **Fixed.** Comment added: Solidity has no `==` for dynamic bytes; comparing keccak256 digests is the standard exact comparison and costs the same for any memo length. | Covered by the memo tests: `rejects a proof whose memo names another agreement` / `… another action` |

### Stage 2 and what remains

Stage 2 rose from 72 to 78. The memo item is now rated “acceptable and follows
best practices”. The other four entries repeat Stage 1’s categories against the
updated lines:

- **Access control (High):** it still recommends requiring
  `msg.sender == party`. We keep the decision explained under finding 1:
  QoreX users cannot send EVM transactions at all, and a sender check would
  authorise by the classical key that Q-Day breaks. Every state change already
  requires the acting party’s ML-DSA-87 signature, enforced by `_authenticate`
  and covered by test #1.
- **Array indexing (Medium):** every index is bounds-checked by Solidity 0.8,
  `parties[0]` is read only after `_checkTerms` enforces at least one party,
  and the pagination overflow is fixed (test #2). No unchecked indexing remains.
- **Precompile return values (Medium):** responses are now checked for exact
  length and exact ML-DSA-87 key and signature sizes, and fail closed (tests #3).
- **Loop (Low):** bounded by `MAX_PARTIES = 16` (test #4).

## Our own review after Stage 2 (v3)

We reviewed the contract ourselves for problems a generic auditor would not
know to look for, and redeployed as v3 at
`0x5B5cFbf73c3a81CC23b0009849Ae9EFB922f647e`:

| Problem found | Why it matters | Change | Test |
| --- | --- | --- | --- |
| The contract did not record which key verified a signature | QoreChain supports ML-DSA key migration. After a party migrates, verifiers would check old signatures against the new key and see a false failure, so a valid agreement would look forged | Each seal stores `keyHash = keccak256(pubkey)`; `Signed`/`Declined`/`Cancelled` events carry the full key; the app and evidence files verify against the recorded key and say plainly when a party has changed keys since | `records the verifying key's hash and logs the key, so a signature survives key rotation` |
| The salt was only in the creation call’s calldata | Evidence export broke if anyone relayed through another contract (calldata would not decode as `create`) | `AgreementCreated` emits the salt | `logs the salt at creation, so the terms can be re-derived from the chain alone` |
| A withdrawal’s block and key were not stored | Its proof could not be located or verified later | `cancelBlock` and `cancelKeyHash` on the agreement | `records the withdrawal's block and key` |
| No global index | Nobody could see activity without scanning logs | `agreementCount`, `signatureCount`, `recentAgreements(limit)` | `counts agreements and signatures and lists the newest first` |

The flattened v3 source for a further QCAI run is
[`docs/audit/Pactum.flat.sol`](audit/Pactum.flat.sol).

## Where the post-quantum checks are, and what they protect

Every state change in `Pactum` goes through one function, `_authenticate`, which
accepts an action only when the party's own QoreX wallet signed it with
ML-DSA-87:

| Step | Code | Protects against |
| --- | --- | --- |
| Parse the native transaction from calldata; rebuild the exact bytes ML-DSA-87 signed (hybrid sign bytes v2) and the native tx hash (sha256 of TxRaw) | `HybridTx.parse` | A relayer submitting bytes other than what the wallet signed: any change breaks the signature check |
| Memo must equal `pactum:v1:<action>:<agreement id>` | `_authenticate` | Reusing a signature for another action or another agreement |
| Agreement id = keccak256 of every term (document hash, parties, deadline, salt, label, chain id, contract) | `agreementId` | A relayer altering terms: the creator signed the id, so altered terms give a different id and the memo no longer matches |
| Party's ML-DSA-87 key read from chain, not from the caller | `pqcKeyStatus` precompile (`0x…0a02`) in `_keyStatus` | Impersonation with an attacker-chosen key |
| ML-DSA-87 verification | `pqcVerify` precompile (`0x…0a01`) in `_pqcVerify` | Forged signatures, including by anyone who recovers the party's classical secp256k1 key (the Q-Day threat) |
| Each native transaction usable once | `nativeTxUsed` | Replay |
| Precompile absent or silent means failure, never success | `_keyStatus`, `_pqcVerify` revert with `PqcPrecompileUnavailable` | Deploying to a chain without the precompiles silently accepting everything |

The classical secp256k1 half of each hybrid signature is checked by QoreChain
itself when the transaction is included; the contract re-checks the
post-quantum half, which is the half that survives Q-Day.

## Tests covering each check

Hardhat tests (`contracts/test/Pactum.ts`) run on real hybrid-signed
transactions produced with `@qorechain/sdk` and verified with the real
ML-DSA-87 implementation before the precompile double accepts them:

| Check | Test |
| --- | --- |
| Sign bytes rebuilt byte for byte, on a real QoreX testnet transaction | `reads a real QoreX-signed testnet transaction byte for byte` |
| Memo binds the agreement | `rejects a proof whose memo names another agreement` |
| Memo binds the action | `rejects a proof whose memo names another action` |
| Terms cannot be altered by a relayer | `a relayer cannot change the terms: any change changes the id the creator signed` |
| Key comes from the chain registry | `rejects one party's signature submitted for another party` |
| Invalid ML-DSA-87 signature | `rejects a signature the ML-DSA-87 verifier does not accept` |
| Unregistered key | `rejects parties without a registered ML-DSA-87 key` |
| Only the creator can withdraw | `nobody but the creator can cancel` |
| No PQC extension | `rejects a classical-only transaction (no ML-DSA-87 extension)` |
| Malformed bytes | `rejects truncated bytes` |
| Fail closed | `fails closed when the PQC precompiles are absent` |

The same checks run against the live testnet contract and precompiles in
`web/scripts/e2e.ts` and through the real browser UI in `web/scripts/ui-e2e.ts`.

## Relayer threat model

The relayer pays EVM gas, because QoreX does not sign EVM transactions yet.
It is not trusted:

- It never holds a party's key and cannot produce or alter an action; the
  contract re-verifies everything it submits.
- It reads each transaction from QoreChain itself; clients only name the hash.
- It simulates every call first, so refused actions cost nothing.
- Its EVM window is scoped with `allowedTargets = [Pactum]`, capped in value
  and transactions, and expires; a leaked relayer key cannot send EVM
  transactions anywhere else.
- If it is down, nothing is lost: the signature is already on QoreChain, the
  browser keeps the hash to retry, and anyone can relay with
  `pnpm admin relay <tx hash>`.
