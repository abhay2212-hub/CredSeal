// CredSeal server: hosts the web app and provides the few things a browser can't do alone.
//   /api/config        which features are enabled
//   /api/deployments   registry address per chain (admin-signed registration, verified on-chain)
//   /api/ipfs          pin encrypted credential envelopes / public issuer profiles (Pinata or local disk)
//   /api/mail          email claim links — only for requests signed by an accredited institution or its staff
//
// The server never sees a credential in plaintext: claim/share payloads are AES-GCM encrypted in the
// browser and the key travels only in the URL fragment (#...), which browsers never send to servers.
import express from "express";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import nodemailer from "nodemailer";
import { Contract, JsonRpcProvider, verifyMessage, keccak256, toUtf8Bytes, isAddress, ZeroHash } from "ethers";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NETS = JSON.parse(fs.readFileSync(path.join(ROOT, "web/src/config/networks.json"), "utf8"));
const ABI = JSON.parse(fs.readFileSync(path.join(ROOT, "web/src/contracts/CredentialRegistry.json"), "utf8")).abi;

const PORT = Number(process.env.PORT || 8787);
const DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, "data"));
const PUBLIC_URL = (process.env.PUBLIC_URL || "").replace(/\/$/, "");
const PINATA_JWT = process.env.PINATA_JWT || "";
const IPFS_GATEWAY = process.env.IPFS_GATEWAY || (PINATA_JWT ? "https://gateway.pinata.cloud/ipfs/" : "https://ipfs.io/ipfs/");
const SMTP_URL = process.env.SMTP_URL || "";
const MAIL_FROM = process.env.MAIL_FROM || "CredSeal <no-reply@credseal.local>";
const SITE_ADMINS = (process.env.SITE_ADMINS || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
const ENABLE_DEV_CHAIN = process.env.NODE_ENV !== "production" || process.env.ENABLE_DEV_CHAIN === "1";

fs.mkdirSync(path.join(DATA, "ipfs"), { recursive: true });
fs.mkdirSync(path.join(DATA, "outbox"), { recursive: true });

// ───────────── chain helpers ─────────────
const providers = new Map();
function provider(chainId) {
  const id = String(chainId);
  if (!NETS[id] || (NETS[id].dev && !ENABLE_DEV_CHAIN)) throw httpError(400, `Unsupported chain ${id}`);
  if (!providers.has(id)) providers.set(id, new JsonRpcProvider(process.env[`RPC_${id}`] || NETS[id].rpc, Number(id), { staticNetwork: true }));
  return providers.get(id);
}

const DEPLOY_FILE = path.join(DATA, "deployments.json");
function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}
function deployments() {
  const fromStatic = readJSON(path.join(ROOT, "web/public/deployments.json"), {});
  const fromData = readJSON(DEPLOY_FILE, {});
  const all = { ...fromStatic, ...fromData };
  if (!ENABLE_DEV_CHAIN) delete all["31337"];
  return all;
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

// ───────────── tiny rate limiter ─────────────
const buckets = new Map();
function limit(key, max, windowMs) {
  const now = Date.now();
  const b = buckets.get(key) || { n: 0, reset: now + windowMs };
  if (now > b.reset) Object.assign(b, { n: 0, reset: now + windowMs });
  b.n += 1;
  buckets.set(key, b);
  if (b.n > max) throw httpError(429, "Too many requests — slow down.");
}

// ───────────── IPFS ─────────────
const B32 = "abcdefghijklmnopqrstuvwxyz234567";
function base32(bytes) {
  let bits = 0, value = 0, out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
const rawCid = (buf) => "b" + base32(Buffer.concat([Buffer.from([0x01, 0x55, 0x12, 0x20]), crypto.createHash("sha256").update(buf).digest()]));
const CID_RE = /^[a-zA-Z0-9]{40,100}$/;

function validateUpload(buf) {
  let obj;
  try {
    obj = JSON.parse(buf.toString("utf8"));
  } catch {
    throw httpError(400, "Only JSON payloads are accepted.");
  }
  const keys = Object.keys(obj || {});
  const isEnvelope = typeof obj?.ct === "string" && typeof obj?.iv === "string" && keys.every((k) => ["v", "alg", "iv", "ct", "salt"].includes(k));
  const isProfile = obj?.type === "CredSealIssuerProfile" && buf.length <= 32 * 1024;
  if (!isEnvelope && !isProfile) throw httpError(400, "Only encrypted envelopes or institution profiles can be stored. Plaintext personal data is refused.");
}

async function pinToPinata(buf) {
  const fd = new FormData();
  fd.append("file", new Blob([buf], { type: "application/json" }), "credseal.json");
  fd.append("network", "public");
  const r = await fetch("https://uploads.pinata.cloud/v3/files", { method: "POST", headers: { Authorization: `Bearer ${PINATA_JWT}` }, body: fd });
  if (!r.ok) throw httpError(502, `Pinata rejected the upload (${r.status}).`);
  return (await r.json()).data.cid;
}

// ───────────── email ─────────────
const mailer = SMTP_URL ? nodemailer.createTransport(SMTP_URL) : nodemailer.createTransport({ jsonTransport: true });
const MAIL_MODE = SMTP_URL ? "smtp" : "outbox";
const seenSignatures = new Map();
const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

export function mailMessage({ chainId, registry, issuer, items, issuedAt }) {
  const digest = keccak256(toUtf8Bytes(JSON.stringify(items)));
  return `CredSeal: send ${items.length} claim email(s)\nchain: ${chainId}\nregistry: ${registry}\ninstitution: ${issuer}\ncontent: ${digest}\ntime: ${issuedAt}`;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ───────────── app ─────────────
const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  next();
});

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.get("/api/config", (_req, res) =>
  res.json({
    ipfs: PINATA_JWT ? "pinata" : "server",
    email: MAIL_MODE,
    publicUrl: PUBLIC_URL || null,
    devChain: ENABLE_DEV_CHAIN,
  }),
);

app.get("/api/deployments", (_req, res) => res.json(deployments()));

app.post(
  "/api/deployments",
  express.json({ limit: "8kb" }),
  wrap(async (req, res) => {
    limit(`dep:${req.ip}`, 20, 3600_000);
    const { chainId, registry, signature, block } = req.body || {};
    if (!isAddress(registry)) throw httpError(400, "Invalid registry address");
    const p = provider(chainId);
    const message = `CredSeal: use registry ${registry} on chain ${chainId}`;
    let signer;
    try {
      signer = verifyMessage(message, signature);
    } catch {
      throw httpError(400, "Bad signature");
    }
    if ((await p.getCode(registry)) === "0x") throw httpError(400, "No contract at that address on this chain.");
    const reg = new Contract(registry, ABI, p);
    let isAdmin;
    try {
      isAdmin = await reg.hasRole(ZeroHash, signer);
      await reg.issuerCount();
    } catch {
      throw httpError(400, "That contract is not a CredSeal registry.");
    }
    if (!isAdmin) throw httpError(403, "Only the registry's admin can register it.");
    // Anti-hijack: anyone can deploy a look-alike registry and be its admin. So once a chain has an
    // official registry, only the admin of the CURRENT official registry may replace it. The very first
    // registration can be restricted to SITE_ADMINS (comma-separated addresses) — set this in production.
    const current = deployments()[String(chainId)];
    if (current && current.registry.toLowerCase() !== registry.toLowerCase()) {
      const curAdmin = await new Contract(current.registry, ABI, p).hasRole(ZeroHash, signer).catch(() => false);
      if (!curAdmin) throw httpError(403, "This network already has an official registry. Only its admin can replace it.");
    } else if (!current && SITE_ADMINS.length && !SITE_ADMINS.includes(signer.toLowerCase())) {
      throw httpError(403, "Only this site's operators (SITE_ADMINS) can set the first registry.");
    }
    const all = readJSON(DEPLOY_FILE, {});
    all[String(chainId)] = { registry, admin: signer, deployedAt: new Date().toISOString(), ...(Number.isInteger(block) && block > 0 ? { block } : {}) };
    fs.writeFileSync(DEPLOY_FILE, JSON.stringify(all, null, 2));
    res.json({ ok: true, deployments: deployments() });
  }),
);

app.post(
  "/api/ipfs",
  express.raw({ type: () => true, limit: "512kb" }),
  wrap(async (req, res) => {
    limit(`ipfs:${req.ip}`, 300, 600_000);
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!buf.length) throw httpError(400, "Empty upload");
    validateUpload(buf);
    const cid = PINATA_JWT ? await pinToPinata(buf) : rawCid(buf);
    fs.writeFileSync(path.join(DATA, "ipfs", cid), buf);
    res.json({ cid, pinned: PINATA_JWT ? "pinata" : "server" });
  }),
);

app.get(
  "/api/ipfs/:cid",
  wrap(async (req, res) => {
    const { cid } = req.params;
    if (!CID_RE.test(cid)) throw httpError(400, "Bad CID");
    const file = path.join(DATA, "ipfs", cid);
    if (!fs.existsSync(file)) {
      const ctrl = AbortSignal.timeout(15000);
      const r = await fetch(`${IPFS_GATEWAY}${cid}`, { signal: ctrl }).catch(() => null);
      if (!r || !r.ok) throw httpError(404, "Not found on IPFS");
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 1024 * 1024) throw httpError(413, "Too large");
      fs.writeFileSync(file, buf);
    }
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.type("application/json").send(fs.readFileSync(file));
  }),
);

app.post(
  "/api/mail",
  express.json({ limit: "512kb" }),
  wrap(async (req, res) => {
    limit(`mail:${req.ip}`, 30, 3600_000);
    const { chainId, registry, issuer, items, issuedAt, signature } = req.body || {};
    if (!Array.isArray(items) || !items.length || items.length > 500) throw httpError(400, "Send between 1 and 500 emails per request.");
    if (Math.abs(Date.now() - Number(issuedAt)) > 10 * 60_000) throw httpError(400, "Request expired — sign again.");
    const dep = deployments()[String(chainId)];
    if (!dep || dep.registry.toLowerCase() !== String(registry).toLowerCase()) throw httpError(400, "Unknown registry for this chain.");
    if (seenSignatures.has(signature)) throw httpError(409, "This request was already sent.");

    let signer;
    try {
      signer = verifyMessage(mailMessage({ chainId, registry, issuer, items, issuedAt }), signature);
    } catch {
      throw httpError(400, "Bad signature");
    }
    const reg = new Contract(registry, ABI, provider(chainId));
    const allowed = signer.toLowerCase() === String(issuer).toLowerCase() || (await reg.isOperator(issuer, signer));
    if (!allowed) throw httpError(403, "Signer is not this institution or one of its registered staff wallets.");
    if (!(await reg.isAccredited(issuer))) throw httpError(403, "Only currently accredited institutions can send claim emails.");
    const info = await reg.getIssuer(issuer);
    limit(`mailq:${String(issuer).toLowerCase()}`, 2000, 24 * 3600_000);

    for (const it of items) {
      if (!EMAIL_RE.test(String(it.email || ""))) throw httpError(400, `Invalid email: ${it.email}`);
      if (!/#\/claim\/[A-Za-z0-9]+\.[A-Za-z0-9_-]+$/.test(String(it.link || ""))) throw httpError(400, "Claim links must be CredSeal claim links.");
      if (PUBLIC_URL && !String(it.link).startsWith(PUBLIC_URL)) throw httpError(400, `Claim links must point to ${PUBLIC_URL}`);
    }
    seenSignatures.set(signature, Date.now());
    for (const [k, t] of seenSignatures) if (Date.now() - t > 20 * 60_000) seenSignatures.delete(k);

    const sent = [];
    const failed = [];
    for (const it of items) {
      const subject = `Your ${it.title || "credential"} from ${info.name} is ready`;
      const text = `Hello ${it.name || ""},\n\n${info.name} has issued you a digital credential: ${it.title || "credential"}.\n\nClaim it here (this link is private — it contains the key that unlocks your credential):\n${it.link}\n\nOnce claimed, it lives in your browser wallet. You choose which details to share with employers, and they can verify it instantly against the public blockchain registry.\n\n— Sent via CredSeal on behalf of ${info.name}`;
      const html = `<div style="font-family:Georgia,serif;max-width:560px;margin:auto;padding:24px;border:1px solid #ddd3bf;background:#fffdf8">
<p style="font:600 12px monospace;letter-spacing:.1em;color:#b4381f;text-transform:uppercase">${esc(info.name)}</p>
<h2 style="margin:0 0 12px">Your ${esc(it.title || "credential")} is ready</h2>
<p>Hello ${esc(it.name || "")}, your institution has issued you a tamper-proof digital credential.</p>
<p><a href="${esc(it.link)}" style="display:inline-block;background:#b4381f;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-family:sans-serif;font-weight:600">Claim my credential</a></p>
<p style="font-size:13px;color:#555">This link is private: it carries the key that unlocks your credential. Don't forward it. After claiming, you decide which details employers see.</p></div>`;
      try {
        const out = await mailer.sendMail({ from: MAIL_FROM, to: it.email, subject, text, html });
        if (MAIL_MODE === "outbox") fs.writeFileSync(path.join(DATA, "outbox", `${Date.now()}-${crypto.randomUUID()}.json`), out.message);
        sent.push(it.email);
      } catch (e) {
        failed.push({ email: it.email, error: e.message });
      }
    }
    res.json({ mode: MAIL_MODE, sent: sent.length, failed });
  }),
);

// Dev-only outbox viewer (emails are written here when no SMTP server is configured)
app.get("/api/outbox", (_req, res) => {
  if (MAIL_MODE !== "outbox" || process.env.NODE_ENV === "production") return res.status(404).end();
  const dir = path.join(DATA, "outbox");
  const files = fs.readdirSync(dir).sort().reverse().slice(0, 50);
  res.json(files.map((f) => {
    const m = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    return { to: m.to?.[0]?.address || m.to, subject: m.subject, text: m.text };
  }));
});

app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));

// Static web app (after `npm run build`)
const DIST = path.join(ROOT, "web/dist");
const SERVE_WEB = process.env.CREDSEAL_DEV !== "1"; // under `npm run dev`, Vite serves the web app instead
if (SERVE_WEB) {
  app.use(express.static(DIST, { index: false, maxAge: "1h" }));
  app.get("*", (_req, res) => {
    const index = path.join(DIST, "index.html");
    if (!fs.existsSync(index)) return res.status(503).type("text").send("Web app not built. Run `npm run build`.");
    res.sendFile(index);
  });
} else {
  app.get("/", (_req, res) => res.type("text").send("CredSeal API. In development the web app runs at http://localhost:5173"));
}

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  const status = err.status || (err.type === "entity.too.large" ? 413 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? "Server error" : err.message });
});

app.listen(PORT, () => {
  console.log(`CredSeal server on http://localhost:${PORT}  ·  IPFS: ${PINATA_JWT ? "Pinata" : "server disk"}  ·  email: ${MAIL_MODE}${SERVE_WEB ? "  ·  serving web/dist" : ""}`);
});
