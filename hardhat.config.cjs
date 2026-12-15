require("@nomicfoundation/hardhat-toolbox");
const NETS = require("./web/src/config/networks.json");

// Command-line deployment to a public network is optional: the web app can also deploy the
// registry straight from your browser wallet (Setup page). If you use this path, set DEPLOYER_KEY
// in your own shell to a throwaway testnet key. Never commit it.
const key = process.env.DEPLOYER_KEY;
const pub = (chainId, envRpc) => ({ url: process.env[envRpc] || NETS[chainId].rpc, chainId: Number(chainId), accounts: key ? [key] : [] });

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: { version: "0.8.24", settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "cancun" } },
  networks: {
    localhost: { url: "http://127.0.0.1:8545" },
    sepolia: pub("11155111", "SEPOLIA_RPC_URL"),
    baseSepolia: pub("84532", "BASE_SEPOLIA_RPC_URL"),
    amoy: pub("80002", "AMOY_RPC_URL"),
  },
};
