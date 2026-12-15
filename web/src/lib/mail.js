import { keccak256, toUtf8Bytes } from "ethers";

/** Must match server/index.js mailMessage() exactly — the server re-derives it to check the signature. */
export function mailMessage({ chainId, registry, issuer, items, issuedAt }) {
  const digest = keccak256(toUtf8Bytes(JSON.stringify(items)));
  return `CredSeal: send ${items.length} claim email(s)\nchain: ${chainId}\nregistry: ${registry}\ninstitution: ${issuer}\ncontent: ${digest}\ntime: ${issuedAt}`;
}
