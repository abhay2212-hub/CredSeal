import { useCallback, useEffect, useRef, useState } from "react";
import { decodePayload } from "../lib/credseal.js";
import { fieldLabel } from "../lib/format.js";
import { useApp, explainError, NETWORKS } from "../lib/chain.js";
import { verifyCredential, VERDICTS } from "../lib/verify.js";
import { openSealed } from "../lib/ipfs.js";
import { Certificate, Explorer, Hash, Notice, Spinner } from "../components/ui.jsx";
import Scanner, { decodeQRFile } from "../components/Scanner.jsx";

function tamper(doc) {
  const d = structuredClone(doc);
  const keys = Object.keys(d.credentialSubject);
  const k = keys.find((x) => x === "gpa") || keys.find((x) => x !== "name") || keys[0];
  const val = d.credentialSubject[k];
  d.credentialSubject[k] = /\d/.test(val) ? val.replace(/\d+(\.\d+)?/, (m) => (m.includes(".") ? (parseFloat(m) + 1.1).toFixed(m.split(".")[1].length) : String(Number(m) + 1))) : `${val} (Hons)`;
  return { doc: d, key: k, from: val, to: d.credentialSubject[k] };
}

/** Extract a credential from anything a user might paste or scan. */
async function resolveInput(text) {
  const t = text.trim();
  if (t.startsWith("{")) return JSON.parse(t);
  const short = t.match(/#\/(?:v|claim)\/([A-Za-z0-9]+\.[A-Za-z0-9_-]+)/);
  if (short) return openSealed(short[1]);
  const inline = t.match(/[?&]p=([^&\s]+)/);
  if (inline) return decodePayload(inline[1]);
  throw new Error("Paste a CredSeal verification link, claim link, or credential JSON.");
}

export default function Verify({ params, path, arg }) {
  const { deployments, isDevChain, chainId } = useApp();
  const [doc, setDoc] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [samples, setSamples] = useState([]);
  const [paste, setPaste] = useState("");
  const [tamperInfo, setTamperInfo] = useState(null);
  const [scanning, setScanning] = useState(false);
  const fileRef = useRef();
  const photoRef = useRef();
  const resultRef = useRef();

  useEffect(() => {
    if (result || error) resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [result, error]);

  const verify = useCallback(
    async (d, info = null) => {
      setDoc(d);
      setTamperInfo(info);
      setResult(null);
      setError(null);
      setBusy(true);
      try {
        setResult(await verifyCredential(d, deployments));
      } catch (e) {
        setError(explainError(e));
      } finally {
        setBusy(false);
      }
    },
    [deployments],
  );

  const fromText = useCallback(
    async (text) => {
      setError(null);
      setBusy(true);
      try {
        await verify(await resolveInput(text));
      } catch (e) {
        setDoc(null);
        setError(e.message || "Could not read that.");
        setBusy(false);
      }
    },
    [verify],
  );

  useEffect(() => {
    if (path === "v" && arg) fromText(`#/v/${arg}`);
    else if (params?.get("p")) fromText(`?p=${params.get("p")}`);
    if (isDevChain && deployments["31337"])
      fetch("/demo-credentials.json", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : []))
        .then((all) => setSamples(all.filter((s) => s.proof?.registry?.toLowerCase() === deployments["31337"].registry.toLowerCase())))
        .catch(() => {});
  }, []); // eslint-disable-line

  const onScan = useCallback(
    (text) => {
      setScanning(false);
      fromText(text);
    },
    [fromText],
  );

  const verdict = result ? VERDICTS[result.verdictKey] : null;
  const highlight = result?.local?.fieldResults?.length ? Object.fromEntries(result.local.fieldResults.map((f) => [f.key, f.ok])) : undefined;
  const vChain = result?.chainId || doc?.proof?.chainId;

  return (
    <div className="page">
      <div className="page-head">
        <span className="eyebrow">Verifier · for employers, universities, licensing boards, embassies</span>
        <h1>Verify a credential</h1>
        <p className="lede">No account, no wallet, no fees. Every check runs against the public blockchain registry, so the institution doesn't need to be online, or even still exist.</p>
      </div>

      <div className="verify-input card">
        <div className="vi-col">
          <label htmlFor="paste" className="label">Paste a verification link or credential JSON</label>
          <textarea id="paste" rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="https://…/#/v/…   or   { &quot;@context&quot;: … }" />
          <div className="row">
            <button className="btn primary" disabled={!paste.trim() || busy} onClick={() => fromText(paste)}>Verify</button>
            <button className="btn" onClick={() => setScanning(true)}>Scan QR with camera</button>
            <button className="btn ghost" onClick={() => photoRef.current?.click()}>Scan from photo</button>
            <button className="btn ghost" onClick={() => fileRef.current?.click()}>Upload file</button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) fromText(await f.text()); }} />
            <input
              ref={photoRef}
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                const text = await decodeQRFile(f).catch(() => null);
                if (text) fromText(text);
                else setError("No QR code found in that image. Try a sharper, closer photo.");
              }}
            />
          </div>
          {scanning && <Scanner onResult={onScan} onClose={() => setScanning(false)} />}
        </div>
        {samples.length > 0 && (
          <div className="vi-col">
            <span className="label">Local test cases (dev chain only)</span>
            <div className="samples">
              {samples.map((s) => (
                <button key={s.id} className="sample" onClick={() => verify(Object.fromEntries(Object.entries(s).filter(([k]) => k !== "_demoNote")))}>
                  <strong>{s.credentialSubject.name}</strong>
                  <span>{s.issuer.name}</span>
                  <em>{s._demoNote}</em>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div ref={resultRef} className="anchor-target" />
      {busy && <p className="muted center"><Spinner /> Checking the registry…</p>}
      {error && !doc && <Notice kind="error">{error}</Notice>}

      {doc && (verdict || error) && (
        <div className={`result tone-${verdict?.tone || "bad"}`}>
          <div className="verdict">
            <div className={`stamp stamp-${verdict?.tone || "bad"}`} aria-hidden="true"><span>{verdict?.stamp || "ERROR"}</span></div>
            <div>
              <h2>{verdict?.title || VERDICTS.ERROR.title}</h2>
              <p>{error || verdict.sub}</p>
              {result && <p className="mono small muted">checked in {result.ms} ms{vChain && NETWORKS[vChain] ? ` · ${NETWORKS[vChain].name}` : ""} · read-only, no fees</p>}
              {tamperInfo && <p className="small">Simulated attack: changed <b>{fieldLabel(tamperInfo.key)}</b> from “{tamperInfo.from}” to “{tamperInfo.to}”.</p>}
            </div>
          </div>

          <div className="result-grid">
            <div>
              <Certificate doc={doc} hiddenCount={doc.proof?.hiddenFieldCount} highlight={highlight} unverified={verdict?.tone !== "ok"} />
              <div className="row mt">
                {!tamperInfo && result?.v && <button className="btn ghost" onClick={() => { const t = tamper(doc); verify(t.doc, t); }}>Simulate a forgery</button>}
                {tamperInfo && <button className="btn ghost" onClick={() => verify({ ...doc, credentialSubject: { ...doc.credentialSubject, [tamperInfo.key]: tamperInfo.from } })}>Restore original</button>}
              </div>
            </div>
            {result && (
              <div>
                <ol className="checks">
                  {result.steps.map((s, i) => (
                    <li key={i} className={`check check-${s.state}`} style={{ animationDelay: `${i * 80}ms` }}>
                      <span className="check-icon" aria-label={s.state}>{s.state === "ok" ? "✓" : s.state === "warn" ? "!" : "✕"}</span>
                      <div><strong>{s.label}</strong><p>{s.detail}</p></div>
                    </li>
                  ))}
                </ol>
                {result.v && (
                  <dl className="facts">
                    <div><dt>Issuer (on-chain)</dt><dd>{result.v.issuerName || "—"} <Explorer chainId={vChain} value={result.v.issuer} /></dd></div>
                    <div><dt>Batch root</dt><dd><Hash value={doc.proof.batchRoot} /></dd></div>
                    <div><dt>Credential leaf</dt><dd><Hash value={result.local.credentialLeaf} /></dd></div>
                    <div><dt>Registry</dt><dd><Explorer chainId={vChain} value={doc.proof.registry} /></dd></div>
                  </dl>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {!doc && !busy && !error && chainId && !deployments[chainId] && <p className="muted small center">Verification works for credentials from any supported network, whichever network is selected above.</p>}
    </div>
  );
}
