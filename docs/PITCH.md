# CredSeal — 3-minute pitch & demo script

## 0:00 – The hook (20 s)
> "In 2023 the US Justice Department found that three Florida schools had sold **7,600 fake nursing diplomas**. The buyers passed licensing exams and **cared for patients**. No credential check caught it. Auditors only noticed because exam pass rates were suspiciously low."
>
> "Meanwhile an honest engineer from Indore waits **3 to 5 months** to have her degree evaluated before she can work abroad. And a Syrian doctor who fled without papers is, legally, unqualified."

## 0:20 – The problem (30 s)
- Forging a degree is cheap (about $200 online, and ~10,000 fake schools exist). Verifying one is slow (days to months) and manual. Paper proof is fragile and dies with the institution.
- **The hidden flaw in existing blockchain certificates:** they prove *who signed*. A diploma mill can sign perfectly well. Nobody checks whether the signer was a real, accredited institution *at the time*.

## 0:50 – The solution (30 s)
**CredSeal = a chain of trust, not just a signature.**
1. An accreditation council registers institutions on-chain, with time windows.
2. A university anchors a whole graduating class in **one transaction**. Only a 32-byte root goes on-chain, never personal data.
3. The graduate shares **only the fields they choose**.
4. The employer opens a link and gets a verdict in about 100 ms, with no wallet and no fees.

## 1:20 – Live demo (90 s)
Have `npm run dev` already running, with the browser on `localhost:5173`.

1. **Verify → Riya Sharma**: ✅ VERIFIED. Point out the five checks and "checked in ~100 ms, read-only, no gas".
2. Click **Simulate a forgery**: GPA 8.72 becomes 9.82 and the verdict turns ❌ TAMPERED, with the field struck through.
3. **Vikram Rao (Pinnacle Global University)**: ❌ UNACCREDITED. "His certificate is perfectly signed and anchored on Ethereum. Blockcerts would accept it. We don't."
4. **Ana Lima vs Ben Carter (Westbrook Nursing)**: same college. Ana graduated before its accreditation was withdrawn, so she stays ✅ (with a warning). Ben's diploma was issued after, so ❌. "This is how you stop Operation Nightingale on day one without punishing honest past graduates."
5. **Issue** (as Meridian): seal and anchor 3 students, then show "1 transaction · 0 bytes of personal data on-chain". Click **Deliver to wallets**.
6. **Wallet** → Aarav: untick GPA, date of birth and student ID, then **Create verification link** to show the QR. Open it as the employer: ✅ VERIFIED, "3 fields withheld by holder".
7. *(If time allows)* **Council** → Suspend Meridian, then re-verify: still valid, with a notice. Then **Wallet → Back up to IPFS** to get a CID and a 6-word phrase: "the university can vanish and the degree survives."

## 2:50 – Why we win (10 s)
- **Real gap:** accreditation-aware, time-aware verification combined with selective disclosure. No existing system does all of this.
- **Scales:** about 122 gas per graduate, 13 passing tests, W3C VC data model.
- **Impact:** honest graduates, refugees, employers, patients.

> "CredSeal: verify a degree in one second, and make sure nobody can sell a fake."

---

## Judge Q&A cheat-sheet

| Question | Answer |
|---|---|
| *Why blockchain and not a database?* | No single party has to stay online or be trusted forever. The record outlives the university, works across borders, and nobody (not even us) can quietly edit it. The accreditation history is public and tamper-evident. |
| *Isn't putting degrees on a blockchain a privacy problem?* | Only 32-byte Merkle roots go on-chain. No names, grades or IDs. Each field carries a random salt, so hidden fields can't be guessed. GDPR right-to-erasure is respected because the holder controls the data. |
| *Gas costs?* | One transaction per class: about 122k gas for 1,000 graduates. On an L2 that is fractions of a cent. Verification is a free `view` call. |
| *Who is the accreditor? Isn't that centralised?* | It's whoever a jurisdiction already trusts (UGC, NAAC, a nursing board). The contract supports multiple accreditor accounts via AccessControl, and the roadmap adds multisig/DAO governance and cross-border federation. |
| *What if a student loses the file?* | Encrypted IPFS backup plus a recovery phrase, or the issuer re-sends it (the issuer keeps its records). Verification itself never needs the issuer. |
| *What stops someone sharing another person's credential?* | Today the verifier sees the name. Next step is holder binding: the holder signs a verifier challenge with a wallet or passkey. |
| *How is this different from DigiLocker/NAD?* | DigiLocker is national and centralised, and foreign employers can't query it. CredSeal can *bridge* from NAD: institutions already uploading there could auto-anchor. |
| *How is it different from Blockcerts?* | Blockcerts has no accreditation layer (a diploma mill passes), no time-aware suspension and no selective disclosure. |
