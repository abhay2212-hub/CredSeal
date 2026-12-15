# CredSeal

**Tamper-proof academic credentials on public blockchains: issued by accredited institutions, owned by graduates, verified by anyone in about a second.**

CredSeal runs on public networks (Ethereum Sepolia, Base Sepolia and Polygon Amoy out of the box; any EVM chain can be added). It uses real browser wallets and a small server for encrypted storage, claim emails and shared configuration.

> Problem research, affected groups, landscape and design rationale: [`docs/RESEARCH.md`](docs/RESEARCH.md) · Pitch: [`docs/PITCH.md`](docs/PITCH.md)

---

## Who does what

| Role | What they do in CredSeal |
|---|---|
| **Accreditation body** (UGC, NAAC, a nursing council…) | Reviews institution applications (with their public profile), accredits or suspends them on-chain, adds other accreditation bodies, and audits all on-chain activity. |
| **Institution** | Applies with an official profile, adds **registrar staff wallets** so the main key can stay in cold storage or a multisig, and issues a class from a **CSV**: one transaction per class. Emails each student a **private claim link**, prints **certificates with QR codes**, revokes with a public reason, and keeps encrypted batch archives. |
| **Graduate** | Opens the claim link and saves the credential (stored only on their device). Shares **only chosen fields** through a short link or QR, prints a PDF, and makes an **encrypted backup** with a recovery phrase. |
| **Verifier** (employer, university, embassy) | Pastes a link, uploads a file, or **scans a QR with the camera or from a photo**. Gets a verdict with every check explained. No account, no wallet, no fees. |

## Security model

- **No personal data on-chain.** Only 32-byte Merkle roots go on-chain. Each field is salted separately, so hidden fields can't be guessed.
- **End-to-end encrypted links.** Claim and share payloads are AES-256-GCM encrypted in the browser. The key lives only in the URL fragment (`#…`), which browsers never send to servers. The server refuses any plaintext upload.
- **Accreditation is time-aware.** A suspension rejects everything the institution issues afterwards, while earlier graduates stay valid. Re-accreditation never rewrites history.
- **Only the official registry is trusted.** Anyone can deploy a look-alike contract and accredit themselves, so the verifier only accepts the registry the deployment publishes for that network. Once a network has an official registry, only that registry's admin can replace it. `SITE_ADMINS` locks down the very first registration.
- **Signed email requests.** The server sends claim emails only for requests signed by an accredited institution or its registered staff, checked on-chain. Requests are rate-limited, expire after a short time and can't be replayed.

Every one of these was exercised in testing: the full issue → claim → share → verify flow, staff issuing on behalf of an institution, and these attacks, all blocked:
- a fake "Harvard" registry;
- a registry hijack attempt;
- an unaccredited institution sending email;
- impersonating an institution;
- uploading plaintext data.

---

## Run locally (development)

Requires Node 22.9+.

```bash
npm install
npm run dev      # local chain + contract + demo data, API server on :8787, web app on :5173
```

Open http://localhost:5173. On the local chain, the account menu (top right) offers test accounts for every role, so you can try everything without a wallet. Emails go to `data/outbox` and can be read at `/api/outbox`.

`npm test` runs the 14 contract tests.

## Go live

### 1. Host it (one container)

**Render:** push this folder to GitHub, then on render.com choose **New → Blueprint** and select the repo (`render.yaml` is included). Set:

| Variable | Value |
|---|---|
| `PUBLIC_URL` | your site URL, e.g. `https://credseal.onrender.com` |
| `SITE_ADMINS` | your wallet address |
| `PINATA_JWT` | *(optional)* free key from pinata.cloud, for public IPFS pinning |
| `SMTP_URL`, `MAIL_FROM` | *(optional)* any SMTP provider (Brevo, SendGrid, Gmail app password…) for real email |

**Anywhere with Docker:**

```bash
docker build -t credseal .
docker run -p 8787:8787 -v credseal-data:/data -e PUBLIC_URL=https://your.domain -e SITE_ADMINS=0xYou credseal
```

**Without Docker:** `npm run build && npm start` (reads `.env`; see `.env.example`).

### 2. Deploy the registry (from your browser, no private keys in files)

1. Install MetaMask (or any browser wallet) and open your site.
2. Pick a network (top right), for example **Sepolia** or **Base Sepolia**.
3. Get free test currency from the faucet linked on the **Setup** page.
4. On **Setup**, click **Deploy CredSeal**, approve in your wallet, then sign the message that publishes the address. Every visitor now uses it.

You are now the admin and first accreditation body. Command-line alternative: `DEPLOYER_KEY=0x… npm run deploy:sepolia`, then register the printed address on the Setup page.

### 3. Onboard

Accreditation bodies get added on **Accreditation**. Institutions apply on **Institutions**, get accredited, add staff, and issue. Graduates claim from their email. Anyone verifies at `/#/verify`.

**Mainnet:** add the network to `web/src/config/networks.json` (an L2 such as Base costs fractions of a cent per class). Use a multisig such as Safe as the admin and accreditation-body wallet.

---

## Architecture

```
contracts/CredentialRegistry.sol   accreditation register (time-aware), staff operators, batch anchoring, revocation, verify()
server/index.js                    encrypted IPFS storage (Pinata or disk), signed claim emails, registry config, static hosting
web/src/config/networks.json       supported networks (shared by server and web app)
web/src/lib/credseal.js            two-level Merkle sealing + selective disclosure (shared with tests)
web/src/lib/verify.js              full verification pipeline incl. official-registry check
web/src/lib/ipfs.js                AES-GCM link encryption, passphrase backups, storage client
web/src/lib/chain.js               wallet + network layer (EIP-1193), roles, in-browser deployment
web/src/pages/                     Verify · My credentials · Claim · Institutions · Accreditation · Setup · Print
```

Credential documents follow the W3C Verifiable Credentials v2 data model, with a `did:pkh` issuer ID.

## Limits and next steps

- **Holder binding:** today, anyone holding a share link can present it. A planned "prove it's you" signature or passkey challenge would bind a credential to its owner.
- **Institutions' student records** live in their browser and in the downloadable batch archive. A future option is encrypted institutional storage on the server.
- **Zero-knowledge proofs** (for example "GPA ≥ 8" without revealing the GPA), and a bridge to DigiLocker/NAD.
