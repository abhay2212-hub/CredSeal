// Network + wallet layer. Works with any EIP-1193 wallet (MetaMask, Rabby, Coinbase Wallet, Brave…)
// on public networks; on the local dev chain it also offers Hardhat's public test accounts.
import { createElement, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { JsonRpcProvider, BrowserProvider, Contract, ContractFactory, HDNodeWallet, Mnemonic, Interface, ZeroHash, keccak256, toUtf8Bytes } from "ethers";
import { Ctx } from "./appContext.js";
import NETWORKS from "../config/networks.json";
import ARTIFACT from "../contracts/CredentialRegistry.json";

export { NETWORKS };
export const ABI = ARTIFACT.abi;
const iface = new Interface(ABI);
export const ACCREDITOR_ROLE = keccak256(toUtf8Bytes("ACCREDITOR_ROLE"));
export const ADMIN_ROLE = ZeroHash;

// ───────────── read-only providers ─────────────
const providers = new Map();
export function readProvider(chainId) {
  const id = String(chainId);
  const net = NETWORKS[id];
  if (!net) throw new Error(`Network ${id} is not supported by this app.`);
  if (!providers.has(id)) providers.set(id, new JsonRpcProvider(net.rpc, Number(id), { staticNetwork: true, batchMaxCount: 10 }));
  return providers.get(id);
}

export function registryAt(chainId, address, runner) {
  return new Contract(address, ABI, runner || readProvider(chainId));
}

// ───────────── server API ─────────────
export async function api(path, opts = {}) {
  const r = await fetch(`/api${path}`, { ...opts, headers: { ...(opts.body && typeof opts.body === "string" ? { "content-type": "application/json" } : {}), ...opts.headers } });
  const ct = r.headers.get("content-type") || "";
  const body = ct.includes("json") ? await r.json() : null;
  if (!r.ok) throw new Error(body?.error || `Server error ${r.status}`);
  return body;
}

export async function fetchServerConfig() {
  try {
    return await api("/config");
  } catch {
    return null; // static hosting without the server
  }
}

export async function fetchDeployments() {
  let server = {};
  try {
    server = await api("/deployments");
  } catch {
    try {
      server = await (await fetch("/deployments.json", { cache: "no-store" })).json();
    } catch {}
  }
  let local = {};
  try {
    local = JSON.parse(localStorage.getItem("credseal:deployments") || "{}");
  } catch {}
  return { ...local, ...server, ...Object.fromEntries(Object.entries(local).filter(([k]) => !server[k])) };
}

export function rememberDeployment(chainId, registry) {
  const local = JSON.parse(localStorage.getItem("credseal:deployments") || "{}");
  local[String(chainId)] = { registry, deployedAt: new Date().toISOString(), localOnly: true };
  localStorage.setItem("credseal:deployments", JSON.stringify(local));
}

// ───────────── dev accounts (local chain only) ─────────────
const DEV_MNEMONIC = "test test test test test test test test test test test junk"; // Hardhat's public test mnemonic
export const DEV_ACCOUNTS = [
  { index: 0, label: "Accreditation Council (dev)" },
  { index: 1, label: "Meridian State University (dev)" },
  { index: 2, label: "Kaveri Institute of Technology (dev)" },
  { index: 4, label: "Westbrook College of Nursing (dev)" },
  { index: 3, label: "Pinnacle Global University (dev · mill)" },
  { index: 5, label: "Unregistered institution (dev)" },
  { index: 6, label: "Registrar staff member (dev)" },
];
const devCache = new Map();
export function devWallet(index) {
  if (!devCache.has(index)) devCache.set(index, HDNodeWallet.fromMnemonic(Mnemonic.fromPhrase(DEV_MNEMONIC), `m/44'/60'/0'/0/${index}`).connect(readProvider(31337)));
  return devCache.get(index);
}

// ───────────── app-wide context ─────────────
export const useApp = () => useContext(Ctx);

function hexChain(id) {
  return "0x" + Number(id).toString(16);
}

export function AppProvider({ children }) {
  const [deployments, setDeployments] = useState({});
  const [server, setServer] = useState(undefined);
  const [chainId, setChainIdState] = useState(() => localStorage.getItem("credseal:chain") || null);
  const [wallet, setWallet] = useState({ address: null, chainId: null });
  const [dev, setDev] = useState(() => {
    const v = localStorage.getItem("credseal:dev");
    if (v === "wallet") return null;
    return v !== null ? Number(v) : 0; // local chain: default to the dev council account
  });
  const [ready, setReady] = useState(false);

  const reloadDeployments = useCallback(async () => {
    const d = await fetchDeployments();
    setDeployments(d);
    return d;
  }, []);

  useEffect(() => {
    (async () => {
      const [cfg, d] = await Promise.all([fetchServerConfig(), fetchDeployments()]);
      setServer(cfg);
      setDeployments(d);
      setChainIdState((cur) => {
        if (cur && NETWORKS[cur] && (!NETWORKS[cur].dev || cfg?.devChain !== false)) return cur;
        const preferred = import.meta.env.VITE_DEFAULT_CHAIN;
        if (preferred && NETWORKS[preferred]) return preferred;
        const live = Object.keys(d).find((k) => NETWORKS[k] && !NETWORKS[k].dev);
        return live || Object.keys(d)[0] || "11155111";
      });
      setReady(true);
    })();
  }, []);

  // wallet events
  useEffect(() => {
    const eth = window.ethereum;
    if (!eth) return;
    const sync = async () => {
      try {
        const [accs, cid] = await Promise.all([eth.request({ method: "eth_accounts" }), eth.request({ method: "eth_chainId" })]);
        setWallet({ address: accs[0] || null, chainId: String(parseInt(cid, 16)) });
      } catch {}
    };
    sync();
    eth.on?.("accountsChanged", sync);
    eth.on?.("chainChanged", sync);
    return () => {
      eth.removeListener?.("accountsChanged", sync);
      eth.removeListener?.("chainChanged", sync);
    };
  }, []);

  const setChainId = (id) => {
    localStorage.setItem("credseal:chain", String(id));
    setChainIdState(String(id));
  };
  const chooseDev = (index) => {
    if (index === null) localStorage.setItem("credseal:dev", "wallet");
    else localStorage.setItem("credseal:dev", String(index));
    setDev(index);
  };

  const network = chainId ? NETWORKS[chainId] : null;
  const isDevChain = !!network?.dev;
  const registry = chainId ? deployments[chainId]?.registry || null : null;
  const usingDev = isDevChain && dev !== null;
  const account = usingDev ? devWallet(dev).address : wallet.address;

  const connect = useCallback(async () => {
    if (!window.ethereum) throw new Error("No browser wallet found. Install MetaMask (metamask.io) or open this page in a wallet's browser.");
    const accs = await window.ethereum.request({ method: "eth_requestAccounts" });
    const cid = await window.ethereum.request({ method: "eth_chainId" });
    setWallet({ address: accs[0], chainId: String(parseInt(cid, 16)) });
    return accs[0];
  }, []);

  const ensureWalletChain = useCallback(async (id) => {
    const eth = window.ethereum;
    const want = hexChain(id);
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: want }] });
    } catch (e) {
      if (e?.code !== 4902 && e?.data?.originalError?.code !== 4902) throw e;
      const n = NETWORKS[id];
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [{ chainId: want, chainName: n.name, rpcUrls: [n.rpc], nativeCurrency: n.currency, blockExplorerUrls: n.explorer ? [n.explorer] : [] }],
      });
    }
  }, []);

  /** A signer on the active network: dev account on the local chain, otherwise the browser wallet. */
  const getSigner = useCallback(async () => {
    if (usingDev) return devWallet(dev);
    if (!window.ethereum) throw new Error("Connect a wallet to sign transactions. Install MetaMask (metamask.io) if you don't have one.");
    if (!wallet.address) await connect();
    if (wallet.chainId !== String(chainId)) await ensureWalletChain(chainId);
    return new BrowserProvider(window.ethereum).getSigner();
  }, [usingDev, dev, wallet, chainId, connect, ensureWalletChain]);

  const registryContract = useCallback(
    async (withSigner = false) => {
      if (!registry) throw new Error(`CredSeal isn't deployed on ${network?.name || "this network"} yet. Open Setup to deploy it.`);
      return registryAt(chainId, registry, withSigner ? await getSigner() : undefined);
    },
    [registry, chainId, network, getSigner],
  );

  const value = useMemo(
    () => ({ ready, server, deployments, reloadDeployments, chainId, setChainId, network, isDevChain, registry, wallet, account, dev, usingDev, chooseDev, connect, getSigner, registryContract, ensureWalletChain }),
    [ready, server, deployments, reloadDeployments, chainId, network, isDevChain, registry, wallet, account, dev, usingDev, connect, getSigner, registryContract, ensureWalletChain],
  );
  return createElement(Ctx.Provider, { value }, children);
}

/** Roles of an address on the active registry. */
export function useRoles(address) {
  const { registry, chainId } = useApp();
  const [roles, setRoles] = useState(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setRoles(null);
    if (!registry || !address) return;
    const reg = registryAt(chainId, registry);
    Promise.all([reg.hasRole(ADMIN_ROLE, address), reg.hasRole(ACCREDITOR_ROLE, address), reg.getIssuer(address)])
      .then(([admin, accreditor, issuer]) => live && setRoles({ admin, accreditor, issuer, status: issuerStatus(issuer) }))
      .catch(() => live && setRoles({ error: true }));
    return () => {
      live = false;
    };
  }, [registry, chainId, address, tick]);
  return [roles, () => setTick((t) => t + 1)];
}

/** Deploy a fresh registry from the connected wallet. */
export async function deployRegistry(signer) {
  const factory = new ContractFactory(ABI, ARTIFACT.bytecode, signer);
  const admin = await signer.getAddress();
  const c = await factory.deploy(admin);
  const tx = c.deploymentTransaction();
  const rcpt = await tx.wait();
  return { address: await c.getAddress(), tx: tx.hash, admin, block: rcpt.blockNumber };
}

// ───────────── formatting helpers ─────────────
export const short = (a, n = 6) => (a ? `${a.slice(0, n)}…${a.slice(-4)}` : "");
export const fmtTime = (secs) => (secs ? new Date(Number(secs) * 1000).toLocaleString() : "—");
export function explorerLink(chainId, kind, value) {
  const base = NETWORKS[String(chainId)]?.explorer;
  return base ? `${base}/${kind}/${value}` : null;
}

export function issuerStatus(i) {
  if (!i || !i.exists) return { key: "unknown", label: "Unregistered" };
  if (Number(i.accreditedFrom) === 0) return { key: "self", label: "Applied · not accredited" };
  if (Number(i.accreditedUntil) !== 0) return { key: "suspended", label: "Accreditation suspended" };
  return { key: "accredited", label: "Accredited" };
}

/** Turn an ethers / wallet error into a sentence a human can read. */
export function explainError(e) {
  if (e?.code === "ACTION_REJECTED" || e?.code === 4001 || e?.info?.error?.code === 4001) return "You rejected the request in your wallet.";
  let name = e?.revert?.name;
  if (!name) {
    const data = [e?.data, e?.info?.error?.data, e?.info?.error?.data?.data, e?.error?.data].find((d) => typeof d === "string" && d.startsWith("0x"));
    try {
      name = data ? iface.parseError(data)?.name : undefined;
    } catch {}
  }
  const map = {
    NotBatchIssuer: "Only the institution that issued this batch (or its registered staff) can revoke it.",
    NotAuthorized: "This wallet is not registered as staff for that institution.",
    AlreadyAccredited: "This institution is already accredited.",
    NotCurrentlyAccredited: "This institution is not currently accredited.",
    BatchExists: "This batch was already anchored.",
    AlreadyRevoked: "Already revoked.",
    InvalidProof: "The Merkle proof does not match the batch.",
    AccessControlUnauthorizedAccount: "Your wallet doesn't have the required role (accreditation body or admin).",
  };
  if (name && map[name]) return map[name];
  const msg = e?.shortMessage || e?.message || String(e);
  if (/insufficient funds/i.test(msg)) return "Your wallet doesn't have enough funds for gas on this network. Get free testnet funds from the faucet linked on the Setup page.";
  if (/Failed to fetch|ECONNREFUSED|could not coalesce|network/i.test(msg)) return "Cannot reach the blockchain network. Check your connection or try again.";
  return msg;
}
