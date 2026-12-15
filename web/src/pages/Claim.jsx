import { useEffect, useState } from "react";
import { useApp } from "../lib/chain.js";
import { openSealed } from "../lib/ipfs.js";
import { verifyCredential, VERDICTS } from "../lib/verify.js";
import { addToWallet, read, WALLET_KEY } from "../lib/store.js";
import { Certificate, Notice, Spinner } from "../components/ui.jsx";

export default function Claim({ arg }) {
  const { deployments } = useApp();
  const [doc, setDoc] = useState(null);
  const [check, setCheck] = useState(null);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const d = await openSealed(arg);
        setDoc(d);
        setSaved(read(WALLET_KEY, []).some((x) => x.id === d.id));
        setCheck(await verifyCredential(d, deployments));
      } catch (e) {
        setError(e.message);
      }
    })();
  }, [arg, deployments]);

  const verdict = check ? VERDICTS[check.verdictKey] : null;

  return (
    <div className="page narrow-page">
      <div className="page-head">
        <span className="eyebrow">Claim your credential</span>
        <h1>{doc ? `${doc.credentialSubject?.name || "Your"}'s credential` : "Opening your credential…"}</h1>
        <p className="lede">This private link was sent to you by your institution. Save the credential to this device. Then you control who sees it, and which details they see.</p>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {!doc && !error && <p className="muted"><Spinner /> Decrypting…</p>}
      {doc && (
        <>
          <div className={`claim-status tone-${verdict?.tone || "neutral"}`}>
            {!check ? <><Spinner /> Checking it against the blockchain registry…</> : <><b>{verdict.title}.</b> {verdict.tone === "ok" ? `Anchored by ${check.v.issuerName}.` : verdict.sub}</>}
          </div>
          <Certificate doc={doc} unverified={verdict && verdict.tone !== "ok"} />
          <div className="row mt">
            {saved ? (
              <a className="btn primary" href="#/wallet">✓ Saved — open my credentials</a>
            ) : (
              <button className="btn primary" onClick={() => { addToWallet([doc]); setSaved(true); }}>Save to my credentials</button>
            )}
            <button className="btn ghost" onClick={() => {
              const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" }));
              Object.assign(document.createElement("a"), { href: url, download: `${doc.credentialSubject?.name || "credential"}.json` }).click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}>Download file</button>
          </div>
          <Notice kind="info">Your credentials are stored in this browser. After saving, open <b>My credentials → Back up</b> to create an encrypted backup with a recovery phrase, so you can restore them on a new phone or laptop.</Notice>
        </>
      )}
    </div>
  );
}
