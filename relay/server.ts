import express from 'express';
import cors from 'cors';
import { config } from 'dotenv';
import { FusionPlusRelay } from './relay.js';

config();

const app = express();
const PORT = process.env.RELAY_PORT || 3001;
const HOST = process.env.RELAY_HOST || 'localhost';

// Middleware
app.use(cors({
  origin: process.env.ENABLE_CORS === 'true' ? '*' : false
}));
app.use(express.json());

// Initialize relay service
let relayService: FusionPlusRelay;

try {
  relayService = new FusionPlusRelay();
  console.log('✅ Fusion+ Relay Service initialized successfully');
} catch (error) {
  console.error('❌ Failed to initialize relay service:', error.message);
  process.exit(1);
}

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ 
    status: 'healthy', 
    service: '1inch Fusion+ Relay',
    timestamp: new Date().toISOString()
  });
});

// Get account balances
app.get('/balances', async (req, res) => {
  try {
    await relayService.getBalances();
    res.json({ success: true, message: 'Check console for balance details' });
  } catch (error) {
    console.error('Error fetching balances:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Create a new cross-chain order
app.post('/orders', async (req, res) => {
  try {
    const {
      makerAsset,
      takerAsset,
      makingAmount,
      takingAmount,
      timelock,
      incentiveFee,
      multiFill = false,
      whitelist = []
    } = req.body;

    // Validate required fields
    if (!makerAsset || !takerAsset || !makingAmount || !takingAmount || !timelock || !incentiveFee) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: makerAsset, takerAsset, makingAmount, takingAmount, timelock, incentiveFee'
      });
    }

    const result = await relayService.createOrder({
      makerAsset,
      takerAsset,
      makingAmount,
      takingAmount,
      timelock: parseInt(timelock),
      incentiveFee,
      multiFill,
      whitelist
    });

    res.json({
      success: true,
      data: {
        orderHash: result.orderHash,
        // Note: In production, don't return the secret to clients
        message: 'Order created successfully'
      }
    });
  } catch (error) {
    console.error('Error creating order:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Create an escrow contract
app.post('/escrow', async (req, res) => {
  try {
    const {
      orderHash,
      srcToken,
      dstToken,
      amount,
      hashlock,
      timelock,
      incentiveFee
    } = req.body;

    // Validate required fields
    if (!orderHash || !srcToken || !dstToken || !amount || !hashlock || !timelock || !incentiveFee) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields'
      });
    }

    const escrowAddress = await relayService.createEscrow({
      orderHash,
      srcToken,
      dstToken,
      amount,
      hashlock,
      timelock: parseInt(timelock),
      incentiveFee
    });

    res.json({
      success: true,
      data: {
        escrowAddress,
        message: 'Escrow created successfully'
      }
    });
  } catch (error) {
    console.error('Error creating escrow:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Fill an order
app.post('/orders/:orderHash/fill', async (req, res) => {
  try {
    const { orderHash } = req.params;
    const { secret } = req.body;

    if (!secret) {
      return res.status(400).json({
        success: false,
        error: 'Secret is required'
      });
    }

    const txHash = await relayService.fillOrder(orderHash, secret);

    res.json({
      success: true,
      data: {
        transactionHash: txHash,
        message: 'Order filled successfully'
      }
    });
  } catch (error) {
    console.error('Error filling order:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Withdraw from escrow
app.post('/escrow/:escrowAddress/withdraw', async (req, res) => {
  try {
    const { escrowAddress } = req.params;
    const { secret } = req.body;

    if (!secret) {
      return res.status(400).json({
        success: false,
        error: 'Secret is required'
      });
    }

    const txHash = await relayService.withdrawFromEscrow(escrowAddress, secret);

    res.json({
      success: true,
      data: {
        transactionHash: txHash,
        message: 'Withdrawal successful'
      }
    });
  } catch (error) {
    console.error('Error withdrawing from escrow:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Demonstrate complete swap flow
app.post('/demo/swap', async (req, res) => {
  try {
    await relayService.demonstrateSwap();
    res.json({
      success: true,
      message: 'Demo swap completed successfully. Check console for details.'
    });
  } catch (error) {
    console.error('Error during demo swap:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Mint test tokens
app.post('/tokens/faucet', async (req, res) => {
  try {
    await relayService.mintTestTokens();
    res.json({
      success: true,
      message: 'Test tokens minted successfully'
    });
  } catch (error) {
    console.error('Error minting test tokens:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Error handling middleware
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(500).json({
    success: false,
    error: 'Internal server error'
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: 'Endpoint not found'
  });
});

// Start server
app.listen(PORT, HOST, () => {
  console.log(`🚀 Fusion+ Relay Server running on http://${HOST}:${PORT}`);
  console.log('📋 Available endpoints:');
  console.log('  GET  /health - Health check');
  console.log('  GET  /balances - Get account balances');
  console.log('  POST /orders - Create new order');
  console.log('  POST /escrow - Create escrow contract');
  console.log('  POST /orders/:orderHash/fill - Fill an order');
  console.log('  POST /escrow/:escrowAddress/withdraw - Withdraw from escrow');
  console.log('  POST /demo/swap - Run demo swap');
  console.log('  POST /tokens/faucet - Mint test tokens');
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n👋 Shutting down Fusion+ Relay Server...');
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('\n👋 Shutting down Fusion+ Relay Server...');
  process.exit(0);
});