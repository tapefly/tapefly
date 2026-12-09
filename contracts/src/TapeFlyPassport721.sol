// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";

/**
 * One transferable TapeFly Genesis Passport per wallet.
 *
 * Passports from Workshop, Brain Brawl, and the legacy ERC-1155 migration all
 * belong to this one ERC-721 collection. The collection is capped at 6,666.
 */
contract TapeFlyPassport721 is ERC721, EIP712, Ownable, Pausable {
    using Strings for uint256;

    uint256 public constant MAX_SUPPLY = 6666;
    uint8 public constant MODE_WORKSHOP = 1;
    uint8 public constant MODE_BRAWL = 2;
    uint8 public constant MODE_LEGACY = 3;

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
    uint256 public totalMinted;

    mapping(address wallet => bool) public claimed;
    mapping(uint256 tokenId => CircuitClaim claim) public claims;

    event SignerUpdated(address indexed previousSigner, address indexed newSigner);
    event PassportClaimed(
        address indexed recipient,
        uint256 indexed tokenId,
        uint8 indexed mode,
        uint32 activityCode,
        bytes32 activityId,
        bytes32 circuitHash,
        uint16 gateCount
    );
    event PassportAirdropped(address indexed recipient, uint256 indexed tokenId);

    error InvalidRecipient();
    error InvalidMode();
    error InvalidCircuit();
    error ClaimExpired();
    error InvalidSigner();
    error InvalidSignature();
    error AlreadyClaimed();
    error MaxSupplyReached();

    constructor(address signer_)
        ERC721("TapeFly Genesis Passport", "TFLY-PASSPORT")
        EIP712("TapeFly Genesis Passport", "1")
        Ownable(msg.sender)
    {
        if (signer_ == address(0)) revert InvalidSigner();
        signer = signer_;
    }

    function tokenIdFor(address recipient) public pure returns (uint256) {
        return uint256(keccak256(abi.encode(recipient)));
    }

    function tokenIdFor(CircuitClaim calldata claimData) public pure returns (uint256) {
        return tokenIdFor(claimData.recipient);
    }

    function totalSupply() external view returns (uint256) {
        return totalMinted;
    }

    function claim(CircuitClaim calldata claimData, bytes calldata signature) external whenNotPaused returns (uint256 tokenId) {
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
        if (claimed[_msgSender()]) revert AlreadyClaimed();
        if (totalMinted >= MAX_SUPPLY) revert MaxSupplyReached();
        if (ECDSA.recover(hashClaim(claimData), signature) != signer) revert InvalidSignature();

        tokenId = tokenIdFor(claimData.recipient);
        claimed[claimData.recipient] = true;
        claims[tokenId] = claimData;
        totalMinted++;
        _mint(claimData.recipient, tokenId);
        emit PassportClaimed(
            claimData.recipient,
            tokenId,
            claimData.mode,
            claimData.activityCode,
            claimData.activityId,
            claimData.circuitHash,
            claimData.gateCount
        );
    }

    /**
     * Owner-run migration airdrop. Duplicate or already-claimed addresses are
     * skipped so a snapshot can be split into safe batches.
     */
    function airdropBatch(address[] calldata recipients) external onlyOwner whenNotPaused returns (uint256 minted) {
        for (uint256 i = 0; i < recipients.length; i++) {
            address recipient = recipients[i];
            if (recipient == address(0) || claimed[recipient]) continue;
            if (totalMinted >= MAX_SUPPLY) revert MaxSupplyReached();

            uint256 tokenId = tokenIdFor(recipient);
            CircuitClaim storage record = claims[tokenId];
            record.recipient = recipient;
            record.mode = MODE_LEGACY;
            record.activityId = keccak256("TapeFly:legacy-erc1155-migration");
            record.nonce = keccak256(abi.encode(recipient, totalMinted));

            claimed[recipient] = true;
            totalMinted++;
            minted++;
            _mint(recipient, tokenId);
            emit PassportAirdropped(recipient, tokenId);
        }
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

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        CircuitClaim memory c = claims[tokenId];
        string memory source = c.mode == MODE_WORKSHOP
            ? "WORKSHOP"
            : c.mode == MODE_BRAWL
                ? "BRAWL"
                : "LEGACY AIRDROP";
        string memory svg = string.concat(
            "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1200 1200'>",
            "<defs><radialGradient id='g' cx='80%' cy='10%' r='85%'><stop stop-color='#63e7c0' stop-opacity='.34'/><stop offset='1' stop-color='#63e7c0' stop-opacity='0'/></radialGradient></defs>",
            "<rect width='1200' height='1200' rx='72' fill='#061116'/><rect width='1200' height='1200' rx='72' fill='url(#g)'/>",
            "<text x='92' y='126' fill='#63e7c0' font-family='monospace' font-size='30' letter-spacing='5'>TAPEFLY GENESIS PASSPORT</text>",
            "<text x='92' y='190' fill='#9fb5ad' font-family='monospace' font-size='24'>", source, "</text>",
            "<circle cx='875' cy='345' r='180' fill='none' stroke='#204b43' stroke-width='3'/>",
            "<circle cx='875' cy='345' r='104' fill='none' stroke='#63e7c0' stroke-width='4'/>",
            "<path d='M725 345h300M875 195v300' stroke='#315f59' stroke-width='2'/>",
            "<text x='92' y='620' fill='#f4f3e8' font-family='sans-serif' font-weight='700' font-size='92'>ERC-721</text>",
            "<text x='92' y='730' fill='#9fb5ad' font-family='monospace' font-size='25'>ONE COLLECTION / TRANSFERABLE</text>",
            "<text x='92' y='920' fill='#63e7c0' font-family='monospace' font-size='28'>PASSPORT</text>",
            "<text x='92' y='990' fill='#f4f3e8' font-family='monospace' font-size='52'>#", tokenId.toString(), "</text>",
            "<text x='92' y='1115' fill='#6e8e88' font-family='monospace' font-size='20'>LIMITED TO 6666 / TAPEFLY XYZ</text>",
            "</svg>"
        );
        string memory json = string.concat(
            "{\"name\":\"TapeFly Genesis Passport #", tokenId.toString(),
            "\",\"description\":\"A transferable TapeFly Genesis Passport. Limited to 6,666 tokens across Workshop, Brain Brawl, and legacy airdrops.\",",
            "\"image\":\"data:image/svg+xml;base64,", Base64.encode(bytes(svg)), "\",",
            "\"attributes\":[",
            "{\"trait_type\":\"Source\",\"value\":\"", source, "\"},",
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
