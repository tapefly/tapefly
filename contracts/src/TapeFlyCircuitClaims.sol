// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {ERC1155Supply} from "@openzeppelin/contracts/token/ERC1155/extensions/ERC1155Supply.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";

interface IERC5192 {
    event Locked(uint256 tokenId);
    function locked(uint256 tokenId) external view returns (bool);
}

/**
 * Commemorative Genesis Passports for circuits completed in TapeFly Workshop or
 * Brain Brawl. These ERC-1155 artifacts reference a verified circuit hash;
 * they are not TapeOut Circuit NFTs and do not claim on-chain evaluability.
 */
contract TapeFlyCircuitClaims is ERC1155Supply, EIP712, Ownable, Pausable, IERC5192 {
    using Strings for uint256;

    string public constant name = "TapeFly Genesis Passport";
    string public constant symbol = "TFLY-GENESIS";

    uint8 public constant MODE_WORKSHOP = 1;
    uint8 public constant MODE_BRAWL = 2;

    struct CircuitClaim {
        address recipient;
        uint8 mode;
        uint16 seasonId;
        uint32 activityCode;
        bytes32 activityId;
        bytes32 circuitHash;
        uint16 gateCount;
        uint16 depth;
        uint16 stateBits;
        uint16 score;
        uint64 deadline;
        bytes32 nonce;
    }

    bytes32 public constant CIRCUIT_CLAIM_TYPEHASH = keccak256(
        "CircuitClaim(address recipient,uint8 mode,uint16 seasonId,uint32 activityCode,bytes32 activityId,bytes32 circuitHash,uint16 gateCount,uint16 depth,uint16 stateBits,uint16 score,uint64 deadline,bytes32 nonce)"
    );

    address public signer;
    uint256 public totalClaims;

    mapping(uint256 tokenId => CircuitClaim claim) public claims;

    event SignerUpdated(address indexed previousSigner, address indexed newSigner);
    event CircuitClaimed(
        address indexed recipient,
        uint256 indexed tokenId,
        uint8 indexed mode,
        uint32 activityCode,
        bytes32 activityId,
        bytes32 circuitHash,
        uint16 gateCount
    );

    error InvalidRecipient();
    error InvalidMode();
    error InvalidCircuit();
    error ClaimExpired();
    error InvalidSigner();
    error InvalidSignature();
    error AlreadyClaimed();
    error PassportNonTransferable();

    constructor(
        address signer_
    ) ERC1155("") EIP712("TapeFly Genesis Passport", "1") Ownable(msg.sender) {
        if (signer_ == address(0)) revert InvalidSigner();
        signer = signer_;
    }

    function claim(CircuitClaim calldata claimData, bytes calldata signature) external whenNotPaused {
        if (claimData.recipient != _msgSender()) revert InvalidRecipient();
        if (claimData.mode != MODE_WORKSHOP && claimData.mode != MODE_BRAWL) revert InvalidMode();
        if (
            claimData.activityCode == 0 ||
            claimData.activityId == bytes32(0) ||
            claimData.circuitHash == bytes32(0) ||
            claimData.gateCount == 0 ||
            claimData.depth == 0
        ) revert InvalidCircuit();
        if (claimData.deadline < block.timestamp) revert ClaimExpired();

        uint256 tokenId = tokenIdFor(claimData);
        if (totalSupply(tokenId) != 0) revert AlreadyClaimed();
        if (ECDSA.recover(hashClaim(claimData), signature) != signer) revert InvalidSignature();

        claims[tokenId] = claimData;
        totalClaims++;
        _mint(_msgSender(), tokenId, 1, "");
        emit Locked(tokenId);
        emit CircuitClaimed(
            claimData.recipient,
            tokenId,
            claimData.mode,
            claimData.activityCode,
            claimData.activityId,
            claimData.circuitHash,
            claimData.gateCount
        );
    }

    function tokenIdFor(CircuitClaim calldata claimData) public pure returns (uint256) {
        return uint256(
            keccak256(
                abi.encode(
                    claimData.recipient,
                    claimData.mode,
                    claimData.seasonId,
                    claimData.activityId
                )
            )
        );
    }

    function hashClaim(CircuitClaim calldata claimData) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    CIRCUIT_CLAIM_TYPEHASH,
                    claimData.recipient,
                    claimData.mode,
                    claimData.seasonId,
                    claimData.activityCode,
                    claimData.activityId,
                    claimData.circuitHash,
                    claimData.gateCount,
                    claimData.depth,
                    claimData.stateBits,
                    claimData.score,
                    claimData.deadline,
                    claimData.nonce
                )
            )
        );
    }

    function _update(
        address from,
        address to,
        uint256[] memory ids,
        uint256[] memory values
    ) internal override {
        if (from != address(0) && to != address(0)) revert PassportNonTransferable();
        super._update(from, to, ids, values);
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    function setSigner(address newSigner) external onlyOwner {
        if (newSigner == address(0)) revert InvalidSigner();
        emit SignerUpdated(signer, newSigner);
        signer = newSigner;
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    function locked(uint256 tokenId) external view returns (bool) {
        return totalSupply(tokenId) != 0;
    }

    function supportsInterface(bytes4 interfaceId) public view override returns (bool) {
        return interfaceId == type(IERC5192).interfaceId || super.supportsInterface(interfaceId);
    }

    function uri(uint256 tokenId) public view override returns (string memory) {
        CircuitClaim memory c = claims[tokenId];
        string memory modeName = c.mode == MODE_WORKSHOP ? "WORKSHOP / 3 LEVELS" : "BRAWL / VERIFIED RUN";
        string memory svg = string.concat(
            "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1200 1200'>",
            "<defs><radialGradient id='g' cx='80%' cy='10%' r='85%'><stop stop-color='#63e7c0' stop-opacity='.34'/><stop offset='1' stop-color='#63e7c0' stop-opacity='0'/></radialGradient></defs>",
            "<rect width='1200' height='1200' rx='72' fill='#061116'/><rect width='1200' height='1200' rx='72' fill='url(#g)'/>",
            "<text x='92' y='126' fill='#63e7c0' font-family='monospace' font-size='30' letter-spacing='5'>TAPEFLY GENESIS PASSPORT</text>",
            "<text x='92' y='190' fill='#9fb5ad' font-family='monospace' font-size='24'>", modeName, "</text>",
            "<circle cx='875' cy='345' r='180' fill='none' stroke='#204b43' stroke-width='3'/>",
            "<circle cx='875' cy='345' r='104' fill='none' stroke='#63e7c0' stroke-width='4'/>",
            "<path d='M725 345h300M875 195v300' stroke='#315f59' stroke-width='2'/>",
            "<text x='92' y='620' fill='#f4f3e8' font-family='sans-serif' font-weight='700' font-size='92'>SEASON ", uint256(c.seasonId).toString(), "</text>",
            "<text x='92' y='730' fill='#9fb5ad' font-family='monospace' font-size='25'>VERIFIED NAND CIRCUIT / NON-TRANSFERABLE</text>",
            "<text x='92' y='920' fill='#63e7c0' font-family='monospace' font-size='28'>GATES</text>",
            "<text x='92' y='990' fill='#f4f3e8' font-family='monospace' font-size='60'>", uint256(c.gateCount).toString(), "</text>",
            "<text x='430' y='920' fill='#63e7c0' font-family='monospace' font-size='28'>DEPTH</text>",
            "<text x='430' y='990' fill='#f4f3e8' font-family='monospace' font-size='60'>", uint256(c.depth).toString(), "</text>",
            "<text x='710' y='920' fill='#63e7c0' font-family='monospace' font-size='28'>STATE</text>",
            "<text x='710' y='990' fill='#f4f3e8' font-family='monospace' font-size='60'>", uint256(c.stateBits).toString(), "</text>",
            "<text x='92' y='1115' fill='#6e8e88' font-family='monospace' font-size='20'>COMMEMORATIVE RECEIPT - NOT A TAPEOUT CIRCUIT NFT</text>",
            "</svg>"
        );
        string memory json = string.concat(
            "{\"name\":\"TapeFly Genesis Passport #", tokenId.toString(),
            "\",\"description\":\"A non-transferable commemorative Passport for a circuit result verified by TapeFly.\",",
            "\"image\":\"data:image/svg+xml;base64,", Base64.encode(bytes(svg)), "\",",
            "\"attributes\":[",
            "{\"trait_type\":\"Mode\",\"value\":\"", modeName, "\"},",
            "{\"trait_type\":\"Season\",\"value\":", uint256(c.seasonId).toString(), "},",
            "{\"trait_type\":\"NAND gates\",\"value\":", uint256(c.gateCount).toString(), "},",
            "{\"trait_type\":\"Logic depth\",\"value\":", uint256(c.depth).toString(), "},",
            "{\"trait_type\":\"State bits\",\"value\":", uint256(c.stateBits).toString(), "},",
            "{\"trait_type\":\"Circuit hash\",\"value\":\"", _hex(c.circuitHash), "\"}",
            "]}"
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    function _hex(bytes32 value) private pure returns (string memory) {
        bytes memory alphabet = "0123456789abcdef";
        bytes memory out = new bytes(66);
        out[0] = "0";
        out[1] = "x";
        for (uint256 i = 0; i < 32; i++) {
            uint8 b = uint8(value[i]);
            out[2 + i * 2] = alphabet[b >> 4];
            out[3 + i * 2] = alphabet[b & 0x0f];
        }
        return string(out);
    }
}

