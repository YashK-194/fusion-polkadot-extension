// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "@openzeppelin/contracts/security/ReentrancyGuard.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "./LimitOrderProtocol.sol";

/**
 * @title DutchAuctionExtension
 * @dev Extension contract for Dutch auction pricing in Fusion+ orders
 */
contract DutchAuctionExtension is ReentrancyGuard, Ownable {
    struct DutchAuctionParams {
        uint256 startPrice;
        uint256 endPrice;
        uint256 startTime;
        uint256 endTime;
        uint256 priceDecayRate; // Price decrease per second
    }

    mapping(bytes32 => DutchAuctionParams) public dutchAuctions;
    mapping(bytes32 => bool) public isDutchAuction;

    LimitOrderProtocol public immutable limitOrderProtocol;

    event DutchAuctionCreated(
        bytes32 indexed orderHash,
        uint256 startPrice,
        uint256 endPrice,
        uint256 duration
    );

    event DutchAuctionFilled(
        bytes32 indexed orderHash,
        uint256 finalPrice,
        address resolver
    );

    constructor(address _limitOrderProtocol) {
        limitOrderProtocol = LimitOrderProtocol(_limitOrderProtocol);
    }

    /**
     * @dev Creates a Dutch auction order
     * @param order The base order structure
     * @param auctionParams Dutch auction parameters
     * @param recoveryFee Recovery fee for the resolver
     */
    function createDutchAuctionOrder(
        Order memory order,
        DutchAuctionParams memory auctionParams,
        uint256 recoveryFee
    ) external nonReentrant {
        require(order.maker == msg.sender, "Invalid maker");
        require(
            auctionParams.startPrice > auctionParams.endPrice,
            "Invalid price range"
        );
        require(
            auctionParams.endTime > auctionParams.startTime,
            "Invalid time range"
        );
        require(
            block.timestamp <= auctionParams.startTime,
            "Auction already started"
        );

        // Calculate price decay rate
        uint256 duration = auctionParams.endTime - auctionParams.startTime;
        uint256 priceRange = auctionParams.startPrice - auctionParams.endPrice;
        auctionParams.priceDecayRate = priceRange / duration;

        bytes32 orderHash = limitOrderProtocol.getOrderHash(order);

        dutchAuctions[orderHash] = auctionParams;
        isDutchAuction[orderHash] = true;

        // Create the base order in the protocol
        // Note: This requires the LimitOrderProtocol to be modified to accept external calls
        // For now, this is conceptual - in production you'd need proper integration

        emit DutchAuctionCreated(
            orderHash,
            auctionParams.startPrice,
            auctionParams.endPrice,
            duration
        );
    }

    /**
     * @dev Gets current auction price
     * @param orderHash Hash of the order
     * @return Current price based on time elapsed
     */
    function getCurrentPrice(bytes32 orderHash) public view returns (uint256) {
        require(isDutchAuction[orderHash], "Not a Dutch auction");

        DutchAuctionParams memory auction = dutchAuctions[orderHash];

        if (block.timestamp <= auction.startTime) {
            return auction.startPrice;
        }

        if (block.timestamp >= auction.endTime) {
            return auction.endPrice;
        }

        uint256 timeElapsed = block.timestamp - auction.startTime;
        uint256 priceDecrease = timeElapsed * auction.priceDecayRate;

        return
            auction.startPrice > priceDecrease
                ? auction.startPrice - priceDecrease
                : auction.endPrice;
    }

    /**
     * @dev Fills a Dutch auction order at current price
     * @param orderHash Hash of the order to fill
     * @param secret Secret for hashlock
     */
    function fillDutchAuctionOrder(
        bytes32 orderHash,
        bytes32 secret
    ) external nonReentrant {
        require(isDutchAuction[orderHash], "Not a Dutch auction");

        DutchAuctionParams memory auction = dutchAuctions[orderHash];
        require(block.timestamp >= auction.startTime, "Auction not started");
        require(block.timestamp <= auction.endTime, "Auction ended");

        uint256 currentPrice = getCurrentPrice(orderHash);

        // This would integrate with the main protocol's fill function
        // For demonstration, we emit an event
        emit DutchAuctionFilled(orderHash, currentPrice, msg.sender);

        // Clean up auction data
        delete dutchAuctions[orderHash];
        isDutchAuction[orderHash] = false;
    }

    /**
     * @dev Calculates optimal gas fee based on network conditions
     * @param baseGasLimit Base gas limit for the transaction
     * @param priorityMultiplier Priority multiplier (1-10)
     * @return Suggested gas price
     */
    function calculateOptimalGasPrice(
        uint256 baseGasLimit,
        uint256 priorityMultiplier
    ) external view returns (uint256) {
        // Simple gas optimization - in production, this would query gas oracles
        uint256 baseGasPrice = tx.gasprice;
        uint256 networkMultiplier = block.difficulty > 15000000000000000
            ? 2
            : 1;

        return (baseGasPrice * priorityMultiplier * networkMultiplier) / 10;
    }
}

/**
 * @title GasOptimizer
 * @dev Utility contract for gas optimization in cross-chain operations
 */
contract GasOptimizer {
    struct GasProfile {
        uint256 averageGasPrice;
        uint256 peakGasPrice;
        uint256 offPeakGasPrice;
        uint256 lastUpdated;
    }

    mapping(uint256 => GasProfile) public chainGasProfiles; // chainId => GasProfile

    event GasProfileUpdated(uint256 indexed chainId, uint256 gasPrice);

    /**
     * @dev Updates gas profile for a specific chain
     * @param chainId Chain ID to update
     * @param gasPrice Current gas price
     */
    function updateGasProfile(uint256 chainId, uint256 gasPrice) external {
        GasProfile storage profile = chainGasProfiles[chainId];

        if (profile.lastUpdated == 0) {
            // First time initialization
            profile.averageGasPrice = gasPrice;
            profile.peakGasPrice = gasPrice;
            profile.offPeakGasPrice = gasPrice;
        } else {
            // Update average (simple moving average)
            profile.averageGasPrice = (profile.averageGasPrice + gasPrice) / 2;

            // Update peak and off-peak
            if (gasPrice > profile.peakGasPrice) {
                profile.peakGasPrice = gasPrice;
            }
            if (gasPrice < profile.offPeakGasPrice) {
                profile.offPeakGasPrice = gasPrice;
            }
        }

        profile.lastUpdated = block.timestamp;

        emit GasProfileUpdated(chainId, gasPrice);
    }

    /**
     * @dev Suggests optimal execution time based on gas profiles
     * @param sourceChain Source chain ID
     * @param destChain Destination chain ID
     * @return suggested execution delay in seconds
     */
    function suggestExecutionDelay(
        uint256 sourceChain,
        uint256 destChain
    ) external view returns (uint256) {
        GasProfile memory sourceProfile = chainGasProfiles[sourceChain];
        GasProfile memory destProfile = chainGasProfiles[destChain];

        // Simple heuristic: if both chains are experiencing high gas, suggest delay
        uint256 sourceGasRatio = (sourceProfile.averageGasPrice * 100) /
            sourceProfile.offPeakGasPrice;
        uint256 destGasRatio = (destProfile.averageGasPrice * 100) /
            destProfile.offPeakGasPrice;

        if (sourceGasRatio > 150 && destGasRatio > 150) {
            return 1800; // 30 minutes delay
        } else if (sourceGasRatio > 120 || destGasRatio > 120) {
            return 600; // 10 minutes delay
        }

        return 0; // Execute immediately
    }
}
