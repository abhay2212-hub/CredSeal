import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isAddress } from "ethers";
import { mailMessage } from "../lib/mail.js";
import { sealCredential, buildBatch, makeCredentialDocument, credentialLeafFromFieldRoot } from "../lib/credseal.js";
import { fieldLabel } from "../lib/format.js";
import { useApp, useRoles, issuerStatus, fmtTime, explainError, api, registryAt } from "../lib/chain.js";
import { fetchEvents } from "../lib/events.js";
import { sealJSON, claimLink, putProfile, getProfile } from "../lib/ipfs.js";
import { useStored } from "../lib/store.js";
import { Chip, Explorer, Hash, Notice, Section, Spinner, WhoAmI } from "../components/ui.jsx";

const SAMPLE_CSV = `name,email,degree,major,gpa,graduationDate,studentId,dateOfBirth
Aarav Nair,aarav.nair@example.com,Bachelor of Technology,Computer Science & Engineering,8.91 / 10,2026-12-20,REG-2022-0702,2004-02-14
Meera Pillai,meera.pillai@example.com,Bachelor of Technology,Data Science,9.30 / 10,2026-12-20,REG-2022-0715,2004-07-30`;
const NOT_SEALED = new Set(["email"]); // used for delivery only, never part of the credential
const MAX_ROWS = 2000;

function parseCSV(text) {
  const rows = [];
  let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur.trim()); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur.trim()); cur = "";
      if (row.some((x) => x)) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur.trim());
  if (row.some((x) => x)) rows.push(row);
  if (!rows.length) return { header: [], records: [] };
  const header = rows[0].map((h) => h.trim());
  return { header, records: rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""]))) };
}

const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
function downloadFile(name, content, type = "application/json") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}


function ApplyForm({ institution, onDone }) {
  const { registryContract } = useApp();
  const [f, setF] = useState({ name: "", website: "", country: "", registrationId: "", contactEmail: "", evidenceUrl: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const cid = await putProfile({ ...f, address: institution, submittedAt: new Date().toISOString() });
      const reg = await registryContract(true);
      await (await reg.claimProfile(f.name.trim(), `ipfs://${cid}`)).wait();
      onDone();
    } catch (e2) {
      setErr(explainError(e2));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="card" onSubmit={submit}>
      <h3>Apply for accreditation</h3>
      <p className="muted small">This publishes a public profile (no student data) and registers your wallet as an applicant. An accreditation body reviews it and accredits you on-chain.</p>
      <div className="grid2 tight">
        <div><label className="label" htmlFor="ap-name">Official institution name *</label><input id="ap-name" required value={f.name} onChange={set("name")} /></div>
        <div><label className="label" htmlFor="ap-web">Official website *</label><input id="ap-web" required value={f.website} onChange={set("website")} placeholder="https://…" /></div>
        <div><label className="label" htmlFor="ap-country">Country</label><input id="ap-country" value={f.country} onChange={set("country")} /></div>
        <div><label className="label" htmlFor="ap-reg">Government registration / accreditation ID</label><input id="ap-reg" value={f.registrationId} onChange={set("registrationId")} placeholder="e.g. AISHE code, UGC ID" /></div>
        <div><label className="label" htmlFor="ap-mail">Official contact email</label><input id="ap-mail" type="email" value={f.contactEmail} onChange={set("contactEmail")} /></div>
        <div><label className="label" htmlFor="ap-ev">Evidence link</label><input id="ap-ev" value={f.evidenceUrl} onChange={set("evidenceUrl")} placeholder="Page on your website listing this wallet address" /></div>
      </div>
      <label className="label" htmlFor="ap-note">Note to the accreditation body</label>
      <textarea id="ap-note" rows={2} value={f.note} onChange={set("note")} />
      <p className="muted small">Tip: publish this wallet address on your official website and link it as evidence — it's the simplest way for reviewers to confirm the wallet really belongs to you.</p>
      <button className="btn primary" disabled={busy}>{busy ? <><Spinner /> Submitting…</> : "Submit application"}</button>
      {err && <Notice kind="error">{err}</Notice>}
    </form>
  );
}

function Staff({ institution, isSelf }) {
  const { chainId, registry, deployments, registryContract } = useApp();
  const [list, setList] = useState(null);
  const [addr, setAddr] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const load = useCallback(async () => {
    try {
      const ev = await fetchEvents(chainId, registry, deployments[chainId]?.block);
      const m = new Map();
      for (const e of [...ev].reverse()) if (e.name === "OperatorSet" && e.args.issuer.toLowerCase() === institution.toLowerCase()) e.args.allowed ? m.set(e.args.operator.toLowerCase(), e.args.operator) : m.delete(e.args.operator.toLowerCase());
      setList([...m.values()]);
    } catch {
      setList([]);
    }
  }, [chainId, registry, deployments, institution]);
  useEffect(() => { load(); }, [load]);
  async function setOp(a, allowed) {
    setErr(null);
    setBusy(true);
    try {
      const reg = await registryContract(true);
      await (await reg.setOperator(a, allowed)).wait();
      setAddr("");
      load();
    } catch (e) {
      setErr(explainError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="card">
      <h3>Registrar staff wallets</h3>
      <p className="muted small">Staff can issue and revoke on behalf of the institution, so the institution's main wallet can stay in cold storage or a multisig.</p>
      <ul className="plain">
        {list === null && <li className="muted small"><Spinner /> loading…</li>}
        {list?.map((a) => (
          <li key={a} className="row between">
            <Explorer chainId={chainId} value={a} />
            {isSelf && <button className="link danger" disabled={busy} onClick={() => setOp(a, false)}>Remove</button>}
          </li>
        ))}
        {list?.length === 0 && <li className="muted small">No staff wallets yet.</li>}
      </ul>
      {isSelf && (
        <div className="row nowrap">
          <input className="mono" aria-label="Staff wallet address" value={addr} onChange={(e) => setAddr(e.target.value.trim())} placeholder="0x… staff wallet" />
          <button className="btn" disabled={busy || !isAddress(addr)} onClick={() => setOp(addr, true)}>Add</button>
        </div>
      )}
      {err && <Notice kind="error">{err}</Notice>}
    </div>
  );
}

function Results({ batch, onClose }) {
  const { chainId, registry, getSigner, server } = useApp();
  const [mail, setMail] = useState(null);
  const [busy, setBusy] = useState(false);
  const withEmail = batch.items.filter((i) => i.email);

  async function sendEmails() {
    setBusy(true);
    setMail(null);
    try {
      const signer = await getSigner();
      const items = withEmail.map((i) => ({ email: i.email, name: i.doc.credentialSubject.name || "", link: claimLink(i.claim), title: batch.title }));
      const issuedAt = Date.now();
      const payload = { chainId: Number(chainId), registry, issuer: batch.institution, items, issuedAt };
      const signature = await signer.signMessage(mailMessage(payload));
      const res = await api("/mail", { method: "POST", body: JSON.stringify({ ...payload, signature }) });
      setMail({ kind: res.failed.length ? "warn" : "ok", text: `${res.sent} email${res.sent === 1 ? "" : "s"} ${res.mode === "smtp" ? "sent" : "written to the server outbox (no SMTP configured)"}${res.failed.length ? `, ${res.failed.length} failed` : ""}.` });
    } catch (e) {
      setMail({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(false);
    }
  }

  function exportCSV() {
    const rows = [["name", "email", "claim_link"], ...batch.items.map((i) => [i.doc.credentialSubject.name, i.email || "", claimLink(i.claim)])];
    downloadFile(`claim-links-${batch.label.replace(/\W+/g, "-")}.csv`, rows.map((r) => r.map(csvCell).join(",")).join("\n"), "text/csv");
  }

  function printAll() {
    localStorage.setItem("credseal:print", JSON.stringify(batch.items.map((i) => i.doc)));
    window.open(`${window.location.pathname}#/print`, "_blank");
  }

  return (
    <div className="card success mt">
      <div className="row between">
        <h3>✓ {batch.items.length} credentials anchored in one transaction</h3>
        {onClose && <button className="link" onClick={onClose}>Hide</button>}
      </div>
      {batch.tx && (
        <dl className="facts">
          <div><dt>Transaction</dt><dd><Explorer chainId={chainId} kind="tx" value={batch.tx} /></dd></div>
          <div><dt>Batch root</dt><dd><Hash value={batch.batchRoot} /></dd></div>
          {batch.gas && <div><dt>Gas</dt><dd className="mono">{batch.gas} · ≈{Math.round(Number(batch.gas) / batch.items.length).toLocaleString()} / graduate</dd></div>}
        </dl>
      )}
      <p className="small">Each student gets a private <b>claim link</b>. Their credential is encrypted, and only the link contains the key.</p>
      <div className="row">
        <button className="btn primary" disabled={busy || !withEmail.length || !server} onClick={sendEmails} title={!server ? "Needs the CredSeal server" : ""}>
          {busy ? <Spinner /> : null} Email {withEmail.length} claim link{withEmail.length === 1 ? "" : "s"}
        </button>
        <button className="btn" onClick={exportCSV}>Download claim links (CSV)</button>
        <button className="btn ghost" onClick={printAll}>Print certificates</button>
        <button className="btn ghost" onClick={() => downloadFile(`batch-archive-${batch.batchRoot.slice(2, 10)}.json`, JSON.stringify({ type: "CredSealBatchArchive", ...batch }, null, 2))}>Download batch archive</button>
      </div>
      {mail && <Notice kind={mail.kind}>{mail.text}</Notice>}
      <p className="muted small">The batch archive contains student data. Keep it as your institution's secure record. You need it to revoke individual credentials or resend links from another device.</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Student</th><th>Email</th><th>Claim link</th></tr></thead>
          <tbody>
            {batch.items.map((i) => (
              <tr key={i.doc.id}>
                <td>{i.doc.credentialSubject.name}</td>
                <td className="small">{i.email || <span className="muted">—</span>}</td>
                <td><Hash value={claimLink(i.claim)} n={24} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function Issuer() {
  const { chainId, registry, account, registryContract } = useApp();
  const [actingFor, setActingFor] = useState("");
  const institution = actingFor && isAddress(actingFor) ? actingFor : account;
  const isSelf = institution && account && institution.toLowerCase() === account.toLowerCase();
  const [roles, refreshRoles] = useRoles(institution);
  const [operatorOk, setOperatorOk] = useState(null);
  const [batches, setBatches] = useState([]);
  const [title, setTitle] = useState("Bachelor of Technology");
  const [label, setLabel] = useState(`Class of ${new Date().getFullYear()}`);
  const [csv, setCsv] = useState(SAMPLE_CSV);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [last, setLast] = useState(null);
  const [reason, setReason] = useState("Revoked after academic-misconduct inquiry");
  const [records, setRecords] = useStored(`credseal:issued:${chainId}:${(institution || "").toLowerCase()}`, []);
  const [profile, setProfile] = useState(null);
  const fileRef = useRef();
  const archiveRef = useRef();

  const parsed = useMemo(() => parseCSV(csv), [csv]);
  const sealedCols = parsed.header.filter((h) => !NOT_SEALED.has(h));
  const status = issuerStatus(roles?.issuer);

  useEffect(() => {
    setOperatorOk(null);
    if (!registry || !account || isSelf || !institution) return;
    registryAt(chainId, registry).isOperator(institution, account).then(setOperatorOk).catch(() => setOperatorOk(false));
  }, [registry, chainId, account, institution, isSelf]);

  useEffect(() => {
    setProfile(null);
    const uri = roles?.issuer?.metadataURI;
    if (uri) getProfile(uri).then(setProfile).catch(() => {});
  }, [roles]);

  const refresh = useCallback(async () => {
    if (!registry || !institution) return;
    try {
      const reg = await registryContract();
      const roots = await reg.batchesOf(institution);
      const list = await Promise.all(roots.map(async (r) => ({ root: r, ...(await reg.getBatch(r)).toObject() })));
      setBatches(list.reverse());
    } catch (e) {
      setError(explainError(e));
    }
  }, [registry, institution, registryContract]);
  useEffect(() => { refresh(); }, [refresh]);

  const canIssue = (isSelf || operatorOk) && registry;

  async function anchor() {
    setError(null);
    setLast(null);
    if (!parsed.records.length) return setError("Add at least one student row.");
    if (!parsed.header.includes("name")) return setError("The CSV needs a “name” column.");
    if (parsed.records.length > MAX_ROWS) return setError(`At most ${MAX_ROWS} students per batch.`);
    const bad = parsed.records.findIndex((r) => !r.name?.trim());
    if (bad >= 0) return setError(`Row ${bad + 2} has no name.`);
    try {
      setBusy("Sealing credentials…");
      const sealed = parsed.records.map((r) => sealCredential(Object.fromEntries(sealedCols.map((c) => [c, r[c] ?? ""]))));
      const batch = buildBatch(sealed);
      setBusy("Confirm the transaction in your wallet…");
      const reg = await registryContract(true);
      const tx = isSelf ? await reg.anchorBatch(batch.root, sealed.length, label, "") : await reg.anchorBatchFor(institution, batch.root, sealed.length, label, "");
      setBusy("Waiting for the block…");
      const rcpt = await tx.wait();
      const block = await rcpt.getBlock();
      const issuerName = roles?.issuer?.name || "Institution";
      const docs = sealed.map((s, i) =>
        makeCredentialDocument({ sealed: s, batchRoot: batch.root, batchProof: batch.proofs[i], issuer: { address: institution, name: issuerName }, chainId, registry, title, issuedAt: block.timestamp * 1000 }),
      );
      const items = [];
      for (let i = 0; i < docs.length; i++) {
        setBusy(`Encrypting claim links… ${i + 1}/${docs.length}`);
        items.push({ doc: docs[i], email: parsed.records[i].email?.trim() || "", claim: (await sealJSON(docs[i])).token });
      }
      const rec = { batchRoot: batch.root, label, title, institution, chainId, registry, tx: rcpt.hash, gas: rcpt.gasUsed.toString(), createdAt: new Date().toISOString(), items };
      setRecords((prev) => [...prev, rec]);
      setLast(rec);
      refresh();
    } catch (e) {
      setError(explainError(e));
    } finally {
      setBusy(null);
    }
  }

  async function revokeBatch(root) {
    if (!reason.trim()) return setError("Enter a public revocation reason first.");
    setBusy("Revoking batch…");
    try {
      const reg = await registryContract(true);
      await (await reg.revokeBatch(root, reason)).wait();
      refresh();
    } catch (e) {
      setError(explainError(e));
    } finally {
      setBusy(null);
    }
  }

  async function revokeOne(doc) {
    if (!reason.trim()) return setError("Enter a public revocation reason first.");
    setBusy(`Revoking ${doc.credentialSubject.name}…`);
    try {
      const reg = await registryContract(true);
      await (await reg.revokeCredential(doc.proof.batchRoot, credentialLeafFromFieldRoot(doc.proof.fieldRoot), doc.proof.batchProof, reason)).wait();
      setRecords((prev) => prev.map((b) => ({ ...b, items: b.items.map((i) => (i.doc.id === doc.id ? { ...i, revoked: reason } : i)) })));
    } catch (e) {
      setError(explainError(e));
    } finally {
      setBusy(null);
    }
  }

  async function importArchive(file) {
    try {
      const a = JSON.parse(await file.text());
      if (a.type !== "CredSealBatchArchive" || !a.batchRoot || !Array.isArray(a.items)) throw new Error();
      if (a.institution?.toLowerCase() !== institution?.toLowerCase()) throw new Error("This archive belongs to a different institution.");
      setRecords((prev) => (prev.some((r) => r.batchRoot === a.batchRoot) ? prev : [...prev, a]));
    } catch (e) {
      setError(e.message || "Not a CredSeal batch archive.");
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <span className="eyebrow">Institutions · universities, boards, training providers</span>
        <h1>Issue credentials students can prove anywhere</h1>
        <p className="lede">Upload the class list. Each record is sealed field by field and the whole class is anchored in one transaction. No names, grades or IDs ever go on-chain. Students receive a private claim link.</p>
      </div>

      <WhoAmI need="issue credentials" />

      {account && registry && (
        <div className="card tight acting">
          <label className="label" htmlFor="acting">Acting for institution</label>
          <div className="row nowrap">
            <input id="acting" className="mono" value={actingFor} onChange={(e) => setActingFor(e.target.value.trim())} placeholder={`${account} (my wallet)`} />
            {actingFor && <button className="btn ghost small-btn" onClick={() => setActingFor("")}>Use my wallet</button>}
          </div>
          {!isSelf && institution && (operatorOk === null ? <p className="small muted">Checking staff permission…</p> : operatorOk ? <p className="small ok-text">✓ You are registered staff for this institution.</p> : <p className="small bad-text">✕ Your wallet is not registered staff for this institution.</p>)}
        </div>
      )}

      {account && registry && roles && !roles.error && (
        <div className={`standing standing-${status.key}`}>
          <div>
            <span className="eyebrow">Registry standing</span>
            <h3>{roles.issuer.name || "Not registered yet"}</h3>
            <p className="small mono">{institution}</p>
            {profile?.website && <p className="small"><a href={/^https?:/.test(profile.website) ? profile.website : `https://${profile.website}`} target="_blank" rel="noreferrer noopener">{profile.website} ↗</a></p>}
          </div>
          <div className="standing-right">
            <Chip kind={status.key === "accredited" ? "ok" : status.key === "suspended" ? "warn" : "bad"}>{status.label}</Chip>
            {Number(roles.issuer.accreditedFrom) > 0 && <span className="small muted">since {fmtTime(roles.issuer.accreditedFrom)}</span>}
          </div>
        </div>
      )}

      {isSelf && status.key === "unknown" && <ApplyForm institution={institution} onDone={() => { refreshRoles(); }} />}
      {isSelf && status.key === "self" && <Notice kind="info">Your application is pending review by an accreditation body. You can issue already, but verifiers will reject anything issued <b>before</b> you're accredited, so wait for approval.</Notice>}
      {status.key === "suspended" && <Notice kind="warn">This institution's accreditation is suspended. Anything issued now will be rejected by verifiers. Earlier credentials remain valid.</Notice>}

      {canIssue && (
        <>
          <div className="grid2 mt">
            <div className="card">
              <h3>1 · Class details</h3>
              <label className="label" htmlFor="title">Credential title</label>
              <input id="title" value={title} onChange={(e) => setTitle(e.target.value)} />
              <label className="label" htmlFor="blabel">Batch label (public, on-chain)</label>
              <input id="blabel" value={label} onChange={(e) => setLabel(e.target.value)} />
              <div className="row between">
                <label className="label" htmlFor="csv">Students (CSV with a header row)</label>
                <button className="link small" onClick={() => fileRef.current?.click()}>Upload .csv</button>
                <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); e.target.value = ""; }} />
              </div>
              <textarea id="csv" rows={7} className="mono small" value={csv} onChange={(e) => setCsv(e.target.value)} spellCheck={false} />
              <p className="muted small">Required column: <b>name</b>. Optional <b>email</b> column is used only to deliver claim links and is never sealed. Every other column becomes a separately shareable field. Excel: File → Save As → CSV.</p>
            </div>
            <div className="card">
              <h3>2 · Preview & anchor</h3>
              <div className="table-wrap">
                <table>
                  <thead><tr>{sealedCols.slice(0, 4).map((h) => <th key={h}>{fieldLabel(h)}</th>)}{parsed.header.includes("email") && <th>Email</th>}</tr></thead>
                  <tbody>
                    {parsed.records.slice(0, 8).map((r, i) => (
                      <tr key={i}>{sealedCols.slice(0, 4).map((h) => <td key={h}>{r[h]}</td>)}{parsed.header.includes("email") && <td className="small">{r.email}</td>}</tr>
                    ))}
                  </tbody>
                </table>
                {parsed.records.length > 8 && <p className="muted small">…and {parsed.records.length - 8} more</p>}
              </div>
              <div className="anchor-summary">
                <div><b>{parsed.records.length}</b><span>credentials</span></div>
                <div><b>1</b><span>transaction</span></div>
                <div><b>0</b><span>bytes of personal data on-chain</span></div>
              </div>
              <button className="btn primary wide" disabled={!!busy || !parsed.records.length} onClick={anchor}>
                {busy ? <><Spinner /> {busy}</> : `Seal & anchor ${parsed.records.length} credentials`}
              </button>
            </div>
          </div>
          {error && <Notice kind="error">{error}</Notice>}
          {last && <Results batch={last} onClose={() => setLast(null)} />}
        </>
      )}
      {!canIssue && error && <Notice kind="error">{error}</Notice>}

      {isSelf && registry && roles && !roles.error && status.key !== "unknown" && (
        <div className="section"><Staff institution={institution} isSelf={isSelf} /></div>
      )}

      {institution && registry && (
        <Section
          eyebrow="On-chain history"
          title="Issued batches"
          aside={
            <div className="reason">
              <label className="label" htmlFor="reason">Public reason used for revocations</label>
              <input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
          }
        >
          <div className="row mb">
            <button className="btn ghost small-btn" onClick={() => archiveRef.current?.click()}>Import batch archive</button>
            <input ref={archiveRef} type="file" accept=".json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) importArchive(f); e.target.value = ""; }} />
          </div>
          {batches.length === 0 ? (
            <p className="muted">No batches anchored for this institution yet.</p>
          ) : (
            <div className="batches">
              {batches.map((b) => {
                const rec = records.find((r) => r.batchRoot.toLowerCase() === b.root.toLowerCase());
                return (
                  <div key={b.root} className={`batch ${b.revoked ? "revoked" : ""}`}>
                    <div className="batch-head">
                      <div>
                        <strong>{b.label || "Untitled batch"}</strong>
                        <p className="small muted">{Number(b.count)} credentials · anchored {fmtTime(b.anchoredAt)} · <Hash value={b.root} /></p>
                      </div>
                      <span className="row tight-gap">
                        {rec && <button className="btn ghost small-btn" onClick={() => setLast(rec)}>Links & emails</button>}
                        {b.revoked ? <Chip kind="bad">Batch revoked</Chip> : <button className="btn ghost danger small-btn" disabled={!!busy || !canIssue} onClick={() => revokeBatch(b.root)}>Revoke batch</button>}
                      </span>
                    </div>
                    {rec ? (
                      <ul className="people">
                        {rec.items.map((i) => (
                          <li key={i.doc.id}>
                            <span>{i.doc.credentialSubject.name}</span>
                            <span className="muted small">{i.email || i.doc.credentialSubject.major || ""}</span>
                            <span className="row-end">
                              {i.revoked ? <Chip kind="bad">Revoked</Chip> : !b.revoked && <button className="link danger" disabled={!!busy || !canIssue} onClick={() => revokeOne(i.doc)}>Revoke</button>}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="small muted">Student records for this batch aren't on this device. Import its batch archive to revoke individuals or resend links.</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Section>
      )}
    </div>
  );
}
