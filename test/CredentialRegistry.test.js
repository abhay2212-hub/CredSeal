import { expect } from "chai";
import hre from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import {
  sealCredential,
  buildBatch,
  makeCredentialDocument,
  makePresentation,
  checkIntegrity,
  STATUS,
} from "../web/src/lib/credseal.js";

const { ethers } = hre;
const S = Object.fromEntries(STATUS.map((s, i) => [s, i]));

const students = [
  { name: "Riya Sharma", degree: "B.Tech", major: "Computer Science", gpa: "8.7", graduationYear: "2026", dateOfBirth: "2004-03-11" },
  { name: "Omar Haddad", degree: "B.E.", major: "Civil Engineering", gpa: "7.9", graduationYear: "2026", dateOfBirth: "2003-08-02" },
  { name: "Ana Lima", degree: "B.Sc", major: "Nursing", gpa: "9.1", graduationYear: "2026", dateOfBirth: "2004-01-27" },
];

async function deploy() {
  const [admin, uni, mill, employer] = await ethers.getSigners();
  const Registry = await ethers.getContractFactory("CredentialRegistry");
  const reg = await Registry.deploy(admin.address);
  await reg.accreditIssuer(uni.address, "Meridian State University", "ipfs://meta");
  return { reg, admin, uni, mill, employer };
}

async function issueClass(reg, issuer, label = "Class of 2026") {
  const sealed = students.map((s) => sealCredential(s));
  const batch = buildBatch(sealed);
  await reg.connect(issuer).anchorBatch(batch.root, sealed.length, label, "");
  const { chainId } = await ethers.provider.getNetwork();
  const docs = sealed.map((s, i) =>
    makeCredentialDocument({
      sealed: s,
      batchRoot: batch.root,
      batchProof: batch.proofs[i],
      issuer: { address: issuer.address, name: "x" },
      chainId,
      registry: reg.target,
      title: "Degree",
    }),
  );
  return { sealed, batch, docs };
}

async function verifyDoc(reg, doc) {
  const local = checkIntegrity(doc);
  const v = await reg.verify(doc.proof.batchRoot, local.credentialLeaf, doc.proof.batchProof);
  return { local, v, status: STATUS[Number(v.status)] };
}

describe("CredentialRegistry", () => {
  it("verifies a full credential issued by an accredited university", async () => {
    const { reg, uni } = await loadFixture(deploy);
    const { docs } = await issueClass(reg, uni);
    for (const d of docs) {
      const { local, status, v } = await verifyDoc(reg, d);
      expect(local.ok).to.equal(true);
      expect(status).to.equal("VALID");
      expect(v.issuerName).to.equal("Meridian State University");
    }
  });

  it("supports selective disclosure: hidden fields stay hidden, proof still valid", async () => {
    const { reg, uni } = await loadFixture(deploy);
    const { docs } = await issueClass(reg, uni);
    const pres = makePresentation(docs[0], ["name", "degree", "graduationYear"]);
    expect(pres.credentialSubject).to.not.have.property("gpa");
    expect(pres.credentialSubject).to.not.have.property("dateOfBirth");
    expect(pres.proof.disclosures).to.not.have.property("gpa");
    expect(pres.proof.hiddenFieldCount).to.equal(3);
    const { local, status } = await verifyDoc(reg, pres);
    expect(local.ok).to.equal(true);
    expect(status).to.equal("VALID");
  });

  it("detects tampering with a disclosed field", async () => {
    const { reg, uni } = await loadFixture(deploy);
    const { docs } = await issueClass(reg, uni);
    const forged = structuredClone(docs[0]);
    forged.credentialSubject.gpa = "9.9";
    const { local } = await verifyDoc(reg, forged);
    expect(local.ok).to.equal(false);
    expect(local.errors.join()).to.match(/gpa/);
  });

  it("detects a forged field root (INVALID_PROOF on-chain)", async () => {
    const { reg, uni } = await loadFixture(deploy);
    const { docs } = await issueClass(reg, uni);
    // Attacker builds their own internally consistent credential but reuses a real batch root
    const fake = sealCredential({ ...students[0], gpa: "10.0" });
    const forged = { ...docs[0], id: fake.credentialId, credentialSubject: fake.fields, proof: { ...docs[0].proof, fieldRoot: fake.fieldRoot, disclosures: fake.disclosures } };
    const { local, status } = await verifyDoc(reg, forged);
    expect(local.ok).to.equal(true); // internally consistent…
    expect(status).to.equal("INVALID_PROOF"); // …but not part of the anchored batch
  });

  it("returns UNKNOWN_BATCH for credentials never anchored", async () => {
    const { reg } = await loadFixture(deploy);
    const s = sealCredential(students[0]);
    const v = await reg.verify(s.credentialLeaf, s.credentialLeaf, []);
    expect(Number(v.status)).to.equal(S.UNKNOWN_BATCH);
  });

  it("flags diploma mills: anchoring is permissionless, but verification says ISSUER_NOT_ACCREDITED", async () => {
    const { reg, mill } = await loadFixture(deploy);
    await reg.connect(mill).claimProfile("Pinnacle Global University", "");
    const { docs } = await issueClass(reg, mill);
    const { status, v } = await verifyDoc(reg, docs[0]);
    expect(status).to.equal("ISSUER_NOT_ACCREDITED");
    expect(v.issuerName).to.equal("Pinnacle Global University");
  });

  it("time-aware accreditation: pre-suspension credentials stay valid, post-suspension ones are rejected", async () => {
    const { reg, uni } = await loadFixture(deploy);
    const before = await issueClass(reg, uni, "2025");
    await time.increase(3600);
    await reg.suspendIssuer(uni.address, "Accreditation withdrawn after audit");
    await time.increase(3600);
    const after = await issueClass(reg, uni, "2026");

    const r1 = await verifyDoc(reg, before.docs[0]);
    expect(r1.status).to.equal("VALID");
    expect(r1.v.issuerCurrentlyAccredited).to.equal(false);
    const r2 = await verifyDoc(reg, after.docs[0]);
    expect(r2.status).to.equal("ISSUER_NOT_ACCREDITED");
  });

  it("re-accreditation never rewrites history: credentials from the suspension gap stay rejected, earlier ones stay valid", async () => {
    const { reg, uni } = await loadFixture(deploy);
    const first = await issueClass(reg, uni, "period-1");
    await time.increase(100);
    await reg.suspendIssuer(uni.address, "audit");
    await time.increase(100);
    const gap = await issueClass(reg, uni, "gap");
    await time.increase(100);
    await reg.accreditIssuer(uni.address, "Meridian State University", "");
    const second = await issueClass(reg, uni, "period-2");
    expect((await verifyDoc(reg, first.docs[0])).status).to.equal("VALID");
    expect((await verifyDoc(reg, gap.docs[0])).status).to.equal("ISSUER_NOT_ACCREDITED");
    expect((await verifyDoc(reg, second.docs[0])).status).to.equal("VALID");
    expect((await reg.accreditationHistory(uni.address)).length).to.equal(2);
  });

  it("issuer can revoke a single credential with a reason; others in the batch stay valid", async () => {
    const { reg, uni } = await loadFixture(deploy);
    const { sealed, batch, docs } = await issueClass(reg, uni);
    await expect(reg.connect(uni).revokeCredential(batch.root, sealed[1].credentialLeaf, batch.proofs[1], "Academic misconduct"))
      .to.emit(reg, "CredentialRevoked");
    const r = await verifyDoc(reg, docs[1]);
    expect(r.status).to.equal("CREDENTIAL_REVOKED");
    expect(r.v.revocationReason).to.equal("Academic misconduct");
    expect((await verifyDoc(reg, docs[0])).status).to.equal("VALID");
  });

  it("issuer can revoke a whole batch", async () => {
    const { reg, uni } = await loadFixture(deploy);
    const { batch, docs } = await issueClass(reg, uni);
    await reg.connect(uni).revokeBatch(batch.root, "Issued in error");
    expect((await verifyDoc(reg, docs[2])).status).to.equal("BATCH_REVOKED");
  });

  it("access control: only the batch issuer revokes, only accreditors accredit", async () => {
    const { reg, uni, mill } = await loadFixture(deploy);
    const { sealed, batch } = await issueClass(reg, uni);
    await expect(reg.connect(mill).revokeBatch(batch.root, "x")).to.be.revertedWithCustomError(reg, "NotBatchIssuer");
    await expect(reg.connect(mill).revokeCredential(batch.root, sealed[0].credentialLeaf, batch.proofs[0], "x")).to.be.revertedWithCustomError(reg, "NotBatchIssuer");
    await expect(reg.connect(mill).accreditIssuer(mill.address, "Me", "")).to.be.revertedWithCustomError(reg, "AccessControlUnauthorizedAccount");
    await expect(reg.connect(uni).revokeCredential(batch.root, sealed[0].fieldRoot, [], "x")).to.be.revertedWithCustomError(reg, "InvalidProof");
  });

  it("prevents re-anchoring the same root and accredited issuers from being renamed by claimProfile", async () => {
    const { reg, uni } = await loadFixture(deploy);
    const { batch } = await issueClass(reg, uni);
    await expect(reg.connect(uni).anchorBatch(batch.root, 1, "", "")).to.be.revertedWithCustomError(reg, "BatchExists");
    await expect(reg.connect(uni).claimProfile("Harvard", "")).to.be.revertedWithCustomError(reg, "AlreadyAccredited");
  });

  it("registrar staff (operators) can issue and revoke for their institution; others cannot", async () => {
    const { reg, uni, mill, employer: staff } = await loadFixture(deploy);
    const s = sealCredential(students[0]);
    const batch = buildBatch([s]);
    await expect(reg.connect(staff).anchorBatchFor(uni.address, batch.root, 1, "x", "")).to.be.revertedWithCustomError(reg, "NotAuthorized");
    await expect(reg.connect(uni).setOperator(staff.address, true)).to.emit(reg, "OperatorSet");
    await reg.connect(staff).anchorBatchFor(uni.address, batch.root, 1, "Staff-issued", "");
    const b = await reg.getBatch(batch.root);
    expect(b.issuer).to.equal(uni.address);
    expect(Number((await reg.verify(batch.root, s.credentialLeaf, [])).status)).to.equal(S.VALID);
    await expect(reg.connect(mill).revokeBatch(batch.root, "x")).to.be.revertedWithCustomError(reg, "NotBatchIssuer");
    await reg.connect(staff).revokeCredential(batch.root, s.credentialLeaf, [], "Error");
    expect(Number((await reg.verify(batch.root, s.credentialLeaf, [])).status)).to.equal(S.CREDENTIAL_REVOKED);
    await reg.connect(uni).setOperator(staff.address, false);
    await expect(reg.connect(staff).revokeBatch(batch.root, "x")).to.be.revertedWithCustomError(reg, "NotBatchIssuer");
  });

  it("scales: one transaction anchors 1,000 graduates", async () => {
    const { reg, uni } = await loadFixture(deploy);
    const sealed = Array.from({ length: 1000 }, (_, i) => sealCredential({ name: `Student ${i}`, degree: "B.A." }));
    const batch = buildBatch(sealed);
    const tx = await reg.connect(uni).anchorBatch(batch.root, 1000, "Mass graduation", "");
    const rcpt = await tx.wait();
    console.log(`      gas to anchor 1,000 credentials: ${rcpt.gasUsed} (${(Number(rcpt.gasUsed) / 1000).toFixed(0)} gas per graduate)`);
    const v = await reg.verify(batch.root, sealed[777].credentialLeaf, batch.proofs[777]);
    expect(Number(v.status)).to.equal(S.VALID);
    expect(batch.proofs[777].length).to.equal(10);
  });
});
