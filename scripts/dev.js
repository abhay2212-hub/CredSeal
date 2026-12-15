// One command for the whole demo: local chain -> deploy + seed -> web app.
//   npm run dev
import { spawn } from "node:child_process";

const isWin = process.platform === "win32";
const children = [];

function run(cmd, args, opts = {}) {
  const env = { ...process.env, HARDHAT_DISABLE_TELEMETRY_PROMPT: "true", CREDSEAL_DEV: "1" };
  // One command string (not cmd + args) when a shell is needed: avoids Node's DEP0190 warning on Windows.
  const child = isWin ? spawn([cmd, ...args].join(" "), { stdio: "inherit", shell: true, env, ...opts }) : spawn(cmd, args, { stdio: "inherit", env, ...opts });
  children.push(child);
  return child;
}

async function waitForChain(url = "http://127.0.0.1:8545", timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) });
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Local chain did not start");
}

function shutdown() {
  for (const c of children) {
    try {
      if (isWin) spawn("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore" });
      else c.kill("SIGTERM");
    } catch {}
  }
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

console.log("▶ Starting local Ethereum chain (Hardhat)…");
run("npx", ["hardhat", "node"], { stdio: ["ignore", "ignore", "inherit"] });
await waitForChain();
console.log("▶ Deploying CredentialRegistry and seeding demo data…");
await new Promise((resolve, reject) => {
  const d = run("npx", ["hardhat", "run", "scripts/deploy.js", "--network", "localhost"]);
  d.on("exit", (code) => (code === 0 ? resolve() : reject(new Error("deploy failed"))));
});
await new Promise((resolve) => run("node", ["scripts/export-abi.js"]).on("exit", resolve));
console.log("▶ Starting CredSeal server (API on :8787)…");
run("node", ["server/index.js"]);
// once the API is up, rebuild test samples so they include short encrypted links + QR
(async () => {
  for (let i = 0; i < 40; i++) {
    if (await fetch("http://localhost:8787/api/health").then((r) => r.ok).catch(() => false)) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  run("node", ["scripts/samples.js"]);
})();
console.log("▶ Starting web app…");
run("npx", ["vite", "web", "--port", "5173", "--strictPort"]);
