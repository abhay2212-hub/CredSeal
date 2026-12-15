# CredSeal — Problem Research & Solution Design

> Hackathon idea #28: *Blockchain-based credential verification system* — "Issue verifiable credentials → employers verify on-chain".
> Stack: Ethereum · IPFS · React.

---

## 1. The problem, in one sentence

**A degree is a piece of paper (or a PDF) whose truth can only be confirmed by phoning the institution that printed it — so faking one is cheap, checking one is slow, and losing one can erase a person's career.**

Three failures hide inside that sentence:

| Failure | What happens | Who loses |
|---|---|---|
| **Forgery is cheap** | Fake degrees and transcripts are bought online, or printed in Photoshop. | Employers, patients, honest graduates |
| **Verification is slow & manual** | Employers email registrars, pay background-check firms, wait days to months. | Employers, job seekers, universities' admin staff |
| **Proof is fragile** | Paper gets lost in floods, wars, migration; institutions close or are destroyed. | Refugees, migrants, graduates of closed institutions |

A fourth failure is less obvious but is the reason "just put it on a blockchain" projects fail:

| **Trust in the *issuer* is unverified** | A digital signature proves *who* issued a certificate, not that the issuer is a *real, accredited* institution. A diploma mill can sign its own certificates perfectly. | Everyone who trusts the signature |

---

## 2. Evidence — how big is it?

> Figures below come from public sources; many are surveys run by background-screening vendors, so treat them as directional. Sources are linked in §8.

### Forgery & misrepresentation
- **85%** of employers in a HireRight survey of ~4,000 respondents found a lie or misrepresentation on a résumé/application during screening (up from 66% five years earlier). *(SHRM)*
- Only **~49%** of employers actually verify education credentials — and education is the single most frequent source of discrepancies. *(HireRight via SHRM)*
- **~29.6%** of surveyed candidates admitted lying about their degree; fake degrees sell for **~$200** on average. *(Standout-CV)*
- About **10,000 fake schools** worldwide, many with fake accreditation. *(SHRM, citing attorney Les Rosen)*
- **Axact (Pakistan)**: one company ran ~350 fictitious universities. Investigations found **200,000+** fake degrees sold to Middle-East residents 2011–2015, **3,000+** to UK buyers in 2013-14 alone (BBC), **800+** Canadians (CBC). A US court sentenced an executive to 21 months and a $5.3M fine.
- **India**: EY and KPMG screening studies find ~**5%** of discrepant profiles involve education fraud (fake institutes, forged documents); **13%** in healthcare. A 2026 survey found **74%** of employers name fake degrees/forged documents as their top hiring concern as remote hiring grows.

### When it kills: healthcare
- **Operation Nightingale (US DOJ + HHS-OIG, 2023)**: three Florida nursing schools sold **~7,600 fake nursing diplomas and transcripts** for up to **$17,000** each. Buyers sat licensing exams and **got jobs caring for patients in multiple states**. It was detected only because auditors noticed abnormally low exam pass rates — *not* by any credential check.

### Slow verification
- Typical end-to-end background verification in India: **5–15 business days**; vendor marketing cites competitors at **14–21 days**.
- Foreign-degree evaluation (e.g. WES): Indian students report **3–5 months**, with institutions taking **4–8 weeks** just to reply.

### Fragile proof — the displaced
- UNHCR assisted **129.4 million** forcibly displaced and stateless people in 2025.
- Only **~11%** of refugees are enrolled in higher education (record high); **2%** in low-income/conflict-affected countries vs 13% of nationals.
- Lacking documents is a core reason. UNESCO's **Qualifications Passport** and the Council of Europe's **EQPR** exist precisely because refugees cannot prove their degrees — they reconstruct them by **interview**, and the result is still "not recognized as an official document" in some countries (Iraq).

---

## 3. Who is affected, and how their life changes

### 3.1 Honest graduates (largest group — every graduate on earth)
- **Delay**: job offers wait on verification; a 3-month foreign-degree evaluation means 3 months without income, or a lost visa window.
- **Cost**: fees for transcripts, attestation, apostille, notarisation, couriers, evaluation agencies — repeated for every employer and every country.
- **Devaluation**: when fakes are common, employers discount *all* degrees from a region or a lesser-known institution. Honest graduates of small colleges are presumed guilty.
- **Privacy loss**: to prove one fact ("I have a B.Tech") they hand over a full transcript, date of birth, ID numbers, photos — to every recruiter, forever.

### 3.2 Refugees, migrants and people whose institution vanished (the most severely affected)
- **Extent**: total. A doctor or engineer who fled war without papers is, legally, unqualified. They drive taxis, clean, or restart a degree from zero — losing **years** of income and skills.
- Universities destroyed by war (Syria, Ukraine, Sudan, Gaza) take their registries with them; there is nobody left to phone.
- Re-assessment by interview (UNESCO/EQPR) is slow, capacity-limited and often not legally binding.

### 3.3 Employers & HR teams
- Pay screening vendors per check, and still only half verify education.
- A bad hire costs money, reputation, and in regulated fields (health, aviation, engineering, finance) **legal liability**.
- Remote/global hiring makes it worse: they cannot evaluate foreign institutions at all.

### 3.4 The public — patients, passengers, building occupants
- They never see a credential but bear the consequence: a fake nurse administering medication (Operation Nightingale), a fake engineer signing off a structure.
- Extent: physical harm and death in the worst cases.

### 3.5 Universities & registrars
- Staff spend time answering verification emails and phone calls; forgeries in their name damage their brand.
- Issuing paper/PDF duplicates and attested copies is a recurring admin burden.

### 3.6 Regulators, licensing boards, accreditation councils
- Cannot see in real time who is issuing credentials in the name of accredited programmes.
- When an institution loses accreditation, there's no mechanism that makes *new* certificates from it visibly worthless while keeping *older*, legitimate ones valid.

---

## 4. Existing solutions and their gaps

| Solution | What it does well | Gap that matters |
|---|---|---|
| **Phone/email the registrar; background-check vendors** (HireRight, AuthBridge, First Advantage…) | Works for any institution | Slow (days–months), costly per check, human-dependent, doesn't scale, dies when the institution dies |
| **PDF certificates with QR codes** | Cheap, familiar | QR usually points to a website that can be cloned; PDF is trivially edited |
| **Blockcerts (MIT, open standard)** / Block.co | Proves a certificate is unaltered and anchored on a blockchain; holder owns the file | Proves *which key* signed — **not that the key belongs to an accredited institution**; a diploma mill can issue perfectly valid Blockcerts. Whole certificate disclosed. Adoption ~100 institutions. |
| **India: DigiLocker / NAD / APAAR** | Government scale (31 crore APAAR IDs), consent-based verification | Centralised, country-specific; useless to a foreign employer without access; only covers institutions that upload; older records often missing |
| **EBSI / Europass (EU)** | Strong governance: trusted-issuer registry + verifiable credentials | EU-only; heavy onboarding; pilots cite governance onboarding and compliant wallets as the main barriers |
| **Credly / Accredible (badges)** | Great UX, LinkedIn integration | Centralised SaaS: if the vendor goes away so does verification; no accreditation layer |
| **UNESCO Qualifications Passport / EQPR** | Helps people with *no* documents | Interview-based reconstruction; slow; limited legal recognition |

**The pattern:** existing systems solve *one* of (tamper-proofing, issuer trust, privacy, survivability, instant third-party verification) — none solves all five in one open, cheap, global system. MIT's own Digital Credentials Consortium notes employers have **no standard way** to receive and check these credentials, so HR tools don't adopt them.

---

## 5. Requirements for a winning solution

1. **Tamper-evident** — any edit to any field is detected.
2. **Issuer trust chain** — the verifier learns not just "issuer X signed this" but "issuer X was **accredited by a recognised authority at the time of issuance**".
3. **Time-aware accreditation** — if an institution loses accreditation, certificates issued *after* that are rejected, certificates issued *before* stay valid (honest past graduates are protected).
4. **Privacy by design** — **no personal data on the blockchain** (GDPR/DPDP-friendly; right to erasure respected). Holders disclose **only the fields needed** (e.g. "degree + year", hide GPA and date of birth).
5. **Survives the institution** — once anchored, verification needs nothing from the issuer's servers. The holder keeps an encrypted backup on IPFS.
6. **Zero-friction verifier** — an employer opens a link or scans a QR. No wallet, no crypto, no account, < 5 seconds.
7. **Cheap at scale** — one transaction per **graduating class**, not per student.
8. **Revocable** — issuer can revoke a single credential (e.g. academic misconduct) or a whole batch, with a public reason.
9. **Standards-aligned** — W3C Verifiable Credentials data shape, `did:pkh` issuer IDs, so it can interoperate later.

---

## 6. The solution: **CredSeal**

### 6.1 Architecture

```
  ┌────────────────────┐   accredits / suspends   ┌────────────────────┐
  │ Accreditation body │ ───────────────────────▶ │   Issuer (univ.)   │
  │ (e.g. NAAC / UGC)  │   (on-chain, time-stamped)│                    │
  └────────────────────┘                           └─────────┬──────────┘
                                                             │ 1 tx per graduating class:
                                                             │ anchor Merkle root (no PII)
                                                             ▼
                                         ┌──────────────────────────────────┐
                                         │  CredentialRegistry (Ethereum L2) │
                                         │  issuers · batches · revocations  │
                                         └──────────────────────────────────┘
                                                             ▲  read-only check
  ┌─────────────┐  credential file (W3C VC JSON)             │
  │   Holder    │ ◀─────────── issuer sends ──────────┐      │
  │  (student)  │                                     │      │
  │  wallet     │ ── encrypted backup ──▶ IPFS        │      │
  └──────┬──────┘                                     │      │
         │ share link / QR with ONLY chosen fields    │      │
         ▼                                            │      │
  ┌─────────────┐  recompute hashes → Merkle proof ──────────┘
  │  Verifier   │  → is batch anchored? by whom? accredited then? revoked?
  │ (employer)  │  → ✅ VALID / ❌ reason, in ~2 seconds, no wallet needed
  └─────────────┘
```

### 6.2 Two-level Merkle trees (the core idea)

1. **Field tree (selective disclosure)** — each field of a credential (`name`, `degree`, `major`, `gpa`, `dateOfBirth`…) becomes a leaf:
   `leaf = keccak256(abi.encode("CREDSEAL_FIELD_V1", credentialId, key, value, salt))`
   with a fresh random 128-bit **salt** per field, so hidden fields cannot be brute-forced (you can't guess "GPA = 8.4" and check the hash).
   The root of this tree is the credential's **fieldRoot**.
2. **Batch tree (cheap anchoring)** — every credential in a graduating class contributes
   `credentialLeaf = keccak256(abi.encode("CREDSEAL_CRED_V1", fieldRoot))`
   and only the **batch root** (32 bytes) goes on-chain. 10,000 graduates = **one transaction**.

A presentation shared with an employer contains: the disclosed fields + their salts + Merkle proofs to `fieldRoot`, and the proof from `credentialLeaf` to the batch root. Nothing else.

### 6.3 Verification verdicts (computed on-chain by a `view` call — free)

| Verdict | Meaning |
|---|---|
| `VALID` | Anchored, proof correct, issuer accredited **at anchoring time**, nothing revoked |
| `UNKNOWN_BATCH` | Never anchored — forged or made up |
| `INVALID_PROOF` | Data was edited after issuance |
| `ISSUER_NOT_ACCREDITED` | Anchored by an issuer that wasn't accredited at the time (diploma mill) |
| `BATCH_REVOKED` / `CREDENTIAL_REVOKED` | Revoked by the issuer, with public reason |

Plus a soft warning: *"issuer accreditation has since been suspended"* — the credential is still valid because it was issued while accredited.

### 6.4 Why it beats the alternatives

| | Paper/PDF | Blockcerts | DigiLocker | **CredSeal** |
|---|:-:|:-:|:-:|:-:|
| Tamper-evident | ❌ | ✅ | ✅ | ✅ |
| Proves issuer is **accredited** | ❌ | ❌ | ✅ (India only) | ✅ global, on-chain |
| Time-aware accreditation | ❌ | ❌ | ❌ | ✅ |
| Selective disclosure | ❌ | ❌ | ❌ | ✅ |
| No PII on-chain | n/a | ✅ | n/a | ✅ |
| Survives issuer shutdown | ❌ | ✅ | ❌ | ✅ |
| Verifier needs nothing installed | ✅ | ✅ | ❌ (needs access) | ✅ |
| Cost per graduate | courier fees | ~1 tx/batch | free (govt) | ~1 tx/batch → fractions of a cent on L2 |

### 6.5 Impact narrative for judges
- **Riya**, a graduate of a small college in Indore, gets an offer from a Berlin startup. Today: 3 months of WES evaluation. With CredSeal: she sends a link, HR sees ✅ in 2 seconds — showing degree and year, not her date of birth.
- **Omar**, a Syrian civil engineer, fled with nothing. His university was anchored on CredSeal; his encrypted backup sits on IPFS and he memorised his recovery phrase. In a German job centre, his degree verifies — even though his university no longer exists.
- **A hospital** checks a nursing applicant's diploma: ❌ `ISSUER_NOT_ACCREDITED` — the school was suspended by the board before the diploma was "issued". Operation Nightingale becomes impossible to scale.

---

## 7. Roadmap beyond the hackathon
- Holder binding (prove you are the subject via a wallet signature or passkey challenge).
- Zero-knowledge predicates ("GPA ≥ 8.0" without revealing GPA) using zk-SNARK circuits over the same field leaves.
- Multi-sig / DAO governance for accreditation bodies; cross-border federation of accreditors.
- DigiLocker/NAD bridge: universities already uploading to NAD auto-anchor to CredSeal.
- OpenID4VP + W3C VC Data Integrity proofs for interop with EU wallets.
- Deployment on an L2 (Base / Polygon zkEVM / Arbitrum) for sub-cent anchoring.

---

## 8. Sources
- SHRM — verify degrees / résumé fraud: https://shrm.org/topics-tools/news/talent-acquisition/verify-degrees-protect-company-resume-fraud and https://www.shrm.org/topics-tools/news/employee-relations/checking-resumes-fraud
- Standout-CV résumé lies study: https://standout-cv.com/usa/study-fake-job-references-resume-lies
- Zippia résumé lies: https://www.zippia.com/advice/resume-lies-and-fake-references/
- Axact: Gulf News https://gulfnews.com/uae/crime/axact-sold-over-200000-fake-degrees-in-gulf-countries-1.1533046 · BBC via Geo https://www.geo.tv/latest/177179-axacts-fraud-in-britain-surfaces-thousands-of-uk-citizens-sold-fake-degrees-report · CBC via Dawn https://www.dawn.com/news/1359545 · Accredify on the "200,000/yr" estimate https://www.accredify.io/?p=22729
- Operation Nightingale: https://www.justice.gov/usao-sdfl/pr/fraud-charges-filed-against-12-defendants-phase-ii-operation-nightingale · https://oig.hhs.gov/newsroom/media-materials/nightingale
- EY India employment fraud study (2025): https://ey.com/en_in/newsroom/2025/05/employment-fraud-on-the-rise-ey-study-calls-for-tech-enabled-vigilance-in-hiring-amidst-rising-risks-across-sectors
- KPMG India screening: https://assets.kpmg.com/content/dam/kpmg/in/pdf/2024/07/Verification-services-Employee-background-screening.pdf
- 2026 remote-hiring fake-degree survey: https://www.siasat.com/fake-degrees-worry-employers-as-remote-hiring-scales-up-report-3333951/amp/
- SCMP on WES delays for Indian degrees: https://www.scmp.com/week-asia/people/article/3123929/indias-fake-degrees-hundreds-singapore-malaysia-us-canada-left
- UNHCR Global Report 2025 / education: https://www.unhcr.org/publications/global-report-2025 · https://www.unhcr.org/sites/default/files/2026-06/global-report-2025-outcome-area-education_0.pdf
- UNESCO Qualifications Passport (Zambia): https://data.unhcr.org/en/documents/details/73305 · Al-Fanar (Iraq): https://www.al-fanarmedia.org/?p=2960
- Council of Europe EQPR: https://www.coe.int/web/education/section-2-european-qualifications-passport-for-refugees
- Blockcerts / adoption review: https://www.devdiscourse.com/article/technology/3340406-blockchain-set-to-transform-academic-credentials-but-global-adoption-remains-slow · MIT DCC "last mile": https://openlearning.mit.edu/news/last-mile-credentials-employment
- EBSI pilot challenges: https://www.mdpi.com/2504-2289/7/2/79
- DigiLocker/NAD/APAAR: https://nad.digilocker.gov.in/faq · https://apaar.education.gov.in/
