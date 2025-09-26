# 1inch Fusion+ Protocol - Moonbeam Implementation

A complete implementation of the 1inch Fusion+ protocol for cross-chain swaps on Moonbeam/Moonbase Alpha, featuring hashlock-timelock contracts (HTLCs), Dutch auction pricing, and gas optimization.

## 🌟 Features

- **Cross-Chain Limit Orders**: Create and execute orders across different blockchain networks
- **Atomic Swaps**: Secure cross-chain token swaps using hashlock-timelock contracts
- **Dutch Auction Pricing**: Dynamic pricing that decreases over time
- **Gas Optimization**: Intelligent gas fee calculation and execution timing
- **Relay Service**: Off-chain orchestration of cross-chain operations
- **Escrow Contracts**: Secure fund holding during swap execution
- **Multi-Chain Support**: Designed for Ethereum ↔ Moonbeam swaps

## 🏗 Architecture

```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│   Source Chain  │    │  Relay Service  │    │  Moonbeam Chain │
│                 │    │                 │    │                 │
│  ┌─────────────┐│    │ ┌─────────────┐ │    │ ┌─────────────┐ │
│  │   Escrow    ││◄───┤ │ Order       │ ├───►│ │ LimitOrder  │ │
│  │  Contract   ││    │ │ Orchestrator│ │    │ │ Protocol    │ │
│  └─────────────┘│    │ └─────────────┘ │    │ └─────────────┘ │
└─────────────────┘    └─────────────────┘    └─────────────────┘
```

## 📦 Smart Contracts

### Core Contracts

- **LimitOrderProtocol.sol**: Main protocol for order management
- **EscrowFactory.sol**: Factory for creating escrow contracts
- **Escrow.sol**: Individual escrow contracts for atomic swaps
- **Extensions.sol**: Dutch auction and gas optimization features

### Test Contracts

- **MockToken.sol**: ERC20 tokens for testing

## 🚀 Quick Start

### Prerequisites

- Node.js v16+ and npm
- Git

### Installation

1. **Clone and install dependencies**

```bash
git clone <your-repo>
cd fusion-polkadot-extension
npm install
```

2. **Environment Setup**

```bash
cp .env.example .env
# Edit .env with your private keys and RPC URLs
```

3. **Compile Contracts**

```bash
npm run compile
```

4. **Run Tests**

```bash
npm test
```

5. **Deploy to Moonbase Alpha**

```bash
npm run deploy:moonbase
```

## 🔧 Configuration

### Environment Variables (.env)

```bash
# Network Configuration
MOONBASE_RPC_URL=https://rpc.api.moonbase.moonbeam.network
PRIVATE_KEY=your_private_key_here
MOONBEAM_API_KEY=your_api_key_here

# Relay Configuration
RELAY_PORT=3001
DEFAULT_TIMELOCK_DURATION=3600
```

### Network Configuration

The project supports:

- **Moonbase Alpha** (Testnet): ChainID 1287
- **Moonbeam** (Mainnet): ChainID 1284
- **Local Hardhat**: ChainID 1337

## 🔄 Usage

### 1. Deploy Contracts

```bash
# Deploy to Moonbase Alpha testnet
npm run deploy:moonbase

# Deploy to Moonbeam mainnet
npm run deploy:moonbeam
```

### 2. Start Relay Service

```bash
# Development mode with demo
npm run relay:demo

# Production server
npm run relay:start
```

### 3. Create Cross-Chain Order

Using the relay service:

```typescript
const relay = new FusionPlusRelay();

const { orderHash, secret } = await relay.createOrder({
  makerAsset: "0x...", // Token to sell
  takerAsset: "0x...", // Token to buy
  makingAmount: "1000000000000000000", // 1 token
  takingAmount: "1000000000000000000", // 1 token
  timelock: Math.floor(Date.now() / 1000) + 3600, // 1 hour
  incentiveFee: "100000000000000000", // 0.1 token
});
```

## 🧪 Testing

### Run All Tests

```bash
npm test
```

### Test Coverage

```bash
npm run test:coverage
```

## 📁 Project Structure

```
fusion-polkadot-extension/
├── contracts/               # Smart contracts
│   ├── LimitOrderProtocol.sol
│   ├── MockToken.sol
│   └── Extensions.sol
├── relay/                   # Off-chain relay service
│   ├── relay.ts            # Main relay logic
│   ├── server.ts           # HTTP API server
│   └── server.js           # JavaScript version
├── scripts/                 # Deployment scripts
│   └── deployOnMoonbase.js
├── test/                   # Test files
│   ├── LimitOrderProtocol.test.js
│   └── RelayIntegration.test.js
├── ignition/modules/       # Hardhat Ignition modules
└── README.md
```

## 🛡 Security Features

- **Reentrancy Protection**: All state-changing functions protected
- **Timelock Mechanisms**: Prevents fund lockup with recovery options
- **Whitelist Support**: Restrict resolvers for sensitive orders
- **Hashlock Security**: Atomic swaps with cryptographic guarantees
- **Recovery Mechanisms**: Resolver fund recovery after extended timeouts

## 🚨 Important Notes

### For Production Use:

1. **Never commit private keys** - Use hardware wallets or secure key management
2. **Test thoroughly** on Moonbase Alpha before mainnet deployment
3. **Monitor gas prices** - Cross-chain operations can be expensive
4. **Set appropriate timelocks** - Balance security vs. user experience

### Current Status:

✅ Core protocol implementation
✅ Atomic swap mechanics  
✅ Relay service architecture
✅ Comprehensive test suite
✅ Moonbase Alpha deployment ready
🔄 Dutch auction features (in progress)
🔄 Advanced gas optimization
📋 Multi-chain resolver network (planned)

## 📄 License

This project is licensed under the MIT License.

---

**⚠️ Disclaimer**: This is experimental software. Use at your own risk. Always test thoroughly before using real funds.
