import { useEffect, useMemo, useRef, useState } from "react";
import { makePresentation, encodePayload } from "../lib/credseal.js";
import { useStored, WALLET_KEY, addToWallet } from "../lib/store.js";
import { sealJSON, verifyLink, backupJSON, restoreJSON, makeRecoveryPhrase, storageMode } from "../lib/ipfs.js";
import { fieldLabel } from "../lib/format.js";
import { useApp } from "../lib/chain.js";
import { verifyCredential, VERDICTS } from "../lib/verify.js";
import { Certificate, Chip, Notice, QR, Section, Spinner } from "../components/ui.jsx";

const PRIVATE_BY_DEFAULT = new Set(["gpa", "dateOfBirth", "studentId"]);

function download(name, obj) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Share({ doc }) {
  const keys = Object.keys(doc.credentialSubject);
  const [chosen, setChosen] = useState(() => new Set(keys.filter((k) => !PRIVATE_BY_DEFAULT.has(k))));
  const [link, setLink] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState(null);

  const toggle = (k) => {
    const n = new Set(chosen);
    n.has(k) ? n.delete(k) : n.add(k);
    setChosen(n);
    setLink(null);
  };

  async function create() {
    setBusy(true);
    setErr(null);
    const pres = makePresentation(doc, [...chosen]);
    try {
      setLink(verifyLink((await sealJSON(pres)).token));
    } catch (e) {
      // storage unavailable: fall back to a self-contained (long) link
      setErr(`Short link unavailable (${e.message}). Using a self-contained link instead.`);
      setLink(`${window.location.origin}${window.location.pathname}#/verify?p=${await encodePayload(pres)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="share card">
      <h3>Share with an employer</h3>
      <p className="muted small">Choose exactly what they see. Hidden fields stay private, and each one is sealed with its own random salt so it can't be guessed.</p>
      <ul className="disclose">
        {keys.map((k) => (
          <li key={k}>
            <label className={chosen.has(k) ? "on" : ""}>
              <input type="checkbox" checked={chosen.has(k)} onChange={() => toggle(k)} />
              <span className="dk">{fieldLabel(k)}</span>
              <span className="dv">{chosen.has(k) ? doc.credentialSubject[k] : "•••••• hidden"}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="row">
        <button className="btn primary" disabled={!chosen.size || busy} onClick={create}>{busy ? <Spinner /> : null} Create verification link</button>
        <span className="muted small">Sharing {chosen.size} of {keys.length} fields</span>
      </div>
      {err && <Notice kind="warn">{err}</Notice>}
      {link && (
        <div className="share-out">
          <QR text={link} size={200} />
          <div className="share-actions">
            <code className="linkbox">{link}</code>
            <div className="row">
              <button className="btn" onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copied" : "Copy link"}</button>
              <a className="btn ghost" href={link} target="_blank" rel="noreferrer">Open as employer ↗</a>
            </div>
            <p className="muted small">Paste it into a job application, email or LinkedIn. The shared details are encrypted in storage, and only someone with this exact link can read them.</p>
          </div>
        </div>
      )}
    </div>
  );
}

function Backup({ wallet, onRestore }) {
  const [phrase, setPhrase] = useState("");
  const [cid, setCid] = useState("");
  const [out, setOut] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState(null);
  useEffect(() => { storageMode().then(setMode); }, []);

  async function backup() {
    setBusy(true);
    setMsg(null);
    try {
      const p = makeRecoveryPhrase();
      const res = await backupJSON({ v: 1, createdAt: new Date().toISOString(), credentials: wallet }, p);
      setOut({ ...res, phrase: p });
    } catch (e) {
      setMsg({ kind: "error", text: e.message });
    } finally {
      setBusy(false);
    }
  }
  async function restore() {
    setBusy(true);
    setMsg(null);
    try {
      const data = await restoreJSON(cid, phrase);
      const n = onRestore(data.credentials || []);
      setMsg({ kind: "ok", text: `Restored ${data.credentials.length} credential(s), ${n} new.` });
    } catch (e) {
      setMsg({ kind: "error", text: e.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid2">
      <div className="card">
        <h3>Back up</h3>
        <p className="muted small">If you lose your phone, change laptops, or your university closes, your credentials survive. They are encrypted on this device first, then stored{mode === "pinata" ? " on public IPFS" : mode === "server" ? " on the CredSeal server (IPFS-addressed)" : " in this browser"}. Only your recovery phrase can open them.</p>
        <button className="btn primary" disabled={!wallet.length || busy} onClick={backup}>Back up {wallet.length} credential{wallet.length === 1 ? "" : "s"}</button>
        {out && (
          <div className="recovery">
            <span className="eyebrow">Recovery card · write this down or print it</span>
            <dl>
              <dt>Backup ID</dt><dd className="mono break">{out.cid}</dd>
              <dt>Phrase</dt><dd className="mono">{out.phrase}</dd>
            </dl>
            <button className="link small" onClick={() => window.print()}>Print recovery card</button>
          </div>
        )}
      </div>
      <div className="card">
        <h3>Restore</h3>
        <label className="label" htmlFor="cid">Backup ID</label>
        <input id="cid" value={cid} onChange={(e) => setCid(e.target.value)} placeholder="bafkrei…" />
        <label className="label" htmlFor="phrase">Recovery phrase</label>
        <input id="phrase" value={phrase} onChange={(e) => setPhrase(e.target.value)} placeholder="word-word-word-…" />
        <button className="btn" disabled={!cid || !phrase || busy} onClick={restore}>Restore</button>
        {msg && <Notice kind={msg.kind === "ok" ? "ok" : "error"}>{msg.text}</Notice>}
      </div>
    </div>
  );
}

function useStatuses(wallet) {
  const { deployments } = useApp();
  const [map, setMap] = useState({});
  useEffect(() => {
    let live = true;
    (async () => {
      for (const d of wallet) {
        try {
          const r = await verifyCredential(d, deployments);
          if (live) setMap((m) => ({ ...m, [d.id]: r.verdictKey }));
        } catch {
          if (live) setMap((m) => ({ ...m, [d.id]: "ERROR" }));
        }
      }
    })();
    return () => { live = false; };
  }, [wallet, deployments]);
  return map;
}

export default function Wallet() {
  const [wallet, setWallet] = useStored(WALLET_KEY, []);
  const [selId, setSelId] = useState(null);
  const [msg, setMsg] = useState(null);
  const [confirmRemove, setConfirmRemove] = useState(null);
  const fileRef = useRef();
  const statuses = useStatuses(wallet);
  const selected = useMemo(() => wallet.find((d) => d.id === selId) || wallet[0], [wallet, selId]);
  const { isDevChain } = useApp();
  const [confirmStale, setConfirmStale] = useState(false);
  const stale = wallet.filter((d) => ["UNKNOWN_BATCH", "UNTRUSTED_REGISTRY", "UNSUPPORTED_NETWORK"].includes(statuses[d.id]));

  return (
    <div className="page">
      <div className="page-head">
        <span className="eyebrow">My credentials · for graduates</span>
        <h1>Your credentials, in your hands</h1>
        <p className="lede">Stored only on this device. Nothing about you is on the blockchain, only an anonymous fingerprint of your graduating class.</p>
      </div>

      <div className="row">
        <button className="btn ghost" onClick={() => fileRef.current?.click()}>Import credential file</button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          try {
            const d = JSON.parse(await f.text());
            setMsg(addToWallet(Array.isArray(d) ? d : [d]) ? "Imported." : "Already in your wallet.");
          } catch {
            setMsg("That file isn't a credential.");
          }
        }} />
      </div>
      {msg && <Notice kind="info">{msg}</Notice>}
      {stale.length > 0 && (
        <div className="notice notice-warn stale">
          <span>
            {stale.length} credential{stale.length > 1 ? "s" : ""} on this device {stale.length > 1 ? "don't" : "doesn't"} match any record on the official registry.{" "}
            {isDevChain ? "On the local development chain this is expected after a restart: the chain starts empty again." : "They may come from a different CredSeal deployment, or be forged."}
          </span>
          {confirmStale ? (
            <span className="row tight-gap">
              <button className="btn danger small-btn" onClick={() => { const ids = new Set(stale.map((d) => d.id)); setWallet((w) => w.filter((d) => !ids.has(d.id))); setConfirmStale(false); }}>Confirm remove {stale.length}</button>
              <button className="btn ghost small-btn" onClick={() => setConfirmStale(false)}>Cancel</button>
            </span>
          ) : (
            <button className="btn ghost small-btn" onClick={() => setConfirmStale(true)}>Remove from this device</button>
          )}
        </div>
      )}

      {wallet.length === 0 ? (
        <div className="empty card">
          <p>No credentials on this device yet.</p>
          <p className="muted small">Open the claim link your institution emailed you, import a credential file, or restore a backup below.</p>
        </div>
      ) : (
        <>
          <div className="shelf" role="list">
            {wallet.map((d) => {
              const v = statuses[d.id];
              const tone = v ? VERDICTS[v]?.tone : null;
              return (
                <button key={d.id} role="listitem" className={`shelf-item ${selected?.id === d.id ? "on" : ""}`} onClick={() => setSelId(d.id)}>
                  <Certificate doc={d} compact />
                  <span className="shelf-status">{v ? <Chip kind={tone === "ok" ? "ok" : "bad"}>{VERDICTS[v]?.title || v}</Chip> : <Chip kind="neutral">checking…</Chip>}</span>
                </button>
              );
            })}
          </div>
          {selected && (
            <div className="grid2 mt">
              <div>
                <Certificate doc={selected} />
                <div className="row mt">
                  <button className="btn ghost" onClick={() => { localStorage.setItem("credseal:print", JSON.stringify([selected])); window.open(`${window.location.pathname}#/print`, "_blank"); }}>Print / PDF with QR</button>
                  <button className="btn ghost" onClick={() => download(`${selected.credentialSubject.name || "credential"}.json`, selected)}>Download file</button>
                  {confirmRemove === selected.id ? (
                    <>
                      <button className="btn danger" onClick={() => { setWallet((w) => w.filter((x) => x.id !== selected.id)); setConfirmRemove(null); }}>Confirm remove from this device</button>
                      <button className="btn ghost" onClick={() => setConfirmRemove(null)}>Cancel</button>
                    </>
                  ) : (
                    <button className="btn ghost danger" onClick={() => setConfirmRemove(selected.id)}>Remove</button>
                  )}
                </div>
              </div>
              <Share key={selected.id} doc={selected} />
            </div>
          )}
        </>
      )}

      <Section eyebrow="Never lose a degree again" title="Back up & restore">
        <Backup wallet={wallet} onRestore={(docs) => addToWallet(docs)} />
      </Section>
    </div>
  );
}
