const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");
const fs = require("fs");

describe("Relay Service Integration", function () {
  let limitOrderProtocol;
  let escrowFactory;
  let mockTokenA;
  let mockTokenB;
  let owner;
  let resolver;
  let user;

  before(async function () {
    [owner, resolver, user] = await ethers.getSigners();

    // Deploy contracts
    const MockToken = await ethers.getContractFactory("MockToken");
    mockTokenA = await MockToken.deploy(
      "Token A",
      "TKNA",
      18,
      ethers.parseEther("1000000")
    );
    mockTokenB = await MockToken.deploy(
      "Token B",
      "TKNB",
      18,
      ethers.parseEther("1000000")
    );

    const LimitOrderProtocol =
      await ethers.getContractFactory("LimitOrderProtocol");
    limitOrderProtocol = await LimitOrderProtocol.deploy();

    const EscrowFactory = await ethers.getContractFactory("EscrowFactory");
    escrowFactory = await EscrowFactory.deploy();

    await escrowFactory.setResolverAuthorization(resolver.address, true);

    // Distribute tokens
    await mockTokenA.transfer(user.address, ethers.parseEther("10000"));
    await mockTokenB.transfer(resolver.address, ethers.parseEther("10000"));

    // Create deployment config for relay service
    const deploymentConfig = {
      network: "hardhat",
      limitOrderProtocol: await limitOrderProtocol.getAddress(),
      escrowFactory: await escrowFactory.getAddress(),
      mockTokenA: await mockTokenA.getAddress(),
      mockTokenB: await mockTokenB.getAddress(),
      deployer: owner.address,
    };

    fs.writeFileSync(
      "deployment.json",
      JSON.stringify(deploymentConfig, null, 2)
    );
  });

  it("Should simulate complete cross-chain swap flow", async function () {
    // This test simulates what the relay service would do
    const timelock = (await time.latest()) + 3600; // 1 hour from now
    const secret = ethers.randomBytes(32);
    const hashlock = ethers.keccak256(secret);

    // Step 1: Create order on Moonbeam (simulated)
    const order = {
      maker: user.address,
      makerAsset: await mockTokenA.getAddress(),
      takerAsset: await mockTokenB.getAddress(),
      makingAmount: ethers.parseEther("10"),
      takingAmount: ethers.parseEther("10"),
      hashlock: hashlock,
      timelock: timelock,
      publicCancellationTime: 0,
      whitelist: [],
      incentiveFee: ethers.parseEther("0.1"),
      multiFill: false,
    };

    const recoveryFee = ethers.parseEther("1");

    // User approves and creates order
    await mockTokenA
      .connect(user)
      .approve(await limitOrderProtocol.getAddress(), ethers.parseEther("12"));

    const createTx = await limitOrderProtocol
      .connect(user)
      .createOrder(order, recoveryFee);
    const createReceipt = await createTx.wait();

    const orderHash = await limitOrderProtocol.getOrderHash(order);

    // Step 2: Resolver creates escrow on destination chain
    await mockTokenB
      .connect(resolver)
      .approve(await escrowFactory.getAddress(), ethers.parseEther("10.1"));

    const escrowTx = await escrowFactory
      .connect(resolver)
      .createEscrow(
        orderHash,
        await mockTokenB.getAddress(),
        await mockTokenA.getAddress(),
        ethers.parseEther("10"),
        hashlock,
        timelock,
        ethers.parseEther("0.1"),
        0
      );

    const escrowReceipt = await escrowTx.wait();
    const escrowCreatedEvent = escrowReceipt.logs?.find((log) => {
      try {
        const decoded = escrowFactory.interface.parseLog(log);
        return decoded.name === "EscrowCreated";
      } catch (e) {
        return false;
      }
    });
    const decodedEvent = escrowFactory.interface.parseLog(escrowCreatedEvent);
    const escrowAddress = decodedEvent.args.escrow;

    // Step 3: Resolver fills the order
    const resolverBalanceBefore = await mockTokenA.balanceOf(resolver.address);
    await limitOrderProtocol.connect(resolver).fillOrder(orderHash, secret);
    const resolverBalanceAfter = await mockTokenA.balanceOf(resolver.address);

    expect(resolverBalanceAfter - resolverBalanceBefore).to.equal(
      ethers.parseEther("10")
    );

    // Step 4: User withdraws from escrow
    const Escrow = await ethers.getContractFactory("Escrow");
    const escrowContract = Escrow.attach(escrowAddress);

    const userBalanceBefore = await mockTokenB.balanceOf(user.address);
    await escrowContract.connect(user).withdraw(secret);
    const userBalanceAfter = await mockTokenB.balanceOf(user.address);

    expect(userBalanceAfter - userBalanceBefore).to.equal(
      ethers.parseEther("10")
    );

    // Verify final states
    expect(await limitOrderProtocol.filled(orderHash)).to.be.true;
    expect(await escrowContract.withdrawn()).to.be.true;
  });

  after(function () {
    // Clean up deployment file
    if (fs.existsSync("deployment.json")) {
      fs.unlinkSync("deployment.json");
    }
  });
});
