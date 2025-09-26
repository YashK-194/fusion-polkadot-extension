// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/security/ReentrancyGuard.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title Order
 * @dev Represents a cross-chain swap order in the Fusion+ protocol
 */
struct Order {
    address maker;
    address makerAsset;
    address takerAsset;
    uint256 makingAmount;
    uint256 takingAmount;
    bytes32 hashlock;
    uint256 timelock;
    uint256 publicCancellationTime;
    address[] whitelist;
    uint256 incentiveFee;
    bool multiFill;
}

/**
 * @title LimitOrderProtocol
 * @dev Main contract for managing cross-chain limit orders
 */
contract LimitOrderProtocol is ReentrancyGuard, Ownable {
    mapping(bytes32 => bool) public filled;
    mapping(bytes32 => bool) public cancelled;
    mapping(bytes32 => Order) public orders;
    mapping(bytes32 => uint256) public deposits;
    mapping(bytes32 => address) public resolvers;

    event OrderCreated(bytes32 indexed orderHash, Order order);
    event OrderFilled(bytes32 indexed orderHash, address resolver);
    event OrderCancelled(bytes32 indexed orderHash);
    event FundsRecovered(bytes32 indexed orderHash, address resolver);

    modifier validOrder(bytes32 orderHash) {
        require(!filled[orderHash], "Order already filled");
        require(!cancelled[orderHash], "Order cancelled");
        _;
    }

    modifier onlyResolver(bytes32 orderHash) {
        require(resolvers[orderHash] == msg.sender, "Not authorized resolver");
        _;
    }

    /**
     * @dev Creates a new cross-chain order
     * @param order The order details
     * @param recoveryFee Fee paid by resolver for order recovery
     */
    function createOrder(
        Order memory order,
        uint256 recoveryFee
    ) external nonReentrant {
        require(order.maker == msg.sender, "Invalid maker");
        require(order.makingAmount > 0, "Invalid making amount");
        require(order.takingAmount > 0, "Invalid taking amount");
        require(order.timelock > block.timestamp, "Invalid timelock");

        bytes32 orderHash = getOrderHash(order);
        require(!filled[orderHash] && !cancelled[orderHash], "Order exists");

        // Lock maker's funds
        IERC20(order.makerAsset).transferFrom(
            msg.sender,
            address(this),
            order.makingAmount
        );

        // Lock resolver's recovery fee
        if (recoveryFee > 0) {
            IERC20(order.makerAsset).transferFrom(
                msg.sender,
                address(this),
                recoveryFee
            );
            resolvers[orderHash] = msg.sender;
        }

        orders[orderHash] = order;
        deposits[orderHash] = order.makingAmount + recoveryFee;

        emit OrderCreated(orderHash, order);
    }

    /**
     * @dev Fills an order (called by resolver)
     * @param orderHash Hash of the order to fill
     * @param secret Secret for hashlock
     */
    function fillOrder(
        bytes32 orderHash,
        bytes32 secret
    ) external validOrder(orderHash) nonReentrant {
        Order memory order = orders[orderHash];

        // Check if resolver is whitelisted
        if (order.whitelist.length > 0) {
            bool whitelisted = false;
            for (uint i = 0; i < order.whitelist.length; i++) {
                if (order.whitelist[i] == msg.sender) {
                    whitelisted = true;
                    break;
                }
            }
            require(whitelisted, "Resolver not whitelisted");
        }

        // Verify hashlock
        require(
            keccak256(abi.encodePacked(secret)) == order.hashlock,
            "Invalid secret"
        );
        require(block.timestamp <= order.timelock, "Order expired");

        filled[orderHash] = true;

        // Transfer funds to resolver
        IERC20(order.makerAsset).transfer(msg.sender, order.makingAmount);

        // Return recovery fee to resolver
        if (resolvers[orderHash] != address(0)) {
            uint256 recoveryFee = deposits[orderHash] - order.makingAmount;
            if (recoveryFee > 0) {
                IERC20(order.makerAsset).transfer(
                    resolvers[orderHash],
                    recoveryFee
                );
            }
        }

        emit OrderFilled(orderHash, msg.sender);
    }

    /**
     * @dev Fills order with merkle proof for multi-fill orders
     * @param orderHash Hash of the order to fill
     * @param leaf Leaf of the merkle tree
     * @param proof Merkle proof
     */
    function fillOrderWithProof(
        bytes32 orderHash,
        bytes32 leaf,
        bytes32[] calldata proof
    ) external validOrder(orderHash) nonReentrant {
        Order memory order = orders[orderHash];
        require(order.multiFill, "Multi-fill not enabled");

        // Verify merkle proof
        require(
            verifyMerkleProof(proof, order.hashlock, leaf),
            "Invalid merkle proof"
        );
        require(block.timestamp <= order.timelock, "Order expired");

        filled[orderHash] = true;

        // Transfer funds to resolver
        IERC20(order.makerAsset).transfer(msg.sender, order.makingAmount);

        emit OrderFilled(orderHash, msg.sender);
    }

    /**
     * @dev Cancels an order (only by maker after timelock)
     * @param orderHash Hash of the order to cancel
     */
    function cancelOrder(bytes32 orderHash) external nonReentrant {
        Order memory order = orders[orderHash];
        require(order.maker == msg.sender, "Not order maker");
        require(!filled[orderHash], "Order already filled");
        require(
            block.timestamp > order.timelock ||
                (order.publicCancellationTime > 0 &&
                    block.timestamp > order.publicCancellationTime),
            "Cannot cancel yet"
        );

        cancelled[orderHash] = true;

        // Return funds to maker
        uint256 amount = deposits[orderHash];
        if (amount > 0) {
            IERC20(order.makerAsset).transfer(order.maker, amount);
        }

        emit OrderCancelled(orderHash);
    }

    /**
     * @dev Allows resolver to recover funds after extended timelock
     * @param orderHash Hash of the order
     */
    function recoverFunds(
        bytes32 orderHash
    ) external onlyResolver(orderHash) nonReentrant {
        require(!filled[orderHash], "Order already filled");
        require(
            block.timestamp > orders[orderHash].timelock + 86400,
            "Recovery period not reached"
        ); // 24 hours after timelock

        cancelled[orderHash] = true;

        uint256 recoveryFee = deposits[orderHash] -
            orders[orderHash].makingAmount;
        if (recoveryFee > 0) {
            IERC20(orders[orderHash].makerAsset).transfer(
                msg.sender,
                recoveryFee
            );
        }

        // Return remaining funds to maker
        IERC20(orders[orderHash].makerAsset).transfer(
            orders[orderHash].maker,
            orders[orderHash].makingAmount
        );

        emit FundsRecovered(orderHash, msg.sender);
    }

    /**
     * @dev Generates order hash
     * @param order The order to hash
     * @return Hash of the order
     */
    function getOrderHash(Order memory order) public pure returns (bytes32) {
        return
            keccak256(
                abi.encode(
                    order.maker,
                    order.makerAsset,
                    order.takerAsset,
                    order.makingAmount,
                    order.takingAmount,
                    order.hashlock,
                    order.timelock,
                    order.publicCancellationTime,
                    order.whitelist,
                    order.incentiveFee,
                    order.multiFill
                )
            );
    }

    /**
     * @dev Verifies merkle proof
     * @param proof Merkle proof
     * @param root Merkle root
     * @param leaf Leaf to verify
     * @return True if proof is valid
     */
    function verifyMerkleProof(
        bytes32[] memory proof,
        bytes32 root,
        bytes32 leaf
    ) internal pure returns (bool) {
        bytes32 computedHash = leaf;

        for (uint256 i = 0; i < proof.length; i++) {
            bytes32 proofElement = proof[i];
            if (computedHash <= proofElement) {
                computedHash = keccak256(
                    abi.encodePacked(computedHash, proofElement)
                );
            } else {
                computedHash = keccak256(
                    abi.encodePacked(proofElement, computedHash)
                );
            }
        }

        return computedHash == root;
    }
}

/**
 * @title EscrowFactory
 * @dev Factory contract for creating escrow contracts
 */
contract EscrowFactory is Ownable {
    mapping(address => bool) public authorizedResolvers;

    event EscrowCreated(address indexed escrow, bytes32 indexed orderHash);
    event ResolverAuthorized(address resolver, bool authorized);

    modifier onlyAuthorizedResolver() {
        require(authorizedResolvers[msg.sender], "Not authorized resolver");
        _;
    }

    /**
     * @dev Authorizes or deauthorizes a resolver
     * @param resolver Resolver address
     * @param authorized Authorization status
     */
    function setResolverAuthorization(
        address resolver,
        bool authorized
    ) external onlyOwner {
        authorizedResolvers[resolver] = authorized;
        emit ResolverAuthorized(resolver, authorized);
    }

    /**
     * @dev Creates a new escrow contract
     * @param orderHash Hash of the related order
     * @param srcToken Source token address
     * @param dstToken Destination token address
     * @param amount Amount to escrow
     * @param hashlock Hashlock for the escrow
     * @param timelock Timelock for the escrow
     * @param incentiveFee Incentive fee amount
     * @param publicCancellationTime Public cancellation time
     * @return Address of the created escrow
     */
    function createEscrow(
        bytes32 orderHash,
        address srcToken,
        address dstToken,
        uint256 amount,
        bytes32 hashlock,
        uint256 timelock,
        uint256 incentiveFee,
        uint256 publicCancellationTime
    ) external onlyAuthorizedResolver returns (address) {
        // Transfer tokens to the factory first
        uint256 totalAmount = amount + incentiveFee;
        IERC20(srcToken).transferFrom(msg.sender, address(this), totalAmount);

        // Create escrow
        Escrow escrow = new Escrow(
            msg.sender,
            srcToken,
            dstToken,
            amount,
            hashlock,
            timelock,
            incentiveFee,
            publicCancellationTime
        );

        // Transfer tokens to the escrow contract
        IERC20(srcToken).transfer(address(escrow), totalAmount);

        emit EscrowCreated(address(escrow), orderHash);
        return address(escrow);
    }
}

/**
 * @title Escrow
 * @dev Escrow contract for cross-chain swaps
 */
contract Escrow is ReentrancyGuard {
    address public resolver;
    address public srcToken;
    address public dstToken;
    uint256 public amount;
    bytes32 public hashlock;
    uint256 public timelock;
    uint256 public incentiveFee;
    uint256 public publicCancellationTime;

    bool public withdrawn;
    bool public cancelled;

    event Withdrawn(address indexed user, bytes32 secret);
    event Cancelled(address indexed resolver);

    modifier onlyResolver() {
        require(msg.sender == resolver, "Not resolver");
        _;
    }

    modifier notWithdrawnOrCancelled() {
        require(!withdrawn && !cancelled, "Already withdrawn or cancelled");
        _;
    }

    constructor(
        address _resolver,
        address _srcToken,
        address _dstToken,
        uint256 _amount,
        bytes32 _hashlock,
        uint256 _timelock,
        uint256 _incentiveFee,
        uint256 _publicCancellationTime
    ) {
        resolver = _resolver;
        srcToken = _srcToken;
        dstToken = _dstToken;
        amount = _amount;
        hashlock = _hashlock;
        timelock = _timelock;
        incentiveFee = _incentiveFee;
        publicCancellationTime = _publicCancellationTime;

        // Funds will be transferred by the EscrowFactory after deployment
    }

    /**
     * @dev Withdraws funds from escrow
     * @param secret Secret for hashlock
     */
    function withdraw(
        bytes32 secret
    ) external notWithdrawnOrCancelled nonReentrant {
        require(
            keccak256(abi.encodePacked(secret)) == hashlock,
            "Invalid secret"
        );
        require(block.timestamp <= timelock, "Timelock expired");

        withdrawn = true;

        // Transfer funds to user
        IERC20(srcToken).transfer(msg.sender, amount);

        // Transfer incentive fee to resolver
        if (incentiveFee > 0) {
            IERC20(srcToken).transfer(resolver, incentiveFee);
        }

        emit Withdrawn(msg.sender, secret);
    }

    /**
     * @dev Cancels the escrow and returns funds to resolver
     */
    function cancel() external notWithdrawnOrCancelled nonReentrant {
        require(
            msg.sender == resolver ||
                (publicCancellationTime > 0 &&
                    block.timestamp > publicCancellationTime),
            "Cannot cancel"
        );
        require(block.timestamp > timelock, "Timelock not expired");

        cancelled = true;

        // Return all funds to resolver
        uint256 totalAmount = amount + incentiveFee;
        if (totalAmount > 0) {
            IERC20(srcToken).transfer(resolver, totalAmount);
        }

        emit Cancelled(resolver);
    }
}
