const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("LimitOrderProtocol", function () {
  let limitOrderProtocol;
  let escrowFactory;
  let mockTokenA;
  let mockTokenB;
  let owner;
  let resolver;
  let user;
  let otherAccount;

  beforeEach(async function () {
    [owner, resolver, user, otherAccount] = await ethers.getSigners();

    // Deploy MockTokens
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

    // Deploy LimitOrderProtocol
    const LimitOrderProtocol =
      await ethers.getContractFactory("LimitOrderProtocol");
    limitOrderProtocol = await LimitOrderProtocol.deploy();

    // Deploy EscrowFactory
    const EscrowFactory = await ethers.getContractFactory("EscrowFactory");
    escrowFactory = await EscrowFactory.deploy();

    // Authorize resolver
    await escrowFactory.setResolverAuthorization(resolver.address, true);

    // Distribute tokens for testing
    await mockTokenA.transfer(user.address, ethers.parseEther("10000"));
    await mockTokenB.transfer(resolver.address, ethers.parseEther("10000"));
  });

  describe("Order Creation", function () {
    it("Should create an order successfully", async function () {
      const timelock = (await time.latest()) + 3600; // 1 hour from now
      const secret = ethers.keccak256(ethers.randomBytes(32));
      const hashlock = ethers.keccak256(secret);

      const order = {
        maker: user.address,
        makerAsset: await mockTokenA.getAddress(),
        takerAsset: await mockTokenB.getAddress(),
        makingAmount: ethers.parseEther("100"),
        takingAmount: ethers.parseEther("100"),
        hashlock: hashlock,
        timelock: timelock,
        publicCancellationTime: 0,
        whitelist: [],
        incentiveFee: ethers.parseEther("1"),
        multiFill: false,
      };

      const recoveryFee = ethers.parseEther("1");

      // Approve tokens
      await mockTokenA.connect(user).approve(
        await limitOrderProtocol.getAddress(),
        ethers.parseEther("102") // makingAmount + recoveryFee + extra
      );

      // Create order
      const tx = await limitOrderProtocol
        .connect(user)
        .createOrder(order, recoveryFee);
      const receipt = await tx.wait();

      // Check events
      const orderCreatedEvent = receipt.logs?.find((log) => {
        try {
          const decoded = limitOrderProtocol.interface.parseLog(log);
          return decoded.name === "OrderCreated";
        } catch (e) {
          return false;
        }
      });
      expect(orderCreatedEvent).to.not.be.undefined;

      // Verify order hash
      const orderHash = await limitOrderProtocol.getOrderHash(order);
      const decodedEvent =
        limitOrderProtocol.interface.parseLog(orderCreatedEvent);
      expect(decodedEvent.args.orderHash).to.equal(orderHash);
    });

    it("Should fail to create order with invalid parameters", async function () {
      const timelock = (await time.latest()) - 1; // Past timelock
      const hashlock = ethers.keccak256(ethers.randomBytes(32));

      const order = {
        maker: user.address,
        makerAsset: await mockTokenA.getAddress(),
        takerAsset: await mockTokenB.getAddress(),
        makingAmount: ethers.parseEther("100"),
        takingAmount: ethers.parseEther("100"),
        hashlock: hashlock,
        timelock: timelock,
        publicCancellationTime: 0,
        whitelist: [],
        incentiveFee: ethers.parseEther("1"),
        multiFill: false,
      };

      await expect(
        limitOrderProtocol.connect(user).createOrder(order, 0)
      ).to.be.revertedWith("Invalid timelock");
    });
  });

  describe("Order Filling", function () {
    let order;
    let secret;
    let orderHash;
    const recoveryFee = ethers.parseEther("1");

    beforeEach(async function () {
      const timelock = (await time.latest()) + 3600;
      secret = ethers.randomBytes(32);
      const hashlock = ethers.keccak256(secret);

      order = {
        maker: user.address,
        makerAsset: await mockTokenA.getAddress(),
        takerAsset: await mockTokenB.getAddress(),
        makingAmount: ethers.parseEther("100"),
        takingAmount: ethers.parseEther("100"),
        hashlock: hashlock,
        timelock: timelock,
        publicCancellationTime: 0,
        whitelist: [],
        incentiveFee: ethers.parseEther("1"),
        multiFill: false,
      };

      // Approve and create order
      await mockTokenA
        .connect(user)
        .approve(
          await limitOrderProtocol.getAddress(),
          ethers.parseEther("102")
        );

      await limitOrderProtocol.connect(user).createOrder(order, recoveryFee);
      orderHash = await limitOrderProtocol.getOrderHash(order);
    });

    it("Should fill order with correct secret", async function () {
      const resolverBalanceBefore = await mockTokenA.balanceOf(
        resolver.address
      );

      await limitOrderProtocol.connect(resolver).fillOrder(orderHash, secret);

      const resolverBalanceAfter = await mockTokenA.balanceOf(resolver.address);
      expect(resolverBalanceAfter - resolverBalanceBefore).to.equal(
        ethers.parseEther("100")
      );

      // Check if order is marked as filled
      expect(await limitOrderProtocol.filled(orderHash)).to.be.true;
    });

    it("Should fail to fill with wrong secret", async function () {
      const wrongSecret = ethers.randomBytes(32);

      await expect(
        limitOrderProtocol.connect(resolver).fillOrder(orderHash, wrongSecret)
      ).to.be.revertedWith("Invalid secret");
    });

    it("Should fail to fill expired order", async function () {
      // Fast forward past timelock
      await time.increase(3700);

      await expect(
        limitOrderProtocol.connect(resolver).fillOrder(orderHash, secret)
      ).to.be.revertedWith("Order expired");
    });
  });

  describe("Order Cancellation", function () {
    let order;
    let secret;
    let orderHash;

    beforeEach(async function () {
      const timelock = (await time.latest()) + 3600;
      secret = ethers.randomBytes(32);
      const hashlock = ethers.keccak256(secret);

      order = {
        maker: user.address,
        makerAsset: await mockTokenA.getAddress(),
        takerAsset: await mockTokenB.getAddress(),
        makingAmount: ethers.parseEther("100"),
        takingAmount: ethers.parseEther("100"),
        hashlock: hashlock,
        timelock: timelock,
        publicCancellationTime: 0,
        whitelist: [],
        incentiveFee: ethers.parseEther("1"),
        multiFill: false,
      };

      await mockTokenA
        .connect(user)
        .approve(
          await limitOrderProtocol.getAddress(),
          ethers.parseEther("102")
        );

      await limitOrderProtocol
        .connect(user)
        .createOrder(order, ethers.parseEther("1"));
      orderHash = await limitOrderProtocol.getOrderHash(order);
    });

    it("Should allow maker to cancel after timelock", async function () {
      // Fast forward past timelock
      await time.increase(3700);

      const userBalanceBefore = await mockTokenA.balanceOf(user.address);

      await limitOrderProtocol.connect(user).cancelOrder(orderHash);

      const userBalanceAfter = await mockTokenA.balanceOf(user.address);
      expect(userBalanceAfter - userBalanceBefore).to.equal(
        ethers.parseEther("101") // makingAmount + recoveryFee
      );

      expect(await limitOrderProtocol.cancelled(orderHash)).to.be.true;
    });

    it("Should fail to cancel before timelock", async function () {
      await expect(
        limitOrderProtocol.connect(user).cancelOrder(orderHash)
      ).to.be.revertedWith("Cannot cancel yet");
    });
  });

  describe("EscrowFactory", function () {
    it("Should create escrow contract", async function () {
      const orderHash = ethers.keccak256(ethers.randomBytes(32));
      const hashlock = ethers.keccak256(ethers.randomBytes(32));
      const timelock = (await time.latest()) + 3600;

      // Approve tokens for escrow creation
      await mockTokenB
        .connect(resolver)
        .approve(await escrowFactory.getAddress(), ethers.parseEther("101"));

      const tx = await escrowFactory
        .connect(resolver)
        .createEscrow(
          orderHash,
          await mockTokenB.getAddress(),
          await mockTokenA.getAddress(),
          ethers.parseEther("100"),
          hashlock,
          timelock,
          ethers.parseEther("1"),
          0
        );

      const receipt = await tx.wait();
      const escrowCreatedEvent = receipt.logs?.find((log) => {
        try {
          const decoded = escrowFactory.interface.parseLog(log);
          return decoded.name === "EscrowCreated";
        } catch (e) {
          return false;
        }
      });

      expect(escrowCreatedEvent).to.not.be.undefined;
      const decodedEvent = escrowFactory.interface.parseLog(escrowCreatedEvent);
      expect(decodedEvent.args.orderHash).to.equal(orderHash);
    });

    it("Should fail to create escrow with unauthorized resolver", async function () {
      const orderHash = ethers.keccak256(ethers.randomBytes(32));
      const hashlock = ethers.keccak256(ethers.randomBytes(32));
      const timelock = (await time.latest()) + 3600;

      await expect(
        escrowFactory
          .connect(user)
          .createEscrow(
            orderHash,
            await mockTokenB.getAddress(),
            await mockTokenA.getAddress(),
            ethers.parseEther("100"),
            hashlock,
            timelock,
            ethers.parseEther("1"),
            0
          )
      ).to.be.revertedWith("Not authorized resolver");
    });
  });

  describe("Utility Functions", function () {
    it("Should generate consistent order hashes", async function () {
      const order = {
        maker: user.address,
        makerAsset: await mockTokenA.getAddress(),
        takerAsset: await mockTokenB.getAddress(),
        makingAmount: ethers.parseEther("100"),
        takingAmount: ethers.parseEther("100"),
        hashlock: ethers.keccak256(ethers.randomBytes(32)),
        timelock: (await time.latest()) + 3600,
        publicCancellationTime: 0,
        whitelist: [],
        incentiveFee: ethers.parseEther("1"),
        multiFill: false,
      };

      const hash1 = await limitOrderProtocol.getOrderHash(order);
      const hash2 = await limitOrderProtocol.getOrderHash(order);

      expect(hash1).to.equal(hash2);
    });
  });
});
