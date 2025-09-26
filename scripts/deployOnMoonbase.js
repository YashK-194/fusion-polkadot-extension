const hre = require("hardhat");

async function main() {
  console.log("Deploying 1inch Fusion+ Protocol to Moonbase Alpha...");

  // Get the deployer account
  const [deployer] = await hre.ethers.getSigners();
  console.log("Deploying contracts with account:", deployer.address);

  const balance = await hre.ethers.provider.getBalance(deployer.address);
  console.log("Account balance:", hre.ethers.formatEther(balance), "DEV");

  // Deploy LimitOrderProtocol
  console.log("\nDeploying LimitOrderProtocol...");
  const LimitOrderProtocol = await hre.ethers.getContractFactory(
    "LimitOrderProtocol"
  );
  const limitOrderProtocol = await LimitOrderProtocol.deploy();
  await limitOrderProtocol.waitForDeployment();
  console.log(
    "LimitOrderProtocol deployed to:",
    await limitOrderProtocol.getAddress()
  );

  // Deploy EscrowFactory
  console.log("\nDeploying EscrowFactory...");
  const EscrowFactory = await hre.ethers.getContractFactory("EscrowFactory");
  const escrowFactory = await EscrowFactory.deploy();
  await escrowFactory.waitForDeployment();
  console.log("EscrowFactory deployed to:", await escrowFactory.getAddress());

  // Deploy MockToken for testing
  console.log("\nDeploying MockToken...");
  const MockToken = await hre.ethers.getContractFactory("MockToken");
  const mockTokenA = await MockToken.deploy(
    "Token A",
    "TKNA",
    18,
    hre.ethers.parseEther("1000000")
  );
  await mockTokenA.waitForDeployment();
  console.log("MockToken A deployed to:", await mockTokenA.getAddress());

  const mockTokenB = await MockToken.deploy(
    "Token B",
    "TKNB",
    18,
    hre.ethers.parseEther("1000000")
  );
  await mockTokenB.waitForDeployment();
  console.log("MockToken B deployed to:", await mockTokenB.getAddress());

  // Authorize deployer as resolver in EscrowFactory
  console.log("\nAuthorizing deployer as resolver...");
  await escrowFactory.setResolverAuthorization(deployer.address, true);
  console.log("Deployer authorized as resolver");

  // Transfer some tokens to deployer for testing
  console.log("\nTransferring tokens to deployer for testing...");
  await mockTokenA.transfer(deployer.address, hre.ethers.parseEther("10000"));
  await mockTokenB.transfer(deployer.address, hre.ethers.parseEther("10000"));

  console.log("\n=== Deployment Summary ===");
  console.log("Network: Moonbase Alpha");
  console.log("LimitOrderProtocol:", await limitOrderProtocol.getAddress());
  console.log("EscrowFactory:", await escrowFactory.getAddress());
  console.log("MockToken A:", await mockTokenA.getAddress());
  console.log("MockToken B:", await mockTokenB.getAddress());

  // Save deployment addresses
  const fs = require("fs");
  const deploymentData = {
    network: "moonbase-alpha",
    limitOrderProtocol: await limitOrderProtocol.getAddress(),
    escrowFactory: await escrowFactory.getAddress(),
    mockTokenA: await mockTokenA.getAddress(),
    mockTokenB: await mockTokenB.getAddress(),
    deployer: deployer.address,
  };

  fs.writeFileSync("deployment.json", JSON.stringify(deploymentData, null, 2));
  console.log("\nDeployment addresses saved to deployment.json");

  // Verify contracts if not on local network
  if (hre.network.name !== "hardhat" && hre.network.name !== "localhost") {
    console.log("\nWaiting for block confirmations before verification...");

    // For ethers v6, we need to wait differently
    const deploymentTx = limitOrderProtocol.deploymentTransaction();
    if (deploymentTx) {
      await deploymentTx.wait(6);
    }

    try {
      await hre.run("verify:verify", {
        address: await limitOrderProtocol.getAddress(),
        constructorArguments: [],
      });
      console.log("LimitOrderProtocol verified");
    } catch (error) {
      console.log("LimitOrderProtocol verification failed:", error.message);
    }

    try {
      await hre.run("verify:verify", {
        address: await escrowFactory.getAddress(),
        constructorArguments: [],
      });
      console.log("EscrowFactory verified");
    } catch (error) {
      console.log("EscrowFactory verification failed:", error.message);
    }

    try {
      await hre.run("verify:verify", {
        address: await mockTokenA.getAddress(),
        constructorArguments: [
          "Token A",
          "TKNA",
          18,
          hre.ethers.parseEther("1000000"),
        ],
      });
      console.log("MockToken A verified");
    } catch (error) {
      console.log("MockToken A verification failed:", error.message);
    }

    try {
      await hre.run("verify:verify", {
        address: await mockTokenB.getAddress(),
        constructorArguments: [
          "Token B",
          "TKNB",
          18,
          hre.ethers.parseEther("1000000"),
        ],
      });
      console.log("MockToken B verified");
    } catch (error) {
      console.log("MockToken B verification failed:", error.message);
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
