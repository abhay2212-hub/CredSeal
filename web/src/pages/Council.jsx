import { useCallback, useEffect, useState } from "react";
import { isAddress } from "ethers";
import { useApp, useRoles, issuerStatus, fmtTime, explainError, short, ACCREDITOR_ROLE } from "../lib/chain.js";
import { fetchEvents, roleHolders, describeEvent } from "../lib/events.js";
import { getProfile } from "../lib/ipfs.js";
import { Chip, Explorer, Notice, Spinner, WhoAmI } from "../components/ui.jsx";

function Profile({ uri }) {
  const [p, setP] = useState(null);
  useEffect(() => {
    if (uri) getProfile(uri).then(setP).catch(() => setP({ error: true }));
  }, [uri]);
  if (!uri) return <span className="muted small">No profile submitted</span>;
  if (!p) return <span className="muted small">Loading profile…</span>;
  if (p.error) return <span className="muted small">Profile unavailable</span>;
  return (
    <dl className="profile">
      {p.website && <><dt>Website</dt><dd><a href={/^https?:\/\//.test(p.website) ? p.website : `https://${p.website}`} target="_blank" rel="noreferrer noopener">{p.website} ↗</a></dd></>}
      {p.country && <><dt>Country</dt><dd>{p.country}</dd></>}
      {p.registrationId && <><dt>Registration / accreditation ID</dt><dd className="mono">{p.registrationId}</dd></>}
      {p.contactEmail && <><dt>Official contact</dt><dd>{p.contactEmail}</dd></>}
      {p.evidenceUrl && <><dt>Evidence</dt><dd><a href={p.evidenceUrl} target="_blank" rel="noreferrer noopener">{p.evidenceUrl.slice(0, 48)} ↗</a></dd></>}
      {p.note && <><dt>Note</dt><dd>{p.note}</dd></>}
    </dl>
  );
}

export default function Council() {
  const { chainId, registry, account, registryContract, deployments } = useApp();
  const [roles, refreshRoles] = useRoles(account);
  const [issuers, setIssuers] = useState([]);
  const [events, setEvents] = useState(null);
  const [addr, setAddr] = useState("");
  const [name, setName] = useState("");
  const [reason, setReason] = useState("Accreditation withdrawn after failed audit");
  const [newAccreditor, setNewAccreditor] = useState("");
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [ok, setOk] = useState(null);

  const refresh = useCallback(async () => {
    if (!registry) return;
    try {
      const reg = await registryContract();
      const n = Number(await reg.issuerCount());
      const list = await Promise.all(
        Array.from({ length: n }, async (_, i) => {
          const a = await reg.issuerAt(i);
          const [info, roots] = await Promise.all([reg.getIssuer(a), reg.batchesOf(a)]);
          return { address: a, info, batches: roots.length };
        }),
      );
      setIssuers(list);
      setEvents(await fetchEvents(chainId, registry, deployments[chainId]?.block));
    } catch (e) {
      setError(explainError(e));
    }
  }, [registry, chainId, registryContract, deployments]);
  useEffect(() => { refresh(); }, [refresh]);

  async function act(label, fn) {
    setError(null);
    setOk(null);
    setBusy(label);
    try {
      const reg = await registryContract(true);
      await (await fn(reg)).wait();
      await refresh();
      refreshRoles();
      setOk(`${label} — confirmed on-chain.`);
    } catch (e) {
      setError(explainError(e));
    } finally {
      setBusy(null);
    }
  }

  const canAccredit = roles?.accreditor;
  const applications = issuers.filter((i) => issuerStatus(i.info).key === "self");
  const registered = issuers.filter((i) => issuerStatus(i.info).key !== "self");
  const accreditors = events ? roleHolders(events, ACCREDITOR_ROLE) : [];

  return (
    <div className="page">
      <div className="page-head">
        <span className="eyebrow">Accreditation bodies · e.g. UGC, NAAC, AICTE, a nursing or medical council</span>
        <h1>Decide who can be trusted</h1>
        <p className="lede">A signature only proves who signed. This register proves the signer is a real, accredited institution — and exactly when that was true. Every action here is a public, permanent on-chain record.</p>
      </div>

      <WhoAmI need="accredit institutions" />
      {account && roles && !canAccredit && !roles.error && <Notice kind="info">Your wallet is not an accreditation body on this registry, so you can review but not act. The registry admin can add you below.</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      {ok && <Notice kind="ok">{ok}</Notice>}

      <section className="section first">
        <div className="section-head">
          <h2>Applications <Chip kind={applications.length ? "warn" : "neutral"}>{applications.length}</Chip></h2>
        </div>
        {applications.length === 0 ? (
          <p className="muted">No pending applications. Institutions apply from the Institutions page.</p>
        ) : (
          <div className="apps">
            {applications.map(({ address, info, batches }) => (
              <div key={address} className="card app">
                <div className="app-head">
                  <div>
                    <h3>{info.name}</h3>
                    <Explorer chainId={chainId} value={address} />
                    {batches > 0 && <p className="small bad-text">⚠ Already anchored {batches} batch{batches > 1 ? "es" : ""} without accreditation — those will stay invalid.</p>}
                  </div>
                  <button className="btn primary small-btn" disabled={!canAccredit || !!busy} onClick={() => act(`Accredited ${info.name}`, (reg) => reg.accreditIssuer(address, info.name, info.metadataURI))}>
                    Accredit
                  </button>
                </div>
                <Profile uri={info.metadataURI} />
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Registered institutions</h2>
          <div className="reason">
            <label className="label" htmlFor="sreason">Public reason used for suspensions</label>
            <input id="sreason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </div>
        <div className="table-wrap card flush">
          <table className="issuers">
            <thead><tr><th>Institution</th><th>Status</th><th>Accredited</th><th>Batches</th><th /></tr></thead>
            <tbody>
              {registered.map(({ address, info, batches }) => {
                const s = issuerStatus(info);
                return (
                  <tr key={address}>
                    <td><strong>{info.name || short(address)}</strong><div><Explorer chainId={chainId} value={address} /></div></td>
                    <td><Chip kind={s.key === "accredited" ? "ok" : "warn"}>{s.label}</Chip></td>
                    <td className="small">{fmtTime(info.accreditedFrom)}{Number(info.accreditedUntil) ? <div className="muted">until {fmtTime(info.accreditedUntil)}</div> : null}</td>
                    <td className="mono">{batches}</td>
                    <td className="right">
                      {s.key === "accredited" ? (
                        <button className="btn ghost danger small-btn" disabled={!canAccredit || !!busy || !reason.trim()} onClick={() => act(`Suspended ${info.name}`, (reg) => reg.suspendIssuer(address, reason))}>Suspend</button>
                      ) : (
                        <button className="btn ghost small-btn" disabled={!canAccredit || !!busy} onClick={() => act(`Re-accredited ${info.name}`, (reg) => reg.accreditIssuer(address, info.name, info.metadataURI))}>Re-accredit</button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!registered.length && <tr><td colSpan={5} className="muted">No accredited institutions yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid2 section">
        <div className="card">
          <h3>Accredit directly by address</h3>
          <p className="muted small">For an institution you have verified off-chain that hasn't applied in the app.</p>
          <label className="label" htmlFor="addr">Institution wallet address</label>
          <input id="addr" className="mono" value={addr} onChange={(e) => setAddr(e.target.value.trim())} placeholder="0x…" />
          <label className="label" htmlFor="iname">Official name</label>
          <input id="iname" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn primary" disabled={!canAccredit || !isAddress(addr) || !name.trim() || !!busy} onClick={() => act(`Accredited ${name}`, (reg) => reg.accreditIssuer(addr, name.trim(), ""))}>
            {busy ? <Spinner /> : null} Accredit
          </button>
        </div>
        <div className="card">
          <h3>Accreditation bodies</h3>
          <p className="muted small">Wallets allowed to accredit and suspend. Use a multisig (e.g. Safe) for real bodies.</p>
          <ul className="plain">
            {accreditors.map((a) => (
              <li key={a} className="row between">
                <Explorer chainId={chainId} value={a} />
                {roles?.admin && a.toLowerCase() !== account?.toLowerCase() && (
                  <button className="link danger" disabled={!!busy} onClick={() => act("Removed accreditation body", (reg) => reg.revokeRole(ACCREDITOR_ROLE, a))}>Remove</button>
                )}
              </li>
            ))}
            {events === null && <li className="muted small"><Spinner /> reading history…</li>}
          </ul>
          {roles?.admin && (
            <>
              <label className="label" htmlFor="newacc">Add an accreditation body</label>
              <div className="row nowrap">
                <input id="newacc" className="mono" value={newAccreditor} onChange={(e) => setNewAccreditor(e.target.value.trim())} placeholder="0x…" />
                <button className="btn" disabled={!isAddress(newAccreditor) || !!busy} onClick={() => act("Added accreditation body", (reg) => reg.grantRole(ACCREDITOR_ROLE, newAccreditor))}>Add</button>
              </div>
            </>
          )}
        </div>
      </div>

      <section className="section">
        <h2>On-chain activity</h2>
        {events === null ? (
          <p className="muted"><Spinner /> Reading the registry's history…</p>
        ) : (
          <ul className="activity card">
            {events.slice(0, 40).map((e) => (
              <li key={`${e.tx}-${e.index}`}>
                <span>{describeEvent(e)}</span>
                <span className="muted small">{e.time ? fmtTime(e.time) : `block ${e.block}`} · <Explorer chainId={chainId} kind="tx" value={e.tx}>tx</Explorer></span>
              </li>
            ))}
            {!events.length && <li className="muted">No activity yet.</li>}
          </ul>
        )}
      </section>
    </div>
  );
}
