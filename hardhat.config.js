require("@nomicfoundation/hardhat-toolbox");
// require("@openzeppelin/hardhat-upgrades"); // Commented out until package is installed
require("dotenv").config();

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.19",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  networks: {
    sepolia: {
      url: process.env.SEPOLIA_RPC_URL,
      chainId: 11155111,
      accounts: process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [],
    },
    // Moonbase Alpha Testnet
    moonbase: {
      url: "https://rpc.api.moonbase.moonbeam.network",
      chainId: 1287,
      accounts: process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [],
      gas: 5000000,
      gasPrice: 1000000000, // 1 gwei
    },
    // Moonbeam Mainnet
    moonbeam: {
      url: "https://rpc.api.moonbeam.network",
      chainId: 1284,
      accounts: process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [],
      gas: 5000000,
      gasPrice: 100000000000, // 100 gwei
    },
    // Local development
    hardhat: {
      chainId: 1337,
    },
    localhost: {
      url: "http://127.0.0.1:8545",
      chainId: 1337,
    },
  },
  etherscan: {
    apiKey: {
      moonbaseAlpha: process.env.MOONBEAM_API_KEY || "your-moonbeam-api-key",
      moonbeam: process.env.MOONBEAM_API_KEY || "your-moonbeam-api-key",
    },
  },
  customChains: [
    {
      network: "moonbaseAlpha",
      chainId: 1287,
      urls: {
        apiURL: "https://api-moonbase.moonscan.io/api",
        browserURL: "https://moonbase.moonscan.io",
      },
    },
    {
      network: "moonbeam",
      chainId: 1284,
      urls: {
        apiURL: "https://api-moonbeam.moonscan.io/api",
        browserURL: "https://moonscan.io",
      },
    },
  ],
  mocha: {
    timeout: 40000,
  },
};
