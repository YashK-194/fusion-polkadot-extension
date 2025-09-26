import { ethers } from 'ethers';
import { config } from 'dotenv';
import * as fs from 'fs';
import { createHash, randomBytes } from 'crypto';

config();

// Contract ABIs (simplified for this example)
const LimitOrderProtocolABI = [
    "function createOrder((address,address,address,uint256,uint256,bytes32,uint256,uint256,address[],uint256,bool) order, uint256 recoveryFee)",
    "function fillOrder(bytes32 orderHash, bytes32 secret)",
    "function fillOrderWithProof(bytes32 orderHash, bytes32 leaf, bytes32[] proof)",
    "function cancelOrder(bytes32 orderHash)",
    "function getOrderHash((address,address,address,uint256,uint256,bytes32,uint256,uint256,address[],uint256,bool) order) view returns (bytes32)",
    "event OrderCreated(bytes32 indexed orderHash, tuple order)",
    "event OrderFilled(bytes32 indexed orderHash, address resolver)"
];

const EscrowFactoryABI = [
    "function createEscrow(bytes32 orderHash, address srcToken, address dstToken, uint256 amount, bytes32 hashlock, uint256 timelock, uint256 incentiveFee, uint256 publicCancellationTime) returns (address)",
    "event EscrowCreated(address indexed escrow, bytes32 indexed orderHash)"
];

const EscrowABI = [
    "function withdraw(bytes32 secret)",
    "function cancel()",
    "event Withdrawn(address indexed user, bytes32 secret)",
    "event Cancelled(address indexed resolver)"
];

const MockTokenABI = [
    "function transfer(address to, uint256 amount) returns (bool)",
    "function transferFrom(address from, address to, uint256 amount) returns (bool)",
    "function approve(address spender, uint256 amount) returns (bool)",
    "function balanceOf(address account) view returns (uint256)",
    "function allowance(address owner, address spender) view returns (uint256)"
];

interface DeploymentConfig {
    network: string;
    limitOrderProtocol: string;
    escrowFactory: string;
    mockTokenA: string;
    mockTokenB: string;
    deployer: string;
}

interface CrossChainOrder {
    maker: string;
    makerAsset: string;
    takerAsset: string;
    makingAmount: string;
    takingAmount: string;
    hashlock: string;
    timelock: number;
    publicCancellationTime: number;
    whitelist: string[];
    incentiveFee: string;
    multiFill: boolean;
}

class FusionPlusRelay {
    private moonbeamProvider: ethers.providers.JsonRpcProvider;
    private sourceProvider: ethers.providers.JsonRpcProvider; // Could be Ethereum or another chain
    private wallet: ethers.Wallet;
    private moonbeamWallet: ethers.Wallet;
    private sourceWallet: ethers.Wallet;
    private deploymentConfig: DeploymentConfig;
    
    constructor() {
        // Initialize providers
        this.moonbeamProvider = new ethers.providers.JsonRpcProvider(
            process.env.MOONBASE_RPC_URL || "https://rpc.api.moonbase.moonbeam.network"
        );
        
        this.sourceProvider = new ethers.providers.JsonRpcProvider(
            process.env.SOURCE_RPC_URL || "https://eth-goerli.public.blastapi.io"
        );
        
        // Initialize wallets
        const privateKey = process.env.PRIVATE_KEY;
        if (!privateKey) {
            throw new Error("PRIVATE_KEY environment variable is required");
        }
        
        this.wallet = new ethers.Wallet(privateKey);
        this.moonbeamWallet = this.wallet.connect(this.moonbeamProvider);
        this.sourceWallet = this.wallet.connect(this.sourceProvider);
        
        // Load deployment configuration
        this.deploymentConfig = JSON.parse(fs.readFileSync('deployment.json', 'utf8'));
    }
    
    /**
     * Generates a random secret and its hash
     */
    generateSecret(): { secret: string; hash: string } {
        const secret = '0x' + randomBytes(32).toString('hex');
        const hash = ethers.utils.keccak256(secret);
        return { secret, hash };
    }
    
    /**
     * Creates a cross-chain order on Moonbeam
     */
    async createOrder(orderParams: {
        makerAsset: string;
        takerAsset: string;
        makingAmount: string;
        takingAmount: string;
        timelock: number;
        incentiveFee: string;
        multiFill?: boolean;
        whitelist?: string[];
    }): Promise<{ orderHash: string; secret: string }> {
        console.log("Creating cross-chain order on Moonbeam...");
        
        const { secret, hash } = this.generateSecret();
        
        const order: CrossChainOrder = {
            maker: this.moonbeamWallet.address,
            makerAsset: orderParams.makerAsset,
            takerAsset: orderParams.takerAsset,
            makingAmount: orderParams.makingAmount,
            takingAmount: orderParams.takingAmount,
            hashlock: hash,
            timelock: orderParams.timelock,
            publicCancellationTime: 0,
            whitelist: orderParams.whitelist || [],
            incentiveFee: orderParams.incentiveFee,
            multiFill: orderParams.multiFill || false
        };
        
        // Connect to LimitOrderProtocol contract
        const lopContract = new ethers.Contract(
            this.deploymentConfig.limitOrderProtocol,
            LimitOrderProtocolABI,
            this.moonbeamWallet
        );
        
        // Connect to token contract for approvals
        const tokenContract = new ethers.Contract(
            orderParams.makerAsset,
            MockTokenABI,
            this.moonbeamWallet
        );
        
        // Calculate total amount needed (making amount + recovery fee)
        const recoveryFee = ethers.utils.parseEther("1"); // 1 token as recovery fee
        const totalAmount = ethers.BigNumber.from(orderParams.makingAmount).add(recoveryFee);
        
        // Approve tokens for the protocol
        console.log("Approving tokens...");
        const approveTx = await tokenContract.approve(lopContract.address, totalAmount);
        await approveTx.wait();
        
        // Create the order
        console.log("Submitting order...");
        const createTx = await lopContract.createOrder(order, recoveryFee);
        const receipt = await createTx.wait();
        
        // Get order hash from events
        const orderCreatedEvent = receipt.events?.find(
            (event: any) => event.event === "OrderCreated"
        );
        
        if (!orderCreatedEvent) {
            throw new Error("OrderCreated event not found");
        }
        
        const orderHash = orderCreatedEvent.args?.orderHash;
        console.log(`Order created with hash: ${orderHash}`);
        
        return { orderHash, secret };
    }
    
    /**
     * Creates an escrow contract on the destination chain
     */
    async createEscrow(params: {
        orderHash: string;
        srcToken: string;
        dstToken: string;
        amount: string;
        hashlock: string;
        timelock: number;
        incentiveFee: string;
    }): Promise<string> {
        console.log("Creating escrow contract...");
        
        const escrowFactory = new ethers.Contract(
            this.deploymentConfig.escrowFactory,
            EscrowFactoryABI,
            this.moonbeamWallet
        );
        
        const tokenContract = new ethers.Contract(
            params.srcToken,
            MockTokenABI,
            this.moonbeamWallet
        );
        
        // Calculate total amount (escrow amount + incentive fee)
        const totalAmount = ethers.BigNumber.from(params.amount).add(params.incentiveFee);
        
        // Approve tokens for escrow creation
        const approveTx = await tokenContract.approve(escrowFactory.address, totalAmount);
        await approveTx.wait();
        
        // Create escrow
        const createTx = await escrowFactory.createEscrow(
            params.orderHash,
            params.srcToken,
            params.dstToken,
            params.amount,
            params.hashlock,
            params.timelock,
            params.incentiveFee,
            0 // publicCancellationTime (0 means only resolver can cancel)
        );
        
        const receipt = await createTx.wait();
        
        // Get escrow address from events
        const escrowCreatedEvent = receipt.events?.find(
            (event: any) => event.event === "EscrowCreated"
        );
        
        if (!escrowCreatedEvent) {
            throw new Error("EscrowCreated event not found");
        }
        
        const escrowAddress = escrowCreatedEvent.args?.escrow;
        console.log(`Escrow created at: ${escrowAddress}`);
        
        return escrowAddress;
    }
    
    /**
     * Fills an order with the provided secret
     */
    async fillOrder(orderHash: string, secret: string): Promise<string> {
        console.log(`Filling order ${orderHash}...`);
        
        const lopContract = new ethers.Contract(
            this.deploymentConfig.limitOrderProtocol,
            LimitOrderProtocolABI,
            this.moonbeamWallet
        );
        
        const fillTx = await lopContract.fillOrder(orderHash, secret);
        const receipt = await fillTx.wait();
        
        console.log(`Order filled in transaction: ${receipt.transactionHash}`);
        return receipt.transactionHash;
    }
    
    /**
     * Withdraws from an escrow contract using the secret
     */
    async withdrawFromEscrow(escrowAddress: string, secret: string): Promise<string> {
        console.log(`Withdrawing from escrow ${escrowAddress}...`);
        
        const escrowContract = new ethers.Contract(
            escrowAddress,
            EscrowABI,
            this.moonbeamWallet
        );
        
        const withdrawTx = await escrowContract.withdraw(secret);
        const receipt = await withdrawTx.wait();
        
        console.log(`Withdrawal completed in transaction: ${receipt.transactionHash}`);
        return receipt.transactionHash;
    }
    
    /**
     * Demonstrates a complete cross-chain swap flow
     */
    async demonstrateSwap(): Promise<void> {
        console.log("=== Starting Cross-Chain Swap Demonstration ===");
        
        try {
            // Step 1: Create an order on Moonbeam
            const { orderHash, secret } = await this.createOrder({
                makerAsset: this.deploymentConfig.mockTokenA,
                takerAsset: this.deploymentConfig.mockTokenB,
                makingAmount: ethers.utils.parseEther("10").toString(),
                takingAmount: ethers.utils.parseEther("10").toString(),
                timelock: Math.floor(Date.now() / 1000) + 3600, // 1 hour from now
                incentiveFee: ethers.utils.parseEther("0.1").toString(),
                multiFill: false
            });
            
            // Wait a bit for the transaction to be confirmed
            await new Promise(resolve => setTimeout(resolve, 5000));
            
            // Step 2: Create an escrow contract
            const escrowAddress = await this.createEscrow({
                orderHash,
                srcToken: this.deploymentConfig.mockTokenB,
                dstToken: this.deploymentConfig.mockTokenA,
                amount: ethers.utils.parseEther("10").toString(),
                hashlock: ethers.utils.keccak256(secret),
                timelock: Math.floor(Date.now() / 1000) + 3600,
                incentiveFee: ethers.utils.parseEther("0.1").toString()
            });
            
            // Wait a bit for the transaction to be confirmed
            await new Promise(resolve => setTimeout(resolve, 5000));
            
            // Step 3: Fill the order (simulating the resolver completing the swap)
            await this.fillOrder(orderHash, secret);
            
            // Wait a bit for the transaction to be confirmed
            await new Promise(resolve => setTimeout(resolve, 5000));
            
            // Step 4: Withdraw from escrow (simulating the user claiming their funds)
            await this.withdrawFromEscrow(escrowAddress, secret);
            
            console.log("=== Cross-Chain Swap Demonstration Complete ===");
            
        } catch (error) {
            console.error("Error during swap demonstration:", error);
            throw error;
        }
    }
    
    /**
     * Gets account balances for testing
     */
    async getBalances(): Promise<void> {
        console.log("=== Account Balances ===");
        
        const tokenA = new ethers.Contract(
            this.deploymentConfig.mockTokenA,
            MockTokenABI,
            this.moonbeamWallet
        );
        
        const tokenB = new ethers.Contract(
            this.deploymentConfig.mockTokenB,
            MockTokenABI,
            this.moonbeamWallet
        );
        
        const balanceA = await tokenA.balanceOf(this.moonbeamWallet.address);
        const balanceB = await tokenB.balanceOf(this.moonbeamWallet.address);
        const devBalance = await this.moonbeamWallet.getBalance();
        
        console.log(`Address: ${this.moonbeamWallet.address}`);
        console.log(`DEV Balance: ${ethers.utils.formatEther(devBalance)}`);
        console.log(`Token A Balance: ${ethers.utils.formatEther(balanceA)}`);
        console.log(`Token B Balance: ${ethers.utils.formatEther(balanceB)}`);
    }
    
    /**
     * Mints test tokens using the faucet function
     */
    async mintTestTokens(): Promise<void> {
        console.log("Minting test tokens...");
        
        const tokenA = new ethers.Contract(
            this.deploymentConfig.mockTokenA,
            MockTokenABI,
            this.moonbeamWallet
        );
        
        const tokenB = new ethers.Contract(
            this.deploymentConfig.mockTokenB,
            MockTokenABI,
            this.moonbeamWallet
        );
        
        // Mint 1000 tokens of each type
        const mintAmount = ethers.utils.parseEther("1000");
        
        const mintTxA = await tokenA.faucet(mintAmount);
        await mintTxA.wait();
        
        const mintTxB = await tokenB.faucet(mintAmount);
        await mintTxB.wait();
        
        console.log("Test tokens minted successfully");
    }
}

// Main execution function
async function main() {
    const relay = new FusionPlusRelay();
    
    // Get initial balances
    await relay.getBalances();
    
    // Mint test tokens if needed
    await relay.mintTestTokens();
    
    // Show balances after minting
    await relay.getBalances();
    
    // Demonstrate the complete swap flow
    await relay.demonstrateSwap();
    
    // Show final balances
    await relay.getBalances();
}

// Run the demonstration if this file is executed directly
if (require.main === module) {
    main()
        .then(() => {
            console.log("Relay service demonstration completed successfully");
            process.exit(0);
        })
        .catch((error) => {
            console.error("Error running relay service:", error);
            process.exit(1);
        });
}

export { FusionPlusRelay, CrossChainOrder };