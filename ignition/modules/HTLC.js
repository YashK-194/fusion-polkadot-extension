const { buildModule } = require("@nomicfoundation/hardhat-ignition/modules");

module.exports = buildModule("FusionProtocolModule", (m) => {
  // Deploy LimitOrderProtocol
  const limitOrderProtocol = m.contract("LimitOrderProtocol");

  // Deploy EscrowFactory
  const escrowFactory = m.contract("EscrowFactory");

  // Deploy MockTokens for testing
  const mockTokenA = m.contract("MockToken", [
    "Token A",
    "TKNA",
    18,
    m.bigint(1000000n * 10n ** 18n), // 1M tokens
  ]);

  const mockTokenB = m.contract("MockToken", [
    "Token B",
    "TKNB",
    18,
    m.bigint(1000000n * 10n ** 18n), // 1M tokens
  ]);

  return {
    limitOrderProtocol,
    escrowFactory,
    mockTokenA,
    mockTokenB,
  };
});
