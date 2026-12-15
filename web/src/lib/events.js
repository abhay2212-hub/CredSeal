// Reads the registry's on-chain event history in chunks (public RPCs cap the block range per query).
import { Interface } from "ethers";
import { ABI, readProvider } from "./chain.js";

const iface = new Interface(ABI);
const CHUNK = 9000;
const MAX_CHUNKS = 40;

export async function fetchEvents(chainId, registry, fromBlock) {
  const p = readProvider(chainId);
  const latest = await p.getBlockNumber();
  let start = fromBlock ?? Math.max(0, latest - CHUNK * MAX_CHUNKS);
  start = Math.max(start, latest - CHUNK * MAX_CHUNKS);
  const logs = [];
  for (let from = start; from <= latest; from += CHUNK) {
    const last = from + CHUNK - 1 >= latest;
    // the final chunk goes to "latest" so a just-mined transaction is never missed by a cached block number
    const part = await p.getLogs({ address: registry, fromBlock: from, toBlock: last ? "latest" : from + CHUNK - 1 });
    logs.push(...part);
  }
  const blockTimes = new Map();
  const out = [];
  for (const l of logs) {
    let parsed;
    try {
      parsed = iface.parseLog(l);
    } catch {
      continue;
    }
    if (!parsed) continue;
    out.push({ name: parsed.name, args: parsed.args, block: l.blockNumber, tx: l.transactionHash, index: l.index });
  }
  // timestamps for the most recent 60 events only (each costs an RPC call)
  for (const e of out.slice(-60)) {
    if (!blockTimes.has(e.block)) blockTimes.set(e.block, (await p.getBlock(e.block))?.timestamp);
    e.time = blockTimes.get(e.block);
  }
  return out.sort((a, b) => b.block - a.block || b.index - a.index);
}

/** Current set of addresses holding a role, rebuilt from RoleGranted/RoleRevoked events. */
export function roleHolders(events, role) {
  const set = new Map();
  for (const e of [...events].reverse()) {
    if (e.name === "RoleGranted" && e.args.role === role) set.set(e.args.account.toLowerCase(), e.args.account);
    if (e.name === "RoleRevoked" && e.args.role === role) set.delete(e.args.account.toLowerCase());
  }
  return [...set.values()];
}

export function describeEvent(e) {
  const a = e.args;
  switch (e.name) {
    case "IssuerAccredited": return `Accredited ${a.name}`;
    case "IssuerSuspended": return `Suspended institution ${a.issuer.slice(0, 8)}… — “${a.reason}”`;
    case "IssuerProfileClaimed": return `${a.name} applied for accreditation`;
    case "BatchAnchored": return `Anchored “${a.label}” (${a.count} credential${Number(a.count) === 1 ? "" : "s"})`;
    case "BatchRevoked": return `Revoked a whole batch — “${a.reason}”`;
    case "CredentialRevoked": return `Revoked one credential — “${a.reason}”`;
    case "OperatorSet": return `${a.allowed ? "Added" : "Removed"} staff wallet ${a.operator.slice(0, 8)}…`;
    case "RoleGranted": return `Granted role to ${a.account.slice(0, 8)}…`;
    case "RoleRevoked": return `Revoked role from ${a.account.slice(0, 8)}…`;
    default: return e.name;
  }
}
