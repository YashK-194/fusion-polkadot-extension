const express = require("express");
const cors = require("cors");
require("dotenv").config();

const app = express();
const PORT = process.env.RELAY_PORT || 3001;
const HOST = process.env.RELAY_HOST || "localhost";

// Middleware
app.use(
  cors({
    origin: process.env.ENABLE_CORS === "true" ? "*" : false,
  })
);
app.use(express.json());

// Health check endpoint
app.get("/health", (req, res) => {
  res.json({
    status: "healthy",
    service: "1inch Fusion+ Relay",
    timestamp: new Date().toISOString(),
  });
});

// API Documentation endpoint
app.get("/", (req, res) => {
  res.json({
    service: "1inch Fusion+ Protocol Relay Server",
    version: "1.0.0",
    endpoints: {
      "GET /health": "Health check",
      "GET /balances": "Get account balances",
      "POST /orders": "Create new order",
      "POST /escrow": "Create escrow contract",
      "POST /orders/:orderHash/fill": "Fill an order",
      "POST /escrow/:escrowAddress/withdraw": "Withdraw from escrow",
      "POST /demo/swap": "Run demo swap",
      "POST /tokens/faucet": "Mint test tokens",
    },
    documentation: "See relay/relay.ts for implementation details",
  });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error("Unhandled error:", err);
  res.status(500).json({
    success: false,
    error: "Internal server error",
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: "Endpoint not found",
  });
});

// Start server
app.listen(PORT, HOST, () => {
  console.log(`🚀 Fusion+ Relay Server running on http://${HOST}:${PORT}`);
  console.log("📋 Available endpoints:");
  console.log("  GET  / - API documentation");
  console.log("  GET  /health - Health check");
  console.log("");
  console.log(
    "ℹ️  Note: Full relay functionality requires TypeScript compilation"
  );
  console.log("   Run: npm run relay:demo for TypeScript relay demonstration");
});

// Graceful shutdown
process.on("SIGINT", () => {
  console.log("\n👋 Shutting down Fusion+ Relay Server...");
  process.exit(0);
});

process.on("SIGTERM", () => {
  console.log("\n👋 Shutting down Fusion+ Relay Server...");
  process.exit(0);
});

module.exports = app;
