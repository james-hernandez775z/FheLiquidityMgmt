pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract FheLiquidityMgmt is ZamaEthereumConfig {
    
    struct LiquidityPosition {
        euint32 encryptedLowerBound;    
        euint32 encryptedUpperBound;    
        uint256 publicLiquidityAmount;  
        uint256 publicFeeRate;          
        string positionId;              
        address owner;                  
        uint256 creationTimestamp;      
        uint32 decryptedLowerBound;     
        uint32 decryptedUpperBound;     
        bool isOptimized;               
    }
    
    mapping(string => LiquidityPosition) public liquidityPositions;
    
    string[] public positionIds;
    
    event PositionCreated(string indexed positionId, address indexed owner);
    event PositionOptimized(string indexed positionId, uint32 lowerBound, uint32 upperBound);
    
    constructor() ZamaEthereumConfig() {
    }
    
    function createLiquidityPosition(
        string calldata positionId,
        externalEuint32 encryptedLowerBound,
        bytes calldata lowerBoundProof,
        externalEuint32 encryptedUpperBound,
        bytes calldata upperBoundProof,
        uint256 liquidityAmount,
        uint256 feeRate
    ) external {
        require(bytes(liquidityPositions[positionId].positionId).length == 0, "Position already exists");
        
        require(FHE.isInitialized(FHE.fromExternal(encryptedLowerBound, lowerBoundProof)), "Invalid encrypted lower bound");
        require(FHE.isInitialized(FHE.fromExternal(encryptedUpperBound, upperBoundProof)), "Invalid encrypted upper bound");
        
        liquidityPositions[positionId] = LiquidityPosition({
            encryptedLowerBound: FHE.fromExternal(encryptedLowerBound, lowerBoundProof),
            encryptedUpperBound: FHE.fromExternal(encryptedUpperBound, upperBoundProof),
            publicLiquidityAmount: liquidityAmount,
            publicFeeRate: feeRate,
            positionId: positionId,
            owner: msg.sender,
            creationTimestamp: block.timestamp,
            decryptedLowerBound: 0,
            decryptedUpperBound: 0,
            isOptimized: false
        });
        
        FHE.allowThis(liquidityPositions[positionId].encryptedLowerBound);
        FHE.allowThis(liquidityPositions[positionId].encryptedUpperBound);
        
        FHE.makePubliclyDecryptable(liquidityPositions[positionId].encryptedLowerBound);
        FHE.makePubliclyDecryptable(liquidityPositions[positionId].encryptedUpperBound);
        
        positionIds.push(positionId);
        
        emit PositionCreated(positionId, msg.sender);
    }
    
    function optimizePosition(
        string calldata positionId,
        bytes memory abiEncodedClearBounds,
        bytes memory decryptionProof
    ) external {
        require(bytes(liquidityPositions[positionId].positionId).length > 0, "Position does not exist");
        require(!liquidityPositions[positionId].isOptimized, "Position already optimized");
        
        bytes32[] memory cts = new bytes32[](2);
        cts[0] = FHE.toBytes32(liquidityPositions[positionId].encryptedLowerBound);
        cts[1] = FHE.toBytes32(liquidityPositions[positionId].encryptedUpperBound);
        
        FHE.checkSignatures(cts, abiEncodedClearBounds, decryptionProof);
        
        (uint32 lowerBound, uint32 upperBound) = abi.decode(abiEncodedClearBounds, (uint32, uint32));
        
        liquidityPositions[positionId].decryptedLowerBound = lowerBound;
        liquidityPositions[positionId].decryptedUpperBound = upperBound;
        liquidityPositions[positionId].isOptimized = true;
        
        emit PositionOptimized(positionId, lowerBound, upperBound);
    }
    
    function getEncryptedBounds(string calldata positionId) external view returns (euint32, euint32) {
        require(bytes(liquidityPositions[positionId].positionId).length > 0, "Position does not exist");
        return (liquidityPositions[positionId].encryptedLowerBound, liquidityPositions[positionId].encryptedUpperBound);
    }
    
    function getPositionData(string calldata positionId) external view returns (
        uint256 liquidityAmount,
        uint256 feeRate,
        string memory positionIdValue,
        address owner,
        uint256 creationTimestamp,
        bool isOptimized,
        uint32 decryptedLowerBound,
        uint32 decryptedUpperBound
    ) {
        require(bytes(liquidityPositions[positionId].positionId).length > 0, "Position does not exist");
        LiquidityPosition storage position = liquidityPositions[positionId];
        
        return (
            position.publicLiquidityAmount,
            position.publicFeeRate,
            position.positionId,
            position.owner,
            position.creationTimestamp,
            position.isOptimized,
            position.decryptedLowerBound,
            position.decryptedUpperBound
        );
    }
    
    function getAllPositionIds() external view returns (string[] memory) {
        return positionIds;
    }
    
    function isAvailable() public pure returns (bool) {
        return true;
    }
}