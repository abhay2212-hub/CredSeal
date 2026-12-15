// Deploys CredentialRegistry and (on a local chain) seeds a realistic demo world:
//   - an accreditation council (deployer)
//   - two accredited universities, one nursing college that later gets suspended,
//   - one diploma mill that anchors credentials without ever being accredited.
// Writes web/public/deployment.json and web/public/demo-credentials.json for the frontend.
import hre from "hardhat";
import fs from "node:fs";
import path from "node:path";
import { sealCredential, buildBatch, makeCredentialDocument } from "../web/src/lib/credseal.js";
import { writeSamples } from "./samples.js";

const { ethers, network } = hre;
const OUT = path.resolve("web/public");

async function main() {
  const signers = await ethers.getSigners();
  const [council] = signers;
  const { chainId } = await ethers.provider.getNetwork();

  const Registry = await ethers.getContractFactory("CredentialRegistry");
  const reg = await Registry.deploy(council.address);
  await reg.waitForDeployment();
  const registry = await reg.getAddress();
  console.log(`CredentialRegistry deployed to ${registry} on chain ${chainId}`);

  const block = (await reg.deploymentTransaction().wait()).blockNumber;
  // Record the deployment for both the server (data/) and static hosting (web/public/).
  for (const file of ["data/deployments.json", "web/public/deployments.json"]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
    all[String(chainId)] = { registry, admin: council.address, block, deployedAt: new Date().toISOString() };
    fs.writeFileSync(file, JSON.stringify(all, null, 2));
  }
  console.log(`Recorded deployment for chain ${chainId} in data/ and web/public/deployments.json`);

  if (network.name !== "localhost" && network.name !== "hardhat") {
    console.log("Public network: skipping demo seed.");
    return;
  }

  const [, meridian, kaveri, pinnacle, westbrook] = signers;
  const demo = [];

  async function issue(issuer, issuerName, title, label, people) {
    const sealed = people.map((p) => sealCredential(p));
    const batch = buildBatch(sealed);
    await (await reg.connect(issuer).anchorBatch(batch.root, sealed.length, label, "")).wait();
    const docs = sealed.map((s, i) =>
      makeCredentialDocument({ sealed: s, batchRoot: batch.root, batchProof: batch.proofs[i], issuer: { address: issuer.address, name: issuerName }, chainId, registry, title }),
    );
    return { sealed, batch, docs };
  }

  // Accreditation council accredits real-looking (fictional) institutions
  await (await reg.accreditIssuer(meridian.address, "Meridian State University", "")).wait();
  await (await reg.accreditIssuer(kaveri.address, "Kaveri Institute of Technology", "")).wait();
  await (await reg.accreditIssuer(westbrook.address, "Westbrook College of Nursing", "")).wait();
  // Diploma mill only self-declares a profile
  await (await reg.connect(pinnacle).claimProfile("Pinnacle Global University", "")).wait();

  // 1) Valid credentials
  const m = await issue(meridian, "Meridian State University", "Bachelor of Technology", "B.Tech — Class of 2026", [
    { name: "Riya Sharma", degree: "Bachelor of Technology", major: "Computer Science & Engineering", gpa: "8.72 / 10", graduationDate: "2026-06-15", studentId: "MSU-2022-0417", dateOfBirth: "2004-03-11" },
    { name: "Karan Mehta", degree: "Bachelor of Technology", major: "Electrical Engineering", gpa: "7.10 / 10", graduationDate: "2026-06-15", studentId: "MSU-2022-0533", dateOfBirth: "2003-12-01" },
    { name: "Sneha Iyer", degree: "Bachelor of Technology", major: "Mechanical Engineering", gpa: "9.05 / 10", graduationDate: "2026-06-15", studentId: "MSU-2022-0611", dateOfBirth: "2004-05-19" },
  ]);
  demo.push({ ...m.docs[0], _demoNote: "Valid — accredited university" });
  // Revoke Karan's credential
  await (await reg.connect(meridian).revokeCredential(m.batch.root, m.sealed[1].credentialLeaf, m.batch.proofs[1], "Revoked after academic-misconduct inquiry")).wait();
  demo.push({ ...m.docs[1], _demoNote: "Revoked by issuer" });

  const k = await issue(kaveri, "Kaveri Institute of Technology", "Master of Science", "M.Sc — Class of 2025", [
    { name: "Omar Haddad", degree: "Master of Science", major: "Structural Engineering", gpa: "3.8 / 4.0", graduationDate: "2025-11-30", studentId: "KIT-M-2023-088", dateOfBirth: "1998-08-02" },
  ]);
  demo.push({ ...k.docs[0], _demoNote: "Valid — Master's" });

  // 2) Time-aware accreditation: Westbrook issues, then gets suspended, then keeps issuing
  const w1 = await issue(westbrook, "Westbrook College of Nursing", "Bachelor of Science in Nursing", "BSN — Class of 2024", [
    { name: "Ana Lima", degree: "Bachelor of Science in Nursing", major: "Nursing", gpa: "3.9 / 4.0", graduationDate: "2024-05-20", licenseEligible: "Yes", dateOfBirth: "2002-01-27" },
  ]);
  demo.push({ ...w1.docs[0], _demoNote: "Valid — issued before the college was suspended" });
  await network.provider.send("evm_increaseTime", [3600]);
  await (await reg.suspendIssuer(westbrook.address, "Accreditation withdrawn: abnormal licensing-exam pass rates")).wait();
  await network.provider.send("evm_increaseTime", [3600]);
  const w2 = await issue(westbrook, "Westbrook College of Nursing", "Bachelor of Science in Nursing", "BSN — Class of 2026", [
    { name: "Ben Carter", degree: "Bachelor of Science in Nursing", major: "Nursing", gpa: "4.0 / 4.0", graduationDate: "2026-05-20", licenseEligible: "Yes", dateOfBirth: "1990-04-04" },
  ]);
  demo.push({ ...w2.docs[0], _demoNote: "Rejected — issued after accreditation was withdrawn" });

  // 3) Diploma mill
  const p = await issue(pinnacle, "Pinnacle Global University", "Doctor of Philosophy", "PhD — Instant", [
    { name: "Vikram Rao", degree: "Doctor of Philosophy", major: "Business Administration", gpa: "4.0 / 4.0", graduationDate: "2026-02-01", dateOfBirth: "1985-09-09" },
  ]);
  demo.push({ ...p.docs[0], _demoNote: "Rejected — diploma mill (never accredited)" });

  fs.writeFileSync(path.join(OUT, "demo-credentials.json"), JSON.stringify(demo, null, 2));
  console.log(`Seeded ${demo.length} demo credentials across 5 batches.`);
  console.log(`Test files written to ${await writeSamples(demo)}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
