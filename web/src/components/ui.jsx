import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { fieldLabel } from "../lib/format.js";
import { NETWORKS, DEV_ACCOUNTS, devWallet, short, explorerLink, useApp, useRoles, explainError } from "../lib/chain.js";


export function Hash({ value, n = 10 }) {
  const [copied, setCopied] = useState(false);
  if (!value) return <span className="mono muted">—</span>;
  return (
    <button
      type="button"
      className="hash"
      title={`${value} — click to copy`}
      onClick={() => {
        navigator.clipboard?.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
    >
      {copied ? "copied" : short(value, n)}
    </button>
  );
}

export function Chip({ kind = "neutral", children }) {
  return <span className={`chip chip-${kind}`}>{children}</span>;
}

export function Notice({ kind = "info", children }) {
  if (!children) return null;
  return <div className={`notice notice-${kind}`} role={kind === "error" ? "alert" : "status"}>{children}</div>;
}

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

export function QR({ text, size = 240 }) {
  const [src, setSrc] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(text, { errorCorrectionLevel: "L", margin: 1, width: size, color: { dark: "#16181f", light: "#fffdf8" } })
      .then((u) => live && (setSrc(u), setErr(null)))
      .catch(() => live && setErr("Too much data for one QR code — share the link instead, or disclose fewer fields."));
    return () => {
      live = false;
    };
  }, [text, size]);
  if (err) return <p className="muted small">{err}</p>;
  return src ? <img className="qr" src={src} width={size} height={size} alt="QR code for the verification link" /> : <div className="qr qr-empty" style={{ width: size, height: size }} />;
}

export function Explorer({ chainId, kind = "address", value, children }) {
  const href = explorerLink(chainId, kind, value);
  if (!href) return children || <Hash value={value} />;
  return (
    <a className="ext" href={href} target="_blank" rel="noreferrer" title="Open in block explorer">
      {children || short(value, 8)} ↗
    </a>
  );
}

export function RoleChips({ roles }) {
  if (!roles || roles.error) return null;
  const chips = [];
  if (roles.admin) chips.push(<Chip key="a" kind="neutral">Registry admin</Chip>);
  if (roles.accreditor) chips.push(<Chip key="c" kind="neutral">Accreditation body</Chip>);
  if (roles.status.key !== "unknown") chips.push(<Chip key="s" kind={roles.status.key === "accredited" ? "ok" : roles.status.key === "suspended" ? "warn" : "bad"}>{roles.issuer.name ? `${roles.issuer.name}: ` : ""}{roles.status.label}</Chip>);
  return <span className="row tight-gap">{chips}</span>;
}

export function NetworkSelect() {
  const { chainId, setChainId, deployments, server } = useApp();
  return (
    <select className="netsel" aria-label="Blockchain network" value={chainId || ""} onChange={(e) => setChainId(e.target.value)}>
      {Object.entries(NETWORKS)
        .filter(([id, n]) => !n.dev || server?.devChain || deployments[id])
        .map(([id, n]) => (
          <option key={id} value={id}>
            {n.short}
            {deployments[id] ? "" : " · not deployed"}
          </option>
        ))}
    </select>
  );
}

export function WalletButton() {
  const { isDevChain, dev, chooseDev, wallet, connect, chainId, account } = useApp();
  const [err, setErr] = useState(null);
  if (isDevChain) {
    return (
      <select className="netsel" aria-label="Development account" value={dev === null ? "wallet" : dev} onChange={(e) => chooseDev(e.target.value === "wallet" ? null : Number(e.target.value))}>
        {DEV_ACCOUNTS.map((a) => (
          <option key={a.index} value={a.index}>
            {a.label} · {short(devWallet(a.index).address, 5)}
          </option>
        ))}
        <option value="wallet">Browser wallet{wallet.address ? ` · ${short(wallet.address, 5)}` : ""}</option>
      </select>
    );
  }
  if (!account)
    return (
      <span className="row tight-gap">
        <button className="btn small-btn primary" onClick={() => connect().catch((e) => setErr(explainError(e)))}>
          Connect wallet
        </button>
        {err && (
          <div className="toast" role="alert">
            {window.ethereum ? <span>{err}</span> : (
              <span>
                No browser wallet found. To issue or accredit you need one; to verify or hold credentials you don't.{" "}
                <a href="https://metamask.io/download/" target="_blank" rel="noreferrer">Install MetaMask ↗</a>
              </span>
            )}
            <button className="link" aria-label="Dismiss" onClick={() => setErr(null)}>✕</button>
          </div>
        )}
      </span>
    );
  const wrong = wallet.chainId && wallet.chainId !== String(chainId);
  return (
    <span className={`acct ${wrong ? "acct-warn" : ""}`} title={wrong ? `Your wallet is on chain ${wallet.chainId}. It will be asked to switch when you sign.` : account}>
      <i /> {short(account, 5)}
      {wrong && " · other network"}
    </span>
  );
}

/** Shows who you are on this registry, and how to fix it if you can't act. */
export function WhoAmI({ need }) {
  const { account, registry, network } = useApp();
  const [roles] = useRoles(account);
  if (!registry) return <Notice kind="warn">CredSeal isn't deployed on {network?.name} yet. <a href="#/setup">Open Setup</a> to deploy it, or switch network.</Notice>;
  if (!account) return <Notice kind="info">Connect your wallet (top right) to {need}.</Notice>;
  return (
    <div className="whoami">
      <span className="eyebrow">Signed in as</span>
      <span className="mono small">{account}</span>
      <RoleChips roles={roles} />
    </div>
  );
}

/** A credential rendered like a physical certificate. */
export function Certificate({ doc, compact = false, hiddenCount, highlight, unverified = false }) {
  const s = doc.credentialSubject || {};
  const rest = Object.entries(s).filter(([k]) => !["name", "degree"].includes(k));
  return (
    <article className={`cert ${compact ? "cert-compact" : ""} ${unverified ? "cert-unverified" : ""}`}>
      {unverified && <div className="cert-watermark" aria-label="Not verified">NOT VERIFIED</div>}
      <div className="cert-inner">
        <header className="cert-head">
          <span className="eyebrow">{typeof doc.issuer === "string" ? doc.issuer : doc.issuer?.name}</span>
          <span className="cert-seal" aria-hidden="true">✦</span>
        </header>
        <p className="cert-pre">This certifies that</p>
        <h3 className={`cert-name ${highlight?.name === false ? "bad" : ""}`}>{s.name ?? <span className="redacted">hidden by holder</span>}</h3>
        <p className="cert-pre">has been awarded the degree of</p>
        <p className={`cert-degree ${highlight?.degree === false ? "bad" : ""}`}>{s.degree ?? doc.name}</p>
        {!compact && (
          <dl className="cert-fields">
            {rest.map(([k, v]) => (
              <div key={k} className={highlight?.[k] === false ? "bad" : ""}>
                <dt>{fieldLabel(k)}</dt>
                <dd>{v}</dd>
              </div>
            ))}
            {hiddenCount > 0 && (
              <div className="hidden-fields">
                <dt>Private</dt>
                <dd>{hiddenCount} field{hiddenCount > 1 ? "s" : ""} withheld by holder</dd>
              </div>
            )}
          </dl>
        )}
        <footer className="cert-foot mono">
          <span>{doc.id?.replace("urn:uuid:", "").slice(0, 8)}</span>
          <span>root {short(doc.proof?.batchRoot, 8)}</span>
        </footer>
      </div>
    </article>
  );
}

export function Section({ eyebrow, title, children, aside }) {
  return (
    <section className="section">
      <div className="section-head">
        <div>
          {eyebrow && <span className="eyebrow">{eyebrow}</span>}
          <h2>{title}</h2>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}
