// CredSeal core cryptography — shared by the frontend and the Hardhat tests.
//
// Two-level Merkle design:
//   field leaf      = keccak256(abi.encode("CREDSEAL_FIELD_V1", credentialId, key, value, salt))
//   fieldRoot       = MerkleRoot(field leaves)            -> enables selective disclosure
//   credentialLeaf  = keccak256(abi.encode("CREDSEAL_CRED_V1", fieldRoot))
//   batchRoot       = MerkleRoot(credential leaves)       -> ONE on-chain tx per graduating class
// Merkle nodes use sorted-pair keccak256, identical to OpenZeppelin MerkleProof.
import { AbiCoder, keccak256, hexlify, randomBytes, concat } from "ethers";

const coder = AbiCoder.defaultAbiCoder();
export const FIELD_TAG = "CREDSEAL_FIELD_V1";
export const CRED_TAG = "CREDSEAL_CRED_V1";
export const PROOF_TYPE = "CredSealMerkleAnchor2026";

export const STATUS = ["VALID", "UNKNOWN_BATCH", "INVALID_PROOF", "ISSUER_NOT_ACCREDITED", "BATCH_REVOKED", "CREDENTIAL_REVOKED"];

// ───────────── hashing ─────────────
export const newSalt = () => hexlify(randomBytes(16));

export function fieldLeaf(credentialId, key, value, salt) {
  return keccak256(coder.encode(["string", "string", "string", "string", "bytes16"], [FIELD_TAG, credentialId, key, String(value), salt]));
}

export function credentialLeafFromFieldRoot(fieldRoot) {
  return keccak256(coder.encode(["string", "bytes32"], [CRED_TAG, fieldRoot]));
}

export function hashPair(a, b) {
  const [x, y] = a.toLowerCase() < b.toLowerCase() ? [a, b] : [b, a];
  return keccak256(concat([x, y]));
}

// ───────────── Merkle tree ─────────────
export function buildTree(leaves) {
  if (!leaves.length) throw new Error("Cannot build a Merkle tree with no leaves");
  const layers = [leaves.map((l) => l.toLowerCase())];
  while (layers[layers.length - 1].length > 1) {
    const prev = layers[layers.length - 1];
    const next = [];
    for (let i = 0; i < prev.length; i += 2) next.push(i + 1 < prev.length ? hashPair(prev[i], prev[i + 1]) : prev[i]);
    layers.push(next);
  }
  return { layers, root: layers[layers.length - 1][0] };
}

export function getProof(tree, index) {
  const proof = [];
  let idx = index;
  for (let l = 0; l < tree.layers.length - 1; l++) {
    const layer = tree.layers[l];
    const sib = idx ^ 1;
    if (sib < layer.length) proof.push(layer[sib]);
    idx >>= 1;
  }
  return proof;
}

export function processProof(leaf, proof) {
  return proof.reduce((acc, p) => hashPair(acc, p), leaf.toLowerCase());
}

// ───────────── issuance ─────────────
export function newCredentialId() {
  const b = randomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = hexlify(b).slice(2);
  return `urn:uuid:${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Seal one credential's fields into a field tree. `fields` is an ordered object {key: value}. */
export function sealCredential(fields, credentialId = newCredentialId()) {
  const keys = Object.keys(fields);
  const salts = Object.fromEntries(keys.map((k) => [k, newSalt()]));
  const leaves = keys.map((k) => fieldLeaf(credentialId, k, fields[k], salts[k]));
  const tree = buildTree(leaves);
  const disclosures = Object.fromEntries(keys.map((k, i) => [k, { salt: salts[k], proof: getProof(tree, i) }]));
  return {
    credentialId,
    fields: Object.fromEntries(keys.map((k) => [k, String(fields[k])])),
    fieldRoot: tree.root,
    credentialLeaf: credentialLeafFromFieldRoot(tree.root),
    disclosures,
  };
}

/** Build a batch (graduating class) from sealed credentials. */
export function buildBatch(sealed) {
  const tree = buildTree(sealed.map((s) => s.credentialLeaf));
  return { root: tree.root, proofs: sealed.map((_, i) => getProof(tree, i)) };
}

/** W3C-VC-shaped credential document the holder keeps. Contains NO data on-chain. */
export function makeCredentialDocument({ sealed, batchRoot, batchProof, issuer, chainId, registry, title, issuedAt }) {
  return {
    "@context": ["https://www.w3.org/ns/credentials/v2"],
    type: ["VerifiableCredential", "CredSealCredential"],
    id: sealed.credentialId,
    name: title,
    issuer: { id: `did:pkh:eip155:${chainId}:${issuer.address}`, name: issuer.name },
    validFrom: new Date(issuedAt ?? Date.now()).toISOString(),
    credentialSubject: { ...sealed.fields },
    proof: {
      type: PROOF_TYPE,
      chainId: Number(chainId),
      registry,
      batchRoot,
      batchProof,
      fieldRoot: sealed.fieldRoot,
      fieldOrder: Object.keys(sealed.fields),
      disclosures: sealed.disclosures,
    },
  };
}

/** Selective disclosure: keep only the chosen fields (with their salts + proofs). */
export function makePresentation(doc, keys) {
  const keep = new Set(keys);
  const subject = Object.fromEntries(Object.entries(doc.credentialSubject).filter(([k]) => keep.has(k)));
  const disclosures = Object.fromEntries(Object.entries(doc.proof.disclosures).filter(([k]) => keep.has(k)));
  const total = Object.keys(doc.credentialSubject).length;
  return {
    ...doc,
    type: [...doc.type.filter((t) => t !== "VerifiablePresentation"), "SelectiveDisclosure"],
    credentialSubject: subject,
    proof: { ...doc.proof, disclosures, fieldOrder: undefined, hiddenFieldCount: total - Object.keys(subject).length },
  };
}

/**
 * Off-chain integrity check. Recomputes every disclosed field leaf, walks it up to the field root,
 * and derives the credential leaf that will be checked on-chain.
 */
export function checkIntegrity(doc) {
  const errors = [];
  const fieldResults = [];
  const p = doc?.proof;
  if (!p || p.type !== PROOF_TYPE) return { ok: false, errors: ["Not a CredSeal credential"], fieldResults };
  for (const [k, v] of Object.entries(doc.credentialSubject || {})) {
    const d = p.disclosures?.[k];
    if (!d) {
      errors.push(`Field "${k}" has no proof`);
      fieldResults.push({ key: k, value: v, ok: false });
      continue;
    }
    let ok = false;
    try {
      ok = processProof(fieldLeaf(doc.id, k, v, d.salt), d.proof) === p.fieldRoot.toLowerCase();
    } catch {
      ok = false;
    }
    if (!ok) errors.push(`Field "${k}" does not match what the issuer sealed`);
    fieldResults.push({ key: k, value: v, ok });
  }
  if (!fieldResults.length) errors.push("No fields disclosed");
  return {
    ok: errors.length === 0,
    errors,
    fieldResults,
    credentialLeaf: credentialLeafFromFieldRoot(p.fieldRoot),
  };
}

// ───────────── encoding for share links / QR ─────────────
const b64url = {
  enc: (bytes) => {
    let s = "";
    bytes.forEach((b) => (s += String.fromCharCode(b)));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  dec: (str) => {
    const s = atob(str.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  },
};

async function pipe(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function encodePayload(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream !== "undefined") return "z" + b64url.enc(await pipe(raw, new CompressionStream("deflate-raw")));
  return "j" + b64url.enc(raw);
}

export async function decodePayload(str) {
  const kind = str[0];
  const bytes = b64url.dec(str.slice(1));
  const raw = kind === "z" ? await pipe(bytes, new DecompressionStream("deflate-raw")) : bytes;
  return JSON.parse(new TextDecoder().decode(raw));
}
