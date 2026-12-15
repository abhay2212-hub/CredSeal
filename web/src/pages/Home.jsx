const STATS = [
  { n: "85%", t: "of employers found a lie or misrepresentation on applications during screening", s: "HireRight survey via SHRM" },
  { n: "7,600", t: "fake nursing diplomas sold by three schools — buyers got licensed and treated patients", s: "US DOJ, Operation Nightingale" },
  { n: "3–5 mo", t: "Indian graduates report waiting for foreign-degree evaluation before they can start work abroad", s: "SCMP / WES" },
  { n: "129 M", t: "forcibly displaced people — most can't prove the degrees they earned before fleeing", s: "UNHCR Global Report 2025" },
];

const PEOPLE = [
  { who: "Honest graduates", how: "Pay for attestations again and again, wait weeks for each check, and hand over their date of birth and full transcript just to prove one degree." },
  { who: "Refugees & migrants", how: "A doctor who fled without papers is legally unqualified. Only ~11% of refugees reach higher education; their careers restart from zero." },
  { who: "Employers", how: "Only about half verify education at all. A bad hire in health, aviation or engineering is a liability — and remote hiring makes foreign degrees opaque." },
  { who: "Patients & the public", how: "They never see a credential, but they bear the risk when a fake nurse or engineer slips through." },
];

const STEPS = [
  { k: "01", t: "Council accredits", d: "An accreditation body registers real institutions on-chain — with a time window." },
  { k: "02", t: "University anchors", d: "Each student's record is sealed field-by-field; the whole class is one 32-byte Merkle root, one transaction." },
  { k: "03", t: "Graduate shares", d: "From their wallet they share only what's needed — degree and year, not GPA or birth date — as a link or QR." },
  { k: "04", t: "Employer verifies", d: "Opens the link. In ~1 second: unaltered? anchored? issuer accredited at the time? revoked? No wallet needed." },
];

const COMPARE = [
  ["Tamper-evident", "✕", "✓", "✓", "✓"],
  ["Proves the issuer is accredited", "✕", "✕", "India only", "✓ global"],
  ["Survives a suspension correctly", "✕", "✕", "✕", "✓ time-aware"],
  ["Share only some fields", "✕", "✕", "✕", "✓"],
  ["Works if the institution vanishes", "✕", "✓", "✕", "✓ + IPFS backup"],
  ["Verifier needs nothing installed", "✓", "✓", "✕", "✓"],
];

export default function Home() {
  return (
    <div className="home">
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">Credential verification · Ethereum · IPFS</span>
          <h1>
            A degree you can verify in <em>one second</em>.<br />A fake nobody can sell.
          </h1>
          <p className="lede">
            CredSeal anchors academic credentials on Ethereum behind an <b>on-chain accreditation register</b>. Graduates keep their records, share only what they choose, and employers verify instantly — even if the university no longer exists.
          </p>
          <div className="row">
            <a className="btn primary" href="#/verify">Try the verifier</a>
            <a className="btn ghost" href="#/setup">Set up a deployment →</a>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="paper p1"><span>Bachelor of Technology</span><i /><i /><i className="short" /></div>
          <div className="paper p2"><span>Master of Science</span><i /><i /><i className="short" /></div>
          <div className="hero-stamp">VERIFIED</div>
        </div>
      </section>

      <section className="stats" aria-label="The problem in numbers">
        {STATS.map((s) => (
          <div key={s.n} className="stat">
            <b>{s.n}</b>
            <p>{s.t}</p>
            <small>{s.s}</small>
          </div>
        ))}
      </section>

      <section className="section">
        <span className="eyebrow">Who gets hurt</span>
        <h2>Paper credentials fail four groups of people</h2>
        <div className="people-grid">
          {PEOPLE.map((p) => (
            <div key={p.who} className="person">
              <h3>{p.who}</h3>
              <p>{p.how}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <span className="eyebrow">How it works</span>
        <h2>A chain of trust, not just a signature</h2>
        <p className="lede narrow">Existing blockchain certificates prove <i>who signed</i>. A diploma mill can sign perfectly. CredSeal adds the missing link: <b>was the signer an accredited institution at the moment it issued this?</b></p>
        <div className="steps">
          {STEPS.map((s) => (
            <div key={s.k} className="step">
              <span className="step-k">{s.k}</span>
              <h3>{s.t}</h3>
              <p>{s.d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <span className="eyebrow">Landscape</span>
        <h2>Why existing solutions aren't enough</h2>
        <div className="table-wrap card flush">
          <table className="compare">
            <thead>
              <tr><th /><th>Paper / PDF</th><th>Blockcerts</th><th>DigiLocker</th><th className="us">CredSeal</th></tr>
            </thead>
            <tbody>
              {COMPARE.map(([f, ...v]) => (
                <tr key={f}>
                  <td>{f}</td>
                  {v.map((x, i) => <td key={i} className={`${i === 3 ? "us" : ""} ${x.startsWith("✕") ? "no" : "yes"}`}>{x}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section demo-cta">
        <span className="eyebrow">Use it</span>
        <h2>Who are you?</h2>
        <div className="cta-grid">
          <a href="#/verify" className="cta"><b>Employer / verifier</b><span>Paste a link, upload a file or scan a QR code. You get a verdict in about a second, with no account.</span></a>
          <a href="#/wallet" className="cta"><b>Graduate</b><span>Claim your credential, choose which details to share, print it with a QR code, and back it up.</span></a>
          <a href="#/issuer" className="cta"><b>Institution</b><span>Apply for accreditation, add registrar staff, issue a whole class from a CSV, and email claim links.</span></a>
          <a href="#/council" className="cta"><b>Accreditation body</b><span>Review applications, accredit or suspend institutions, and audit all activity on-chain.</span></a>
        </div>
      </section>
    </div>
  );
}
