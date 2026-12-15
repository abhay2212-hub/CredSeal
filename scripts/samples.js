// Writes ready-to-upload test credential files to ./samples, matching the chain that was just seeded.
// Called by deploy.js; can also be run on its own:  node scripts/samples.js
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { makePresentation, encodePayload } from "../web/src/lib/credseal.js";
import QRCode from "qrcode";

const OUT = path.resolve("samples");

const b64u = (u8) => Buffer.from(u8).toString("base64url");
/** Same envelope as the web app: AES-256-GCM, key only in the link. */
async function sealToServer(obj) {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
  const r = await fetch("http://localhost:8787/api/ipfs", { method: "POST", body: JSON.stringify({ v: 2, alg: "A256GCM", iv: b64u(iv), ct: b64u(ct) }) });
  if (!r.ok) throw new Error(`upload failed ${r.status}`);
  return `${(await r.json()).cid}.${b64u(raw)}`;
}

export async function writeSamples(demo, baseUrl = "http://localhost:5173/") {
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(OUT)) if (/\.(json|txt|csv|png)$/.test(f)) fs.unlinkSync(path.join(OUT, f));

  const clean = (d) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== "_demoNote"));
  const by = (name) => clean(demo.find((d) => d.credentialSubject.name === name));
  const save = (file, obj) => fs.writeFileSync(path.join(OUT, file), JSON.stringify(obj, null, 2));

  const riya = by("Riya Sharma");
  save("1-VALID-riya-sharma-btech.json", riya);
  save("2-VALID-omar-haddad-msc.json", by("Omar Haddad"));
  save("3-VALID-ana-lima-nursing-issued-before-suspension.json", by("Ana Lima"));
  save("4-REVOKED-karan-mehta.json", by("Karan Mehta"));
  save("5-REJECTED-ben-carter-issued-after-suspension.json", by("Ben Carter"));
  save("6-REJECTED-vikram-rao-diploma-mill.json", by("Vikram Rao"));

  const tampered = structuredClone(riya);
  tampered.credentialSubject.gpa = "9.95 / 10";
  save("7-TAMPERED-riya-sharma-gpa-edited.json", tampered);

  const shared = makePresentation(riya, ["name", "degree", "major", "graduationDate"]);
  save("8-VALID-riya-sharma-selective-disclosure.json", shared);

  save("9-NO-SEAL-alex-rivera-handmade.json", {
    "@context": ["https://www.w3.org/ns/credentials/v2"],
    type: ["VerifiableCredential"],
    issuer: { name: "Sample Tech Institute" },
    credentialSubject: { name: "Alex Rivera", degree: "Bachelor of Science", major: "Computer Science", gpa: "3.6 / 4.0" },
  });

  fs.writeFileSync(
    path.join(OUT, "sample-class.csv"),
    "name,email,degree,major,gpa,graduationDate,studentId,dateOfBirth\n" +
      "Aditi Rao,aditi.rao@example.com,Bachelor of Technology,Computer Science & Engineering,8.64 / 10,2026-12-20,REG-2022-1101,2004-01-09\n" +
      "Rahul Verma,rahul.verma@example.com,Bachelor of Technology,Electronics & Communication,7.92 / 10,2026-12-20,REG-2022-1102,2003-10-30\n" +
      '"Fernandes, Maria",maria.f@example.com,Bachelor of Technology,Mechanical Engineering,9.12 / 10,2026-12-20,REG-2022-1103,2004-06-17\n',
  );

  // Short encrypted links need the CredSeal server (it stores the ciphertext). Fall back to self-contained links.
  const lines = [];
  const server = await fetch("http://localhost:8787/api/health").then((r) => r.ok).catch(() => false);
  if (server) {
    const share = await sealToServer(shared);
    const claim = await sealToServer(by("Omar Haddad"));
    const verifyUrl = `${baseUrl}#/v/${share}`;
    lines.push(`VERIFY (employer view, Riya, GPA/DOB/ID hidden):\n${verifyUrl}\n`);
    lines.push(`CLAIM (student view, Omar receives his credential):\n${baseUrl}#/claim/${claim}\n`);
    lines.push(`VERIFY a revoked credential (Karan):\n${baseUrl}#/v/${await sealToServer(by("Karan Mehta"))}\n`);
    await QRCode.toFile(path.join(OUT, "qr-riya-verify.png"), verifyUrl, { width: 420, margin: 2 });
  }
  lines.push(`VERIFY (self-contained long link, works without the server):\n${baseUrl}#/verify?p=${await encodePayload(shared)}\n`);
  fs.writeFileSync(path.join(OUT, "links.txt"), lines.join("\n"));
  return OUT;
}

// Standalone: rebuild samples from the last seed
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const demo = JSON.parse(fs.readFileSync(path.resolve("web/public/demo-credentials.json"), "utf8"));
  console.log(`Samples written to ${await writeSamples(demo)}`);
}
