// Encrypted content-addressed storage.
// Everything personal is AES-256-GCM encrypted in the browser before it leaves the device.
// The key travels only inside the URL fragment (#/claim/<cid>.<key>) — never sent to any server.
// Storage goes through the CredSeal server (/api/ipfs → Pinata or server disk). If the app is hosted
// without the server, an in-browser store keeps things working on the same device.

const enc = new TextEncoder();
const dec = new TextDecoder();

export const b64url = {
  enc: (u8) => {
    let s = "";
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  dec: (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)),
};
const toB64 = (u8) => b64url.enc(u8);
const fromB64 = (s) => b64url.dec(s);

// ───────── storage backends ─────────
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
export async function cidOf(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return "b" + base32(new Uint8Array([0x01, 0x55, 0x12, 0x20, ...digest]));
}

let serverOk;
async function hasServer() {
  if (serverOk === undefined) serverOk = await fetch("/api/health").then((r) => r.ok).catch(() => false);
  return serverOk;
}

export async function storageMode() {
  if (!(await hasServer())) return "browser";
  const cfg = await fetch("/api/config").then((r) => r.json()).catch(() => ({}));
  return cfg.ipfs === "pinata" ? "pinata" : "server";
}

export async function putBytes(bytes) {
  if (await hasServer()) {
    const r = await fetch("/api/ipfs", { method: "POST", headers: { "content-type": "application/octet-stream" }, body: bytes });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error || `Upload failed (${r.status})`);
    return body.cid;
  }
  const cid = await cidOf(bytes);
  localStorage.setItem(`ipfs:${cid}`, toB64(bytes));
  return cid;
}

export async function getBytes(cid) {
  if (await hasServer()) {
    const r = await fetch(`/api/ipfs/${encodeURIComponent(cid)}`).catch(() => null);
    if (!r) throw new Error("Couldn't reach the CredSeal server. Check your internet connection and try again.");
    if (r.ok) return new Uint8Array(await r.arrayBuffer());
    if (r.status === 400) throw new Error(BROKEN_LINK);
    if (r.status !== 404) throw new Error(`The server couldn't load this item right now (error ${r.status}). Try again in a moment.`);
  }
  const s = localStorage.getItem(`ipfs:${cid}`);
  if (!s) throw new Error("Nothing is stored under this link. It may be incomplete (cut off when copied), or it was created on a different CredSeal site — ask the sender to share it again.");
  return fromB64(s);
}

// ───────── random-key encryption (links) ─────────
export async function sealJSON(obj) {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(obj))));
  const bytes = enc.encode(JSON.stringify({ v: 2, alg: "A256GCM", iv: toB64(iv), ct: toB64(ct) }));
  const cid = await putBytes(bytes);
  return { cid, key: toB64(raw), token: `${cid}.${toB64(raw)}` };
}

const BROKEN_LINK = "This link is broken or incomplete — part of it was probably cut off when it was copied. Ask the sender to share it again.";

export async function openSealed(token) {
  const [cid, k] = String(token).split(".");
  if (!cid || !k || !/^[A-Za-z0-9]{40,100}$/.test(cid) || !/^[A-Za-z0-9_-]{43}$/.test(k)) throw new Error(BROKEN_LINK);
  const env = JSON.parse(dec.decode(await getBytes(cid)));
  const key = await crypto.subtle.importKey("raw", fromB64(k), "AES-GCM", false, ["decrypt"]);
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(env.iv) }, key, fromB64(env.ct));
    return JSON.parse(dec.decode(pt));
  } catch {
    throw new Error("This link's key doesn't open the stored data — the link was probably cut off when copied.");
  }
}

const base = () => `${window.location.origin}${window.location.pathname}`;
export const claimLink = (token) => `${base()}#/claim/${token}`;
export const verifyLink = (token) => `${base()}#/v/${token}`;

// ───────── passphrase encryption (holder backups) ─────────
async function deriveKey(passphrase, salt) {
  const baseKey = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" }, baseKey, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function backupJSON(obj, passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(obj))));
  const bytes = enc.encode(JSON.stringify({ v: 1, alg: "PBKDF2-SHA256-310k/A256GCM", salt: toB64(salt), iv: toB64(iv), ct: toB64(ct) }));
  return { cid: await putBytes(bytes), size: bytes.length };
}

export async function restoreJSON(cid, passphrase) {
  const env = JSON.parse(dec.decode(await getBytes(cid.trim())));
  const key = await deriveKey(passphrase.trim(), fromB64(env.salt));
  try {
    return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(env.iv) }, key, fromB64(env.ct))));
  } catch {
    throw new Error("Wrong recovery phrase.");
  }
}

/** Public (unencrypted) institution profile — only non-personal, public information. */
export async function putProfile(profile) {
  return putBytes(enc.encode(JSON.stringify({ type: "CredSealIssuerProfile", ...profile })));
}
export async function getProfile(cid) {
  return JSON.parse(dec.decode(await getBytes(cid.replace(/^ipfs:\/\//, ""))));
}

const WORDS = "amber anchor arrow aspen atlas basil beacon birch blossom bridge cedar cinder clover comet coral crane delta dune ember falcon fern fjord flint forest garnet glacier harbor hazel heron indigo iris island jade juniper kestrel lagoon lantern lotus maple meadow mesa monsoon nectar nova oasis olive onyx orbit orchid pebble pine plume prairie quartz quill raven reef river saffron sage sierra slate sparrow spruce summit tide timber topaz tundra valley velvet willow zephyr".split(" ");
export function makeRecoveryPhrase(n = 8) {
  const r = crypto.getRandomValues(new Uint32Array(n));
  return Array.from(r, (x) => WORDS[x % WORDS.length]).join("-");
}
