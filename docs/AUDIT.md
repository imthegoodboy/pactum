# Security audit and post-quantum design

## QCAI audit (two stages)

The Pactum contract is audited with QoreChain's QCAI auditor at
<https://dashboard.qorechain.io/audit>, using the **Ethereum (EVM/Solidity)**
setting for both stages. The audited source is the single file
[`docs/audit/Pactum.flat.sol`](audit/Pactum.flat.sol): `HybridTx.sol` and
`Pactum.sol` flattened, exactly as deployed at
`0x20ddbB1bb8D79bFd87821F4250eE8966DF242A1C` on `qorechain-diana`.

| Stage | Date (UTC) | Report |
| --- | --- | --- |
| 1 | _pending_ | `docs/audit/stage-1.pdf` |
| 2 | _pending_ | `docs/audit/stage-2.pdf` |

The readiness rating is produced only by the CosmWasm setting today, so the EVM
setting shows "Not scored"; that is expected.

### Stage 1 findings and what was done

Every Stage 1 finding is listed here as fixed (with its regression test),
or as a false positive with the reason.

| # | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| _filled in after Stage 1_ | | | |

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
