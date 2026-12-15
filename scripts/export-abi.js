// Copies the compiled ABI + bytecode into the web app so the browser can read AND deploy the registry.
import fs from "node:fs";
import path from "node:path";
const art = JSON.parse(fs.readFileSync(path.resolve("artifacts/contracts/CredentialRegistry.sol/CredentialRegistry.json"), "utf8"));
fs.mkdirSync("web/src/contracts", { recursive: true });
fs.writeFileSync("web/src/contracts/CredentialRegistry.json", JSON.stringify({ abi: art.abi, bytecode: art.bytecode }));
console.log("Exported ABI + bytecode to web/src/contracts/CredentialRegistry.json");
