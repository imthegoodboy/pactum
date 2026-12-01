// Flattened for the QCAI audit: contracts/contracts/HybridTx.sol + contracts/contracts/Pactum.sol
// Deployed on qorechain-diana at 0x5B5cFbf73c3a81CC23b0009849Ae9EFB922f647e (v3)
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title HybridTx
/// @notice Reads a QoreChain native (Cosmos-lane) transaction that carries the
///         hybrid secp256k1 + ML-DSA-87 signature extension, entirely from
///         calldata, and rebuilds the values a contract needs to check it:
///
///         - the memo (TxBody field 2),
///         - the ML-DSA-87 signature (TxBody field 1023, `PQCHybridSignature`),
///         - the exact bytes the ML-DSA-87 key signed ("hybrid sign bytes v2"):
///             "qorechain-pqc-hybrid-v2" || be64(len chainId) || chainId
///             || be32(len body') || body' || be32(len authInfo) || authInfo
///           where body' is the TxBody with the PQC extension field removed,
///         - the native transaction hash: sha256 of the TxRaw encoding
///             0x0a len body || 0x12 len authInfo || 0x1a len signature.
///
///         The ML-DSA-87 signature itself is checked by the caller through the
///         QoreChain `pqcVerify` precompile.
library HybridTx {
    error MalformedTx();
    error MissingPqcSignature();
    error DuplicatePqcSignature();
    error UnsupportedPqcAlgorithm(uint256 algorithmId);
    error UnexpectedPqcSignatureLength(uint256 length);

    /// FIPS 204: every ML-DSA-87 signature is exactly this long.
    uint256 internal constant ML_DSA_87_SIGNATURE_BYTES = 4627;

    /// keccak256 of the extension's protobuf type URL.
    bytes32 private constant PQC_EXT_TYPE_HASH = keccak256("/qorechain.pqc.v1.PQCHybridSignature");

    /// Domain prefix of the v2 hybrid sign bytes (x/pqc/types.HybridSignBytes).
    bytes private constant SIGN_BYTES_DOMAIN = "qorechain-pqc-hybrid-v2";

    /// `algorithm_id` of ML-DSA-87 (Dilithium-5) in the PQC module.
    uint256 internal constant ALG_ML_DSA_87 = 1;

    uint256 private constant FIELD_MEMO = 2;
    uint256 private constant FIELD_EXTENSION_OPTIONS = 1023;

    struct Parsed {
        /// The bytes the ML-DSA-87 key signed.
        bytes signBytes;
        /// sha256 of the TxRaw: the transaction hash explorers show.
        bytes32 txHash;
        /// Offsets of the memo inside `body` (empty when the tx has no memo).
        uint256 memoStart;
        uint256 memoEnd;
        /// Offsets of the ML-DSA-87 signature inside `body`.
        uint256 sigStart;
        uint256 sigEnd;
    }

    /// @param body         TxRaw.body_bytes, with the PQC extension still inside.
    /// @param authInfo     TxRaw.auth_info_bytes.
    /// @param classicalSig TxRaw.signatures[0] (the 64-byte secp256k1 r||s).
    /// @param chainId      The native chain id, e.g. "qorechain-diana".
    function parse(
        bytes calldata body,
        bytes calldata authInfo,
        bytes calldata classicalSig,
        bytes memory chainId
    ) internal pure returns (Parsed memory p) {
        uint256 len = body.length;
        uint256 pos;
        uint256 extStart;
        uint256 extEnd;
        bool found;

        while (pos < len) {
            uint256 fieldStart = pos;
            uint256 key;
            (key, pos) = _varint(body, pos);
            uint256 num = key >> 3;
            uint256 wire = key & 7;

            if (wire == 2) {
                uint256 l;
                (l, pos) = _varint(body, pos);
                if (l > len - pos) revert MalformedTx();
                uint256 end = pos + l;

                if (num == FIELD_MEMO) {
                    p.memoStart = pos;
                    p.memoEnd = end;
                } else if (num == FIELD_EXTENSION_OPTIONS) {
                    (bool isPqc, uint256 sigStart, uint256 sigEnd) = _readExtension(body, pos, end);
                    if (isPqc) {
                        if (found) revert DuplicatePqcSignature();
                        found = true;
                        extStart = fieldStart;
                        extEnd = end;
                        p.sigStart = sigStart;
                        p.sigEnd = sigEnd;
                    }
                }
                pos = end;
            } else if (wire == 0) {
                (, pos) = _varint(body, pos);
            } else if (wire == 1) {
                pos += 8;
            } else if (wire == 5) {
                pos += 4;
            } else {
                revert MalformedTx();
            }
        }
        if (pos != len) revert MalformedTx();
        if (!found) revert MissingPqcSignature();

        bytes memory bodyWithoutExt = bytes.concat(body[:extStart], body[extEnd:]);
        p.signBytes = abi.encodePacked(
            SIGN_BYTES_DOMAIN,
            uint64(chainId.length),
            chainId,
            uint32(bodyWithoutExt.length),
            bodyWithoutExt,
            uint32(authInfo.length),
            authInfo
        );
        p.txHash = sha256(
            abi.encodePacked(
                bytes1(0x0a),
                _encodeVarint(len),
                body,
                bytes1(0x12),
                _encodeVarint(authInfo.length),
                authInfo,
                bytes1(0x1a),
                _encodeVarint(classicalSig.length),
                classicalSig
            )
        );
    }

    /// Reads one `extension_options` entry (a protobuf `Any`). Returns whether
    /// it is the PQC hybrid signature and, if so, where its signature bytes are.
    function _readExtension(bytes calldata body, uint256 start, uint256 end)
        private
        pure
        returns (bool isPqc, uint256 sigStart, uint256 sigEnd)
    {
        bool typeMatches;
        uint256 valueStart;
        uint256 valueEnd;
        uint256 pos = start;

        while (pos < end) {
            uint256 key;
            (key, pos) = _varint(body, pos);
            if (key & 7 != 2) revert MalformedTx();
            uint256 l;
            (l, pos) = _varint(body, pos);
            if (l > end - pos) revert MalformedTx();
            uint256 num = key >> 3;
            if (num == 1) {
                typeMatches = keccak256(body[pos:pos + l]) == PQC_EXT_TYPE_HASH;
            } else if (num == 2) {
                valueStart = pos;
                valueEnd = pos + l;
            }
            pos += l;
        }
        if (pos != end) revert MalformedTx();
        if (!typeMatches) return (false, 0, 0);

        // PQCHybridSignature { uint32 algorithm_id = 1; bytes pqc_signature = 2; bytes pqc_public_key = 3; }
        uint256 algorithmId;
        pos = valueStart;
        while (pos < valueEnd) {
            uint256 key;
            (key, pos) = _varint(body, pos);
            uint256 num = key >> 3;
            uint256 wire = key & 7;
            if (wire == 0) {
                uint256 v;
                (v, pos) = _varint(body, pos);
                if (num == 1) algorithmId = v;
            } else if (wire == 2) {
                uint256 l;
                (l, pos) = _varint(body, pos);
                if (l > valueEnd - pos) revert MalformedTx();
                if (num == 2) {
                    sigStart = pos;
                    sigEnd = pos + l;
                }
                pos += l;
            } else {
                revert MalformedTx();
            }
        }
        if (pos != valueEnd) revert MalformedTx();
        if (algorithmId != ALG_ML_DSA_87) revert UnsupportedPqcAlgorithm(algorithmId);
        if (sigEnd == sigStart) revert MissingPqcSignature();
        if (sigEnd - sigStart != ML_DSA_87_SIGNATURE_BYTES) revert UnexpectedPqcSignatureLength(sigEnd - sigStart);
        return (true, sigStart, sigEnd);
    }

    /// Protobuf base-128 varint, at most 10 bytes.
    function _varint(bytes calldata data, uint256 pos) private pure returns (uint256 value, uint256 next) {
        uint256 shift;
        for (uint256 i; i < 10; ++i) {
            if (pos >= data.length) revert MalformedTx();
            uint8 b = uint8(data[pos++]);
            value |= uint256(b & 0x7f) << shift;
            if (b & 0x80 == 0) return (value, pos);
            shift += 7;
        }
        revert MalformedTx();
    }

    function _encodeVarint(uint256 value) private pure returns (bytes memory out) {
        bytes memory buf = new bytes(10);
        uint256 n;
        while (value >= 0x80) {
            buf[n++] = bytes1(uint8(value & 0x7f) | 0x80);
            value >>= 7;
        }
        buf[n++] = bytes1(uint8(value));
        out = new bytes(n);
        for (uint256 i; i < n; ++i) out[i] = buf[i];
    }
}

/// QoreChain PQC precompiles (active on the qorechain-diana testnet).
interface IQorePQC {
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external
        view
        returns (bool valid);

    function pqcKeyStatus(address account)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey);
}

/// @title Pactum: agreements that stay provable after Q-Day
/// @notice Every action (create, sign, decline, cancel) is authorised by a
///         QoreChain native transaction that the party signed in their own
///         wallet with the hybrid secp256k1 + ML-DSA-87 scheme. Its memo states
///         the action and the agreement id:
///
///             pactum:v1:<action>:0x<agreement id, 64 lowercase hex>
///
///         Anyone may relay that transaction here. The contract rebuilds the
///         bytes the party's ML-DSA-87 key signed, fetches the party's
///         registered key from the `pqcKeyStatus` precompile and checks the
///         signature with the `pqcVerify` precompile. The relayer is untrusted:
///         it can only deliver what the party signed.
///
///         Access control: `msg.sender` is never used to authorise anything.
///         Every state change requires the acting party's ML-DSA-87 signature
///         (see `_authenticate`). A sender check would rest on a classical
///         secp256k1 key, the very thing a quantum attacker can forge.
///
///         The document never touches the chain. Only its SHA-256 fingerprint
///         is recorded, inside the terms every party signs.
contract Pactum {
    // ───────────────────────────── Types ─────────────────────────────

    /// What the creator proposes. The agreement id commits to all of it.
    struct Terms {
        /// SHA-256 of the document.
        bytes32 docHash;
        /// Every party that must sign. parties[0] is the creator.
        address[] parties;
        /// Unix seconds after which no one can sign; 0 means no deadline.
        uint64 deadline;
        /// Random 32 bytes chosen by the creator.
        bytes32 salt;
        /// Optional public label, at most MAX_LABEL_BYTES bytes.
        string label;
    }

    /// The native transaction that carries a party's hybrid signature, split
    /// into its TxRaw fields.
    struct HybridProof {
        bytes body;
        bytes authInfo;
        bytes classicalSig;
    }

    enum Status {
        None,
        Open,
        Executed,
        Declined,
        Cancelled,
        Expired
    }

    enum Response {
        Pending,
        Signed,
        Declined
    }

    struct Seal {
        Response response;
        /// Block time when this contract verified the signature.
        uint64 sealedAt;
        /// EVM block of the sealing transaction (to find it in the logs).
        uint64 sealedBlock;
        /// Hash of the native transaction that carried the hybrid signature.
        bytes32 nativeTx;
        /// keccak256 of the ML-DSA-87 public key that verified it. The key
        /// itself is in the Signed/Declined event of `sealedBlock`, so the
        /// signature stays verifiable after the party rotates or migrates keys.
        bytes32 keyHash;
    }

    struct Agreement {
        bytes32 docHash;
        address creator;
        uint64 deadline;
        uint64 createdAt;
        uint64 closedAt;
        Status status;
        uint16 signedCount;
        bytes32 cancelTx;
        /// Block and key of the withdrawal, when there is one.
        uint64 cancelBlock;
        bytes32 cancelKeyHash;
        string label;
        address[] parties;
    }

    struct AgreementView {
        bytes32 id;
        bytes32 docHash;
        address creator;
        uint64 deadline;
        uint64 createdAt;
        uint64 closedAt;
        Status status;
        uint16 signedCount;
        bytes32 cancelTx;
        uint64 cancelBlock;
        bytes32 cancelKeyHash;
        string label;
        address[] parties;
        Seal[] seals;
    }

    // ─────────────────────────── Constants ───────────────────────────

    address public constant PQC_VERIFY = 0x0000000000000000000000000000000000000a01;
    address public constant PQC_KEY_STATUS = 0x0000000000000000000000000000000000000a02;
    uint8 public constant ALG_ML_DSA_87 = 1;
    /// FIPS 204: every ML-DSA-87 public key is exactly this long.
    uint256 public constant ML_DSA_87_PUBLIC_KEY_BYTES = 2592;
    /// Bounds every loop over parties (at most 16 * 15 / 2 = 120 comparisons
    /// when checking for duplicates), so no loop in this contract is unbounded.
    uint256 public constant MAX_PARTIES = 16;
    uint256 public constant MAX_LABEL_BYTES = 80;
    bytes32 public constant ID_DOMAIN = keccak256("Pactum.Agreement.v1");

    // ──────────────────────────── Storage ────────────────────────────

    /// Native chain id the hybrid signatures are bound to.
    string public nativeChainId;

    mapping(bytes32 => Agreement) private _agreements;
    mapping(bytes32 => mapping(address => Seal)) private _seals;
    mapping(address => bytes32[]) private _byParty;
    mapping(bytes32 => bytes32[]) private _byDocument;

    /// Each native transaction can authorise exactly one action.
    mapping(bytes32 => bool) public nativeTxUsed;

    /// Every agreement in creation order, and running totals.
    bytes32[] private _all;
    uint256 public signatureCount;

    // ──────────────────────────── Events ─────────────────────────────

    event AgreementCreated(
        bytes32 indexed id,
        address indexed creator,
        bytes32 indexed docHash,
        address[] parties,
        uint64 deadline,
        bytes32 salt,
        string label
    );
    /// `pqcPublicKey` is the ML-DSA-87 key that verified the signature, kept
    /// in the log so anyone can re-verify it after the party changes keys.
    event Signed(bytes32 indexed id, address indexed party, bytes32 nativeTx, bytes pqcPublicKey);
    event Declined(bytes32 indexed id, address indexed party, bytes32 nativeTx, bytes pqcPublicKey);
    event Executed(bytes32 indexed id);
    event Cancelled(bytes32 indexed id, bytes32 nativeTx, bytes pqcPublicKey);

    // ──────────────────────────── Errors ─────────────────────────────

    error NoParties();
    error TooManyParties(uint256 count);
    error ZeroParty(uint256 index);
    error DuplicateParty(address party);
    error LabelTooLong(uint256 length);
    error EmptyDocument();
    error DeadlineInPast(uint64 deadline);
    error AgreementExists(bytes32 id);
    error UnknownAgreement(bytes32 id);
    error AgreementNotOpen(bytes32 id, Status status);
    error NotAParty(bytes32 id, address party);
    error AlreadyResponded(bytes32 id, address party);
    error WrongMemo(bytes memo, bytes expected);
    error NativeTxAlreadyUsed(bytes32 nativeTx);
    error PqcKeyNotRegistered(address account);
    error UnsupportedKeyAlgorithm(address account, uint8 algorithmId);
    error InvalidPqcSignature(address account);
    error UnexpectedPqcKey(address account, uint256 length);
    error PqcPrecompileUnavailable();

    constructor(string memory nativeChainId_) {
        nativeChainId = nativeChainId_;
    }

    // ─────────────────────────── Actions ─────────────────────────────

    /// Create an agreement. The creator's hybrid-signed native transaction
    /// (memo `pactum:v1:create:<id>`) counts as the creator's signature.
    function create(Terms calldata terms, HybridProof calldata proof) external returns (bytes32 id) {
        _checkTerms(terms);
        id = agreementId(terms);
        Agreement storage a = _agreements[id];
        if (a.status != Status.None) revert AgreementExists(id);

        address creator = terms.parties[0]; // parties.length >= 1 checked in _checkTerms
        (bytes32 nativeTx, bytes memory pubkey) = _authenticate(creator, "create", id, proof);

        a.docHash = terms.docHash;
        a.creator = creator;
        a.deadline = terms.deadline;
        a.createdAt = uint64(block.timestamp);
        a.status = Status.Open;
        a.label = terms.label;
        a.parties = terms.parties;

        for (uint256 i; i < terms.parties.length; ++i) {
            _byParty[terms.parties[i]].push(id);
        }
        _byDocument[terms.docHash].push(id);
        _all.push(id);

        emit AgreementCreated(id, creator, terms.docHash, terms.parties, terms.deadline, terms.salt, terms.label);
        _recordSignature(id, a, creator, nativeTx, pubkey);
    }

    /// Record a party's signature (memo `pactum:v1:sign:<id>`).
    function sign(bytes32 id, address party, HybridProof calldata proof) external {
        Agreement storage a = _requireOpen(id);
        _requirePending(id, a, party);
        (bytes32 nativeTx, bytes memory pubkey) = _authenticate(party, "sign", id, proof);
        _recordSignature(id, a, party, nativeTx, pubkey);
    }

    /// Record that a party declined (memo `pactum:v1:decline:<id>`). This
    /// closes the agreement.
    function decline(bytes32 id, address party, HybridProof calldata proof) external {
        Agreement storage a = _requireOpen(id);
        _requirePending(id, a, party);
        (bytes32 nativeTx, bytes memory pubkey) = _authenticate(party, "decline", id, proof);

        Seal storage s = _seals[id][party];
        s.response = Response.Declined;
        s.sealedAt = uint64(block.timestamp);
        s.sealedBlock = uint64(block.number);
        s.nativeTx = nativeTx;
        s.keyHash = keccak256(pubkey);

        a.status = Status.Declined;
        a.closedAt = uint64(block.timestamp);
        emit Declined(id, party, nativeTx, pubkey);
    }

    /// Withdraw an agreement that is still open (memo `pactum:v1:cancel:<id>`).
    ///
    /// Only the creator can withdraw: `_authenticate(a.creator, …)` reverts
    /// unless the proof carries the creator's own ML-DSA-87 signature over
    /// this exact memo. Who submits the transaction does not matter.
    function cancel(bytes32 id, HybridProof calldata proof) external {
        Agreement storage a = _requireOpen(id);
        (bytes32 nativeTx, bytes memory pubkey) = _authenticate(a.creator, "cancel", id, proof);
        a.status = Status.Cancelled;
        a.closedAt = uint64(block.timestamp);
        a.cancelTx = nativeTx;
        a.cancelBlock = uint64(block.number);
        a.cancelKeyHash = keccak256(pubkey);
        emit Cancelled(id, nativeTx, pubkey);
    }

    // ──────────────────────────── Views ──────────────────────────────

    /// The id an agreement with these terms gets on this contract.
    function agreementId(Terms calldata terms) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                ID_DOMAIN,
                block.chainid,
                address(this),
                terms.docHash,
                keccak256(abi.encode(terms.parties)),
                terms.deadline,
                terms.salt,
                keccak256(bytes(terms.label))
            )
        );
    }

    /// The memo a party's native transaction must carry for `action` on `id`.
    function expectedMemo(string memory action, bytes32 id) public pure returns (bytes memory) {
        return abi.encodePacked("pactum:v1:", action, ":", _toHex(id));
    }

    function statusOf(bytes32 id) public view returns (Status) {
        Agreement storage a = _agreements[id];
        if (a.status == Status.Open && a.deadline != 0 && block.timestamp > a.deadline) {
            return Status.Expired;
        }
        return a.status;
    }

    function getAgreement(bytes32 id) external view returns (AgreementView memory v) {
        Agreement storage a = _agreements[id];
        if (a.status == Status.None) revert UnknownAgreement(id);
        v.id = id;
        v.docHash = a.docHash;
        v.creator = a.creator;
        v.deadline = a.deadline;
        v.createdAt = a.createdAt;
        v.closedAt = a.closedAt;
        v.status = statusOf(id);
        v.signedCount = a.signedCount;
        v.cancelTx = a.cancelTx;
        v.cancelBlock = a.cancelBlock;
        v.cancelKeyHash = a.cancelKeyHash;
        v.label = a.label;
        v.parties = a.parties;
        v.seals = new Seal[](a.parties.length);
        for (uint256 i; i < a.parties.length; ++i) {
            v.seals[i] = _seals[id][a.parties[i]];
        }
    }

    function agreementCount() external view returns (uint256) {
        return _all.length;
    }

    /// The most recent agreements, newest first, at most `limit` of them.
    function recentAgreements(uint256 limit) external view returns (bytes32[] memory ids) {
        uint256 n = limit < _all.length ? limit : _all.length;
        ids = new bytes32[](n);
        for (uint256 i; i < n; ++i) ids[i] = _all[_all.length - 1 - i];
    }

    function agreementCountOf(address party) external view returns (uint256) {
        return _byParty[party].length;
    }

    /// Agreements a party belongs to, oldest first, `limit` at a time.
    function agreementsOf(address party, uint256 offset, uint256 limit)
        external
        view
        returns (bytes32[] memory ids)
    {
        bytes32[] storage all = _byParty[party];
        if (offset >= all.length) return new bytes32[](0);
        // Compare against the remaining length, never compute offset + limit:
        // a caller may pass any limit, including type(uint256).max.
        uint256 end = limit >= all.length - offset ? all.length : offset + limit;
        ids = new bytes32[](end - offset);
        for (uint256 i = offset; i < end; ++i) ids[i - offset] = all[i];
    }

    /// Every agreement recorded for a document fingerprint.
    function agreementsForDocument(bytes32 docHash) external view returns (bytes32[] memory) {
        return _byDocument[docHash];
    }

    /// Check a hybrid proof without recording anything: what the memo says,
    /// which native transaction it is, and whether `account`'s registered
    /// ML-DSA-87 key signed it. Lets anyone re-run the contract's check live.
    function checkProof(address account, HybridProof calldata proof)
        external
        view
        returns (bytes memory memo, bytes32 nativeTx, bool valid)
    {
        HybridTx.Parsed memory p =
            HybridTx.parse(proof.body, proof.authInfo, proof.classicalSig, bytes(nativeChainId));
        memo = proof.body[p.memoStart:p.memoEnd];
        nativeTx = p.txHash;
        (bool registered, uint8 algorithmId, bytes memory pubkey) = _keyStatus(account);
        if (registered && algorithmId == ALG_ML_DSA_87 && pubkey.length == ML_DSA_87_PUBLIC_KEY_BYTES) {
            valid = _pqcVerify(pubkey, proof.body[p.sigStart:p.sigEnd], p.signBytes);
        }
    }

    // ─────────────────────────── Internals ───────────────────────────

    function _checkTerms(Terms calldata terms) private view {
        uint256 n = terms.parties.length;
        if (n == 0) revert NoParties();
        if (n > MAX_PARTIES) revert TooManyParties(n);
        if (terms.docHash == bytes32(0)) revert EmptyDocument();
        if (bytes(terms.label).length > MAX_LABEL_BYTES) revert LabelTooLong(bytes(terms.label).length);
        if (terms.deadline != 0 && terms.deadline <= block.timestamp) revert DeadlineInPast(terms.deadline);
        for (uint256 i; i < n; ++i) {
            address p = terms.parties[i];
            if (p == address(0)) revert ZeroParty(i);
            for (uint256 j; j < i; ++j) {
                if (terms.parties[j] == p) revert DuplicateParty(p);
            }
        }
    }

    function _requireOpen(bytes32 id) private view returns (Agreement storage a) {
        a = _agreements[id];
        if (a.status == Status.None) revert UnknownAgreement(id);
        Status s = statusOf(id);
        if (s != Status.Open) revert AgreementNotOpen(id, s);
    }

    function _requirePending(bytes32 id, Agreement storage a, address party) private view {
        bool member;
        for (uint256 i; i < a.parties.length; ++i) {
            if (a.parties[i] == party) {
                member = true;
                break;
            }
        }
        if (!member) revert NotAParty(id, party);
        if (_seals[id][party].response != Response.Pending) revert AlreadyResponded(id, party);
    }

    function _recordSignature(bytes32 id, Agreement storage a, address party, bytes32 nativeTx, bytes memory pubkey)
        private
    {
        Seal storage s = _seals[id][party];
        s.response = Response.Signed;
        s.sealedAt = uint64(block.timestamp);
        s.sealedBlock = uint64(block.number);
        s.nativeTx = nativeTx;
        s.keyHash = keccak256(pubkey);
        a.signedCount += 1;
        signatureCount += 1;
        emit Signed(id, party, nativeTx, pubkey);

        if (a.signedCount == a.parties.length) {
            a.status = Status.Executed;
            a.closedAt = uint64(block.timestamp);
            emit Executed(id);
        }
    }

    /// Verify that `account` signed `proof` with its registered ML-DSA-87 key
    /// and that the memo authorises exactly `action` on `id`. Burns the native
    /// transaction so it cannot authorise anything else. Returns the native
    /// transaction hash and the key that verified it.
    function _authenticate(address account, string memory action, bytes32 id, HybridProof calldata proof)
        private
        returns (bytes32 nativeTx, bytes memory pubkey)
    {
        HybridTx.Parsed memory p =
            HybridTx.parse(proof.body, proof.authInfo, proof.classicalSig, bytes(nativeChainId));

        bytes calldata memo = proof.body[p.memoStart:p.memoEnd];
        bytes memory expected = expectedMemo(action, id);
        // Solidity has no == for dynamic bytes; comparing keccak256 digests is
        // the standard exact comparison (equal digests mean equal bytes, with
        // collision resistance), and it costs the same for any memo length.
        if (keccak256(memo) != keccak256(expected)) revert WrongMemo(memo, expected);

        nativeTx = p.txHash;
        if (nativeTxUsed[nativeTx]) revert NativeTxAlreadyUsed(nativeTx);

        bool registered;
        uint8 algorithmId;
        (registered, algorithmId, pubkey) = _keyStatus(account);
        if (!registered) revert PqcKeyNotRegistered(account);
        if (algorithmId != ALG_ML_DSA_87) revert UnsupportedKeyAlgorithm(account, algorithmId);
        if (pubkey.length != ML_DSA_87_PUBLIC_KEY_BYTES) revert UnexpectedPqcKey(account, pubkey.length);
        if (!_pqcVerify(pubkey, proof.body[p.sigStart:p.sigEnd], p.signBytes)) {
            revert InvalidPqcSignature(account);
        }

        nativeTxUsed[nativeTx] = true;
    }

    function _keyStatus(address account) private view returns (bool registered, uint8 algorithmId, bytes memory pubkey) {
        (bool ok, bytes memory ret) =
            PQC_KEY_STATUS.staticcall(abi.encodeCall(IQorePQC.pqcKeyStatus, (account)));
        // No code at the address answers ok with empty data: the precompile is off.
        if (!ok || ret.length < 96) revert PqcPrecompileUnavailable();
        (registered, algorithmId, pubkey) = abi.decode(ret, (bool, uint8, bytes));
    }

    function _pqcVerify(bytes memory pubkey, bytes calldata signature, bytes memory message)
        private
        view
        returns (bool)
    {
        (bool ok, bytes memory ret) =
            PQC_VERIFY.staticcall(abi.encodeCall(IQorePQC.pqcVerify, (pubkey, signature, message)));
        if (!ok) return false; // the precompile rejects malformed input by reverting
        // Exactly one ABI-encoded bool. abi.decode also reverts on any word
        // other than 0 or 1, so a misbehaving precompile can never read as valid.
        if (ret.length != 32) revert PqcPrecompileUnavailable();
        return abi.decode(ret, (bool));
    }

    function _toHex(bytes32 v) private pure returns (bytes memory out) {
        bytes16 digits = "0123456789abcdef";
        out = new bytes(66);
        out[0] = "0";
        out[1] = "x";
        for (uint256 i; i < 32; ++i) {
            uint8 b = uint8(v[i]);
            out[2 + 2 * i] = digits[b >> 4];
            out[3 + 2 * i] = digits[b & 0x0f];
        }
    }
}
