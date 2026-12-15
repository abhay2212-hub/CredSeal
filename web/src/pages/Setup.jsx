import { useEffect, useState } from "react";
import { formatEther, isAddress } from "ethers";
import { useApp, useRoles, readProvider, deployRegistry, rememberDeployment, api, explainError, short, NETWORKS } from "../lib/chain.js";
import { storageMode } from "../lib/ipfs.js";
import { Chip, Explorer, Notice, Spinner, RoleChips } from "../components/ui.jsx";

function Check({ ok, warn, children }) {
  return (
    <li className={`check check-${ok ? "ok" : warn ? "warn" : "fail"}`}>
      <span className="check-icon">{ok ? "✓" : warn ? "!" : "✕"}</span>
      <div>{children}</div>
    </li>
  );
}

export default function Setup() {
  const { chainId, network, registry, deployments, reloadDeployments, account, getSigner, server, isDevChain, wallet } = useApp();
  const [roles] = useRoles(account);
  const [balance, setBalance] = useState(null);
  const [block, setBlock] = useState(null);
  const [mode, setMode] = useState(null);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const [existing, setExisting] = useState("");

  useEffect(() => {
    let live = true;
    readProvider(chainId).getBlockNumber().then((b) => live && setBlock(b)).catch(() => live && setBlock(false));
    if (account) readProvider(chainId).getBalance(account).then((b) => live && setBalance(b)).catch(() => {});
    storageMode().then((m) => live && setMode(m));
    return () => {
      live = false;
    };
  }, [chainId, account, registry]);

  async function publish(address, block) {
    if (!server) {
      rememberDeployment(chainId, address);
      await reloadDeployments();
      setMsg({ kind: "warn", text: `Saved in this browser only (no CredSeal server detected). For everyone to use it, add "${chainId}": { "registry": "${address}" } to web/public/deployments.json and redeploy the site.` });
      return;
    }
    const signer = await getSigner();
    setBusy("Sign the message in your wallet to publish this registry address…");
    const signature = await signer.signMessage(`CredSeal: use registry ${address} on chain ${chainId}`);
    await api("/deployments", { method: "POST", body: JSON.stringify({ chainId: Number(chainId), registry: address, signature, block }) });
    await reloadDeployments();
    setMsg({ kind: "ok", text: `Live: everyone using this server now uses registry ${address} on ${network.name}.` });
  }

  async function deploy() {
    setMsg(null);
    try {
      setBusy("Confirm the deployment in your wallet…");
      const signer = await getSigner();
      const res = await deployRegistry(signer);
      setBusy("Deployed. Publishing the address…");
      await publish(res.address, res.block);
    } catch (e) {
      setMsg({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(null);
    }
  }

  async function registerExisting() {
    setMsg(null);
    try {
      await publish(existing);
    } catch (e) {
      setMsg({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(null);
    }
  }

  const lowFunds = balance !== null && balance < 2_000_000_000_000_000n; // < 0.002 native

  return (
    <div className="page">
      <div className="page-head">
        <span className="eyebrow">Setup · for whoever runs this CredSeal deployment</span>
        <h1>Go live on {network?.name}</h1>
        <p className="lede">CredSeal runs on public blockchains. Deploy the registry once per network from your own wallet. You become its admin and first accreditation body, and you can add more accreditation bodies later.</p>
      </div>

      <div className="grid2">
        <div className="card">
          <h3>Status</h3>
          <ol className="checks">
            <Check ok={block !== null && block !== false}>
              <strong>Blockchain reachable</strong>
              <p>{block === null ? "checking…" : block === false ? `Can't reach ${network?.rpc}` : `${network?.name} · block ${block.toLocaleString()}`}</p>
            </Check>
            <Check ok={!!registry}>
              <strong>Registry deployed</strong>
              <p>{registry ? <Explorer chainId={chainId} value={registry} /> : "Not yet — deploy it below."}{deployments[chainId]?.localOnly ? " (saved in this browser only)" : ""}</p>
            </Check>
            <Check ok={!!server} warn={!server}>
              <strong>CredSeal server</strong>
              <p>{server ? "Connected — encrypted storage, claim emails and shared config available." : "Not detected — running as a static site. Claim links and backups will only work on this device."}</p>
            </Check>
            <Check ok={mode === "pinata"} warn={mode !== "pinata"}>
              <strong>IPFS storage</strong>
              <p>{mode === "pinata" ? "Pinned to public IPFS via Pinata." : mode === "server" ? "Stored on the server's disk under real IPFS CIDs. Set PINATA_JWT on the server to pin to public IPFS." : "In this browser only."}</p>
            </Check>
            <Check ok={server?.email === "smtp"} warn={server?.email !== "smtp"}>
              <strong>Email delivery</strong>
              <p>{server?.email === "smtp" ? "SMTP configured — institutions can email claim links." : "No SMTP configured: emails are written to the server outbox (data/outbox). Set SMTP_URL to send real email. Institutions can still download claim links as a CSV."}</p>
            </Check>
          </ol>
        </div>

        <div className="card">
          <h3>Your wallet</h3>
          {!account ? (
            <Notice kind="info">Connect a wallet (top right). {isDevChain ? "On the local chain you can pick a dev account." : "MetaMask or any browser wallet works."}</Notice>
          ) : (
            <>
              <p className="mono small break">{account}</p>
              <RoleChips roles={roles} />
              <p className="small">
                Balance: <b>{balance === null ? "…" : `${Number(formatEther(balance)).toFixed(4)} ${network?.currency.symbol}`}</b>
                {wallet.chainId && !isDevChain && wallet.chainId !== String(chainId) && <span className="muted"> · your wallet is on another network; it will be asked to switch</span>}
              </p>
              {lowFunds && network?.faucet && (
                <Notice kind="warn">
                  You need a little test currency to pay gas. Get it free from the <a href={network.faucet} target="_blank" rel="noreferrer">{network.short} faucet ↗</a>, then reload.
                </Notice>
              )}
            </>
          )}

          <h3 className="mt">{registry ? "Replace or re-register" : "Deploy the registry"}</h3>
          {registry && <p className="muted small">A registry already exists here. Deploying a new one starts an empty registry — credentials anchored on the old one will show as “unrecognised registry”.</p>}
          <button className="btn primary wide" disabled={!!busy || !account} onClick={deploy}>
            {busy ? <><Spinner /> {busy}</> : `Deploy CredSeal on ${network?.short}`}
          </button>
          <label className="label" htmlFor="existing">…or register an existing registry you administer</label>
          <div className="row nowrap">
            <input id="existing" className="mono" value={existing} onChange={(e) => setExisting(e.target.value.trim())} placeholder="0x…" />
            <button className="btn" disabled={!!busy || !isAddress(existing)} onClick={registerExisting}>Register</button>
          </div>
          {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        </div>
      </div>

      <section className="section">
        <h2>Deployments</h2>
        <div className="table-wrap card flush">
          <table>
            <thead><tr><th>Network</th><th>Registry</th><th>Admin</th><th>Since</th></tr></thead>
            <tbody>
              {Object.entries(deployments).map(([id, d]) => (
                <tr key={id}>
                  <td>{NETWORKS[id]?.name || `Chain ${id}`} {chainId === id && <Chip kind="ok">selected</Chip>}</td>
                  <td><Explorer chainId={id} value={d.registry} /></td>
                  <td className="mono small">{d.admin ? short(d.admin) : "—"}</td>
                  <td className="small">{d.deployedAt ? new Date(d.deployedAt).toLocaleDateString() : "—"}</td>
                </tr>
              ))}
              {!Object.keys(deployments).length && <tr><td colSpan={4} className="muted">No deployments yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section">
        <h2>Going live checklist</h2>
        <ol className="golive">
          <li><b>Pick a network</b> (top right). Start with a testnet such as Sepolia or Base Sepolia; an L2 mainnet such as Base costs fractions of a cent per graduating class.</li>
          <li><b>Fund your wallet</b> with a few cents of test currency from the faucet.</li>
          <li><b>Deploy</b> the registry above. You become admin and the first accreditation body.</li>
          <li><b>Add accreditation bodies</b> (Accreditation page) and <b>accredit institutions</b> as they apply.</li>
          <li><b>Institutions issue</b> from the Institutions page and email claim links to students.</li>
          <li><b>Anyone verifies</b> at <span className="mono">{window.location.origin}/#/verify</span> — no account needed.</li>
        </ol>
        <p className="muted small">Registry address short form: {registry ? short(registry) : "—"}</p>
      </section>
    </div>
  );
}
