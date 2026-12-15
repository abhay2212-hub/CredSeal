// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// @title CredSeal CredentialRegistry
/// @notice On-chain trust layer for academic credentials.
///         - Accreditation bodies (ACCREDITOR_ROLE) accredit / suspend issuers, with timestamps.
///         - Issuers anchor ONE Merkle root per graduating class (no personal data on-chain).
///         - Issuers can revoke single credentials or whole batches, with a public reason.
///         - Anyone can verify for free with a view call.
///         Anchoring is permissionless on purpose: a diploma mill CAN anchor, but verification
///         reports ISSUER_NOT_ACCREDITED. Trust comes from the accreditation chain, not from the signature.
contract CredentialRegistry is AccessControl {
    bytes32 public constant ACCREDITOR_ROLE = keccak256("ACCREDITOR_ROLE");

    enum Status {
        VALID,
        UNKNOWN_BATCH,
        INVALID_PROOF,
        ISSUER_NOT_ACCREDITED,
        BATCH_REVOKED,
        CREDENTIAL_REVOKED
    }

    struct Issuer {
        string name;
        string metadataURI; // IPFS CID of public issuer profile (logo, website, accreditation docs)
        address accreditedBy;
        uint64 accreditedFrom; // 0 = never accredited
        uint64 accreditedUntil; // 0 = still accredited; otherwise suspension timestamp
        bool exists;
    }

    struct Batch {
        address issuer;
        uint64 anchoredAt;
        uint32 count;
        bool revoked;
        string label; // e.g. "B.Tech Class of 2026"
        string metadataURI; // optional IPFS CID with public batch info (no PII)
    }

    struct Revocation {
        uint64 revokedAt;
        string reason;
    }

    struct Period {
        uint64 from;
        uint64 until; // 0 = open
    }

    mapping(address => Issuer) private _issuers;
    address[] private _issuerList;
    // Full accreditation history, so re-accreditation never rewrites the past.
    mapping(address => Period[]) private _periods;

    mapping(bytes32 => Batch) private _batches;
    mapping(address => bytes32[]) private _issuerBatches;
    mapping(bytes32 => string) public batchRevocationReason;

    // credentialLeaf => revocation
    mapping(bytes32 => Revocation) private _revocations;

    // institution => staff wallet => allowed. Registrar staff issue/revoke on the institution's behalf,
    // so the institution's root key can stay in cold storage or a multisig.
    mapping(address => mapping(address => bool)) public isOperator;

    event IssuerAccredited(address indexed issuer, string name, string metadataURI, address indexed by, uint64 at);
    event IssuerSuspended(address indexed issuer, string reason, address indexed by, uint64 at);
    event IssuerProfileClaimed(address indexed issuer, string name, string metadataURI);
    event BatchAnchored(bytes32 indexed root, address indexed issuer, uint32 count, string label, string metadataURI, uint64 at);
    event BatchRevoked(bytes32 indexed root, address indexed issuer, string reason, uint64 at);
    event OperatorSet(address indexed issuer, address indexed operator, bool allowed);
    event CredentialRevoked(bytes32 indexed credentialLeaf, bytes32 indexed batchRoot, address indexed issuer, string reason, uint64 at);

    error NotAccreditor();
    error AlreadyAccredited();
    error NotCurrentlyAccredited();
    error BatchExists();
    error EmptyRoot();
    error NotBatchIssuer();
    error UnknownBatch();
    error InvalidProof();
    error AlreadyRevoked();
    error NotAuthorized();

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ACCREDITOR_ROLE, admin);
    }

    // ───────────────────────────── Accreditation ─────────────────────────────

    function accreditIssuer(address issuer, string calldata name, string calldata metadataURI)
        external
        onlyRole(ACCREDITOR_ROLE)
    {
        Issuer storage i = _issuers[issuer];
        if (i.accreditedFrom != 0 && i.accreditedUntil == 0) revert AlreadyAccredited();
        if (!i.exists) {
            i.exists = true;
            _issuerList.push(issuer);
        }
        i.name = name;
        i.metadataURI = metadataURI;
        i.accreditedBy = msg.sender;
        i.accreditedFrom = uint64(block.timestamp);
        i.accreditedUntil = 0;
        _periods[issuer].push(Period(uint64(block.timestamp), 0));
        emit IssuerAccredited(issuer, name, metadataURI, msg.sender, uint64(block.timestamp));
    }

    function suspendIssuer(address issuer, string calldata reason) external onlyRole(ACCREDITOR_ROLE) {
        Issuer storage i = _issuers[issuer];
        if (i.accreditedFrom == 0 || i.accreditedUntil != 0) revert NotCurrentlyAccredited();
        i.accreditedUntil = uint64(block.timestamp);
        _periods[issuer][_periods[issuer].length - 1].until = uint64(block.timestamp);
        emit IssuerSuspended(issuer, reason, msg.sender, uint64(block.timestamp));
    }

    /// @notice Anyone can publish a self-declared profile. It does NOT make them accredited.
    function claimProfile(string calldata name, string calldata metadataURI) external {
        Issuer storage i = _issuers[msg.sender];
        if (i.accreditedFrom != 0) revert AlreadyAccredited(); // accredited names are set by the accreditor
        if (!i.exists) {
            i.exists = true;
            _issuerList.push(msg.sender);
        }
        i.name = name;
        i.metadataURI = metadataURI;
        emit IssuerProfileClaimed(msg.sender, name, metadataURI);
    }

    function isAccredited(address issuer) public view returns (bool) {
        Issuer storage i = _issuers[issuer];
        return i.accreditedFrom != 0 && i.accreditedUntil == 0;
    }

    function wasAccreditedAt(address issuer, uint64 t) public view returns (bool) {
        Period[] storage ps = _periods[issuer];
        for (uint256 k = ps.length; k > 0; k--) {
            Period storage p = ps[k - 1];
            if (p.from <= t && (p.until == 0 || t < p.until)) return true;
        }
        return false;
    }

    function accreditationHistory(address issuer) external view returns (Period[] memory) {
        return _periods[issuer];
    }

    function getIssuer(address issuer) external view returns (Issuer memory) {
        return _issuers[issuer];
    }

    function issuerCount() external view returns (uint256) {
        return _issuerList.length;
    }

    function issuerAt(uint256 index) external view returns (address) {
        return _issuerList[index];
    }

    // ───────────────────────────── Issuance ─────────────────────────────

    function setOperator(address operator, bool allowed) external {
        isOperator[msg.sender][operator] = allowed;
        emit OperatorSet(msg.sender, operator, allowed);
    }

    function _canActFor(address issuer) internal view returns (bool) {
        return msg.sender == issuer || isOperator[issuer][msg.sender];
    }

    function anchorBatch(bytes32 root, uint32 count, string calldata label, string calldata metadataURI) external {
        _anchor(msg.sender, root, count, label, metadataURI);
    }

    /// @notice Anchor on behalf of an institution that registered msg.sender as an operator.
    function anchorBatchFor(address issuer, bytes32 root, uint32 count, string calldata label, string calldata metadataURI)
        external
    {
        if (!_canActFor(issuer)) revert NotAuthorized();
        _anchor(issuer, root, count, label, metadataURI);
    }

    function _anchor(address issuer, bytes32 root, uint32 count, string calldata label, string calldata metadataURI) internal {
        if (root == bytes32(0)) revert EmptyRoot();
        if (_batches[root].anchoredAt != 0) revert BatchExists();
        _batches[root] = Batch({
            issuer: issuer,
            anchoredAt: uint64(block.timestamp),
            count: count,
            revoked: false,
            label: label,
            metadataURI: metadataURI
        });
        _issuerBatches[issuer].push(root);
        emit BatchAnchored(root, issuer, count, label, metadataURI, uint64(block.timestamp));
    }

    function getBatch(bytes32 root) external view returns (Batch memory) {
        return _batches[root];
    }

    function batchesOf(address issuer) external view returns (bytes32[] memory) {
        return _issuerBatches[issuer];
    }

    // ───────────────────────────── Revocation ─────────────────────────────

    function revokeCredential(bytes32 batchRoot, bytes32 credentialLeaf, bytes32[] calldata proof, string calldata reason)
        external
    {
        Batch storage b = _batches[batchRoot];
        if (b.anchoredAt == 0) revert UnknownBatch();
        if (!_canActFor(b.issuer)) revert NotBatchIssuer();
        if (!MerkleProof.verifyCalldata(proof, batchRoot, credentialLeaf)) revert InvalidProof();
        if (_revocations[credentialLeaf].revokedAt != 0) revert AlreadyRevoked();
        _revocations[credentialLeaf] = Revocation(uint64(block.timestamp), reason);
        emit CredentialRevoked(credentialLeaf, batchRoot, b.issuer, reason, uint64(block.timestamp));
    }

    function revokeBatch(bytes32 batchRoot, string calldata reason) external {
        Batch storage b = _batches[batchRoot];
        if (b.anchoredAt == 0) revert UnknownBatch();
        if (!_canActFor(b.issuer)) revert NotBatchIssuer();
        if (b.revoked) revert AlreadyRevoked();
        b.revoked = true;
        batchRevocationReason[batchRoot] = reason;
        emit BatchRevoked(batchRoot, b.issuer, reason, uint64(block.timestamp));
    }

    function getRevocation(bytes32 credentialLeaf) external view returns (Revocation memory) {
        return _revocations[credentialLeaf];
    }

    // ───────────────────────────── Verification ─────────────────────────────

    struct Verification {
        Status status;
        address issuer;
        string issuerName;
        bool issuerCurrentlyAccredited;
        address accreditedBy;
        uint64 anchoredAt;
        string batchLabel;
        string revocationReason;
    }

    /// @notice Free, read-only verification of a credential leaf against an anchored batch.
    function verify(bytes32 batchRoot, bytes32 credentialLeaf, bytes32[] calldata proof)
        external
        view
        returns (Verification memory v)
    {
        Batch storage b = _batches[batchRoot];
        if (b.anchoredAt == 0) {
            v.status = Status.UNKNOWN_BATCH;
            return v;
        }
        Issuer storage i = _issuers[b.issuer];
        v.issuer = b.issuer;
        v.issuerName = i.name;
        v.issuerCurrentlyAccredited = isAccredited(b.issuer);
        v.accreditedBy = i.accreditedBy;
        v.anchoredAt = b.anchoredAt;
        v.batchLabel = b.label;

        if (!MerkleProof.verifyCalldata(proof, batchRoot, credentialLeaf)) {
            v.status = Status.INVALID_PROOF;
        } else if (!wasAccreditedAt(b.issuer, b.anchoredAt)) {
            v.status = Status.ISSUER_NOT_ACCREDITED;
        } else if (b.revoked) {
            v.status = Status.BATCH_REVOKED;
            v.revocationReason = batchRevocationReason[batchRoot];
        } else if (_revocations[credentialLeaf].revokedAt != 0) {
            v.status = Status.CREDENTIAL_REVOKED;
            v.revocationReason = _revocations[credentialLeaf].reason;
        } else {
            v.status = Status.VALID;
        }
    }
}
