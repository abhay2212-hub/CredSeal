import { checkIntegrity, STATUS, PROOF_TYPE } from "./credseal.js";
import { NETWORKS, registryAt, fmtTime, short } from "./chain.js";

export const VERDICTS = {
  VALID: { tone: "ok", stamp: "VERIFIED", title: "Authentic credential", sub: "Issued by an accredited institution, unaltered and not revoked." },
  TAMPERED: { tone: "bad", stamp: "TAMPERED", title: "Data has been altered", sub: "At least one field does not match what the institution sealed." },
  UNKNOWN_BATCH: { tone: "bad", stamp: "NOT FOUND", title: "Not on the registry", sub: "No institution ever anchored this credential. It is forged, or it was issued on a different deployment." },
  INVALID_PROOF: { tone: "bad", stamp: "FORGED", title: "Not in the issuer's records", sub: "The credential claims a real batch, but it is not one of the records the institution anchored." },
  ISSUER_NOT_ACCREDITED: { tone: "bad", stamp: "UNACCREDITED", title: "Issuer was not accredited", sub: "The institution was not accredited by a recognised body when this was issued — e.g. a diploma mill." },
  BATCH_REVOKED: { tone: "bad", stamp: "REVOKED", title: "Revoked by the issuer", sub: "The institution revoked this whole batch." },
  CREDENTIAL_REVOKED: { tone: "bad", stamp: "REVOKED", title: "Revoked by the issuer", sub: "The institution revoked this credential." },
  UNTRUSTED_REGISTRY: { tone: "bad", stamp: "UNTRUSTED", title: "Unrecognised registry", sub: "This credential points to a registry contract this verifier does not trust. Anyone can deploy a look-alike contract and accredit themselves — only the official registry counts." },
  UNSUPPORTED_NETWORK: { tone: "bad", stamp: "UNKNOWN NET", title: "Unsupported network", sub: "This credential was anchored on a blockchain network this verifier doesn't support." },
  NO_SEAL: { tone: "bad", stamp: "NO SEAL", title: "Not a sealed credential", sub: "This file has no CredSeal proof, so nothing ties it to a blockchain record or an accredited institution. Anyone can type a certificate like this — treat it as unverified." },
  ERROR: { tone: "bad", stamp: "ERROR", title: "Could not verify", sub: "" },
};

const isHex32 = (x) => typeof x === "string" && /^0x[0-9a-fA-F]{64}$/.test(x);

export function formatProblems(doc) {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return ["The file is not a single credential object."];
  const out = [];
  const p = doc.proof;
  if (!doc.credentialSubject || typeof doc.credentialSubject !== "object" || !Object.keys(doc.credentialSubject).length) out.push("No credentialSubject (the holder's details) found.");
  if (!p || typeof p !== "object") {
    out.push("No “proof” section — the cryptographic seal is missing entirely. Credentials must be issued by an institution using CredSeal to have one.");
    return out;
  }
  if (p.type !== PROOF_TYPE) {
    out.push(`Proof type is “${p.type ?? "missing"}”, expected “${PROOF_TYPE}”. Credentials from other systems can't be checked here.`);
    return out;
  }
  if (!isHex32(p.batchRoot)) out.push("Missing or malformed batchRoot.");
  if (!isHex32(p.fieldRoot)) out.push("Missing or malformed fieldRoot.");
  if (!Array.isArray(p.batchProof) || !p.batchProof.every(isHex32)) out.push("Missing or malformed batchProof.");
  if (!p.disclosures || typeof p.disclosures !== "object") out.push("Missing per-field disclosures.");
  if (!/^0x[0-9a-fA-F]{40}$/.test(p.registry || "")) out.push("Missing or malformed registry address.");
  if (typeof doc.id !== "string") out.push("Missing credential id.");
  return out;
}

/**
 * Full verification. `deployments` = trusted registry per chainId (from the server / app config).
 * Returns { verdictKey, steps, v, local, ms, chainId }.
 */
export async function verifyCredential(doc, deployments) {
  const t0 = performance.now();
  const steps = [];
  const add = (label, state, detail) => steps.push({ label, state, detail });
  const done = (verdictKey, extra = {}) => ({ verdictKey, steps, v: null, local: { fieldResults: [], credentialLeaf: null }, ms: Math.round(performance.now() - t0), ...extra });

  const problems = formatProblems(doc);
  if (problems.length) {
    problems.forEach((p) => add("Credential format", "fail", p));
    return done("NO_SEAL");
  }

  const chainId = String(doc.proof.chainId);
  const net = NETWORKS[chainId];
  if (!net) {
    add("Network", "fail", `Chain ${chainId} is not supported.`);
    return done("UNSUPPORTED_NETWORK");
  }

  const local = checkIntegrity(doc);
  add("Every disclosed field matches its seal", local.ok ? "ok" : "fail", local.ok ? `${local.fieldResults.length} field${local.fieldResults.length > 1 ? "s" : ""} recomputed from salted hashes` : local.errors.join(" · "));

  const trusted = deployments?.[chainId]?.registry;
  if (!trusted || trusted.toLowerCase() !== doc.proof.registry.toLowerCase()) {
    add("Official registry", "fail", trusted ? `Credential uses ${short(doc.proof.registry)}; the official ${net.name} registry is ${short(trusted)}.` : `No official CredSeal registry is configured for ${net.name}.`);
    return done(local.ok ? "UNTRUSTED_REGISTRY" : "TAMPERED", { local });
  }
  add("Official registry", "ok", `${net.name} · ${short(trusted)}`);

  const reg = registryAt(chainId, trusted);
  const v = await reg.verify(doc.proof.batchRoot, local.credentialLeaf, doc.proof.batchProof);
  const status = STATUS[Number(v.status)];

  const anchored = status !== "UNKNOWN_BATCH";
  add("Anchored on the blockchain", anchored ? "ok" : "fail", anchored ? `Batch “${v.batchLabel}” anchored ${fmtTime(v.anchoredAt)}` : "No such batch exists in the registry");
  if (anchored) {
    add("Part of the issuer's anchored batch", status === "INVALID_PROOF" ? "fail" : "ok", `Merkle proof of ${doc.proof.batchProof.length} hash${doc.proof.batchProof.length === 1 ? "" : "es"} → batch root`);
    const claimed = doc.issuer?.id?.split(":").pop()?.toLowerCase();
    if (claimed && claimed !== v.issuer.toLowerCase()) add("Issuer identity", "fail", `Document claims ${short(claimed)} but the batch was anchored by ${short(v.issuer)}`);
    if (status !== "INVALID_PROOF") {
      const accOk = status !== "ISSUER_NOT_ACCREDITED";
      add("Issuer accredited at time of issue", accOk ? "ok" : "fail", accOk ? `${v.issuerName} — accredited by ${short(v.accreditedBy)}` : `${v.issuerName || short(v.issuer)} had no valid accreditation when this batch was anchored`);
      if (accOk && !v.issuerCurrentlyAccredited) add("Issuer's current standing", "warn", "Accreditation has since been suspended. This credential stays valid because it was issued while accredited.");
      if (accOk) {
        const revoked = status === "BATCH_REVOKED" || status === "CREDENTIAL_REVOKED";
        add("Not revoked", revoked ? "fail" : "ok", revoked ? `Reason: ${v.revocationReason}` : "No revocation on record");
      }
    }
    if (doc.issuer?.name && v.issuerName && doc.issuer.name !== v.issuerName) add("Issuer name", "warn", `Document says “${doc.issuer.name}”; registry says “${v.issuerName}”. Trust the registry.`);
  }
  return { verdictKey: !local.ok ? "TAMPERED" : status, steps, v, local, ms: Math.round(performance.now() - t0), chainId };
}
