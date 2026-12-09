// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * TapeFlyBEMClaim — a funded BEM reward pool with server-signed claims.
 *
 * The owner (or treasury) funds this contract by transferring BEM (X Layer
 * ERC-20, 8 decimals, 0x60e62efa9405d6873c5deabd4e6cc91c25363952) into it.
 * A trusted `signer` (same key as TapeFly's existing claims signer) issues
 * EIP-712 `RewardClaim` vouchers; each `nonce` can be claimed once.
 * A claim pays `amount` BEM to `recipient`.
 *
 * On-chain hard caps (defense in depth against a leaked/compromised signer):
 *   maxPerClaim  — no single voucher may exceed this
 *   maxPerUser   — no recipient may receive more than this in total
 *   maxTotal     — the whole pool may pay out at most this
 * Payouts are still bounded by the BEM balance (safeTransfer reverts if short).
 */
contract TapeFlyBEMClaim is EIP712, Ownable, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public immutable bem;
    address public signer;

    uint256 public maxPerClaim;
    uint256 public maxPerUser;
    uint256 public maxTotal;

    struct RewardClaim {
        address recipient;
        uint256 amount; // BEM in smallest unit (8 decimals)
        uint64 deadline;
        bytes32 nonce;
    }

    bytes32 public constant REWARD_CLAIM_TYPEHASH =
        keccak256("RewardClaim(address recipient,uint256 amount,uint64 deadline,bytes32 nonce)");

    mapping(bytes32 nonce => bool used) public usedNonce;
    mapping(address recipient => uint256 amount) public claimedAmount;
    uint256 public totalClaimed;

    event Claimed(address indexed recipient, uint256 amount, bytes32 nonce);
    event SignerUpdated(address indexed previousSigner, address indexed newSigner);
    event CapsUpdated(uint256 maxPerClaim, uint256 maxPerUser, uint256 maxTotal);
    event Withdrawn(address indexed to, uint256 amount);

    error InvalidRecipient();
    error InvalidAmount();
    error InvalidSigner();
    error InvalidSignature();
    error ClaimExpired();
    error AlreadyClaimed();
    error OverClaimCap();
    error OverUserCap();
    error OverTotalCap();

    constructor(
        IERC20 bem_,
        address signer_,
        uint256 maxPerClaim_,
        uint256 maxPerUser_,
        uint256 maxTotal_
    )
        EIP712("TapeFly BEM Reward", "1")
        Ownable(msg.sender)
    {
        if (address(bem_) == address(0)) revert InvalidRecipient();
        if (signer_ == address(0)) revert InvalidSigner();
        if (maxPerClaim_ == 0 || maxPerUser_ == 0 || maxTotal_ == 0) revert InvalidAmount();
        bem = bem_;
        signer = signer_;
        maxPerClaim = maxPerClaim_;
        maxPerUser = maxPerUser_;
        maxTotal = maxTotal_;
    }

    /// Claim a signed voucher. Recipient must be the caller.
    function claim(RewardClaim calldata c, bytes calldata signature)
        external
        nonReentrant
        whenNotPaused
    {
        if (c.recipient != msg.sender) revert InvalidRecipient();
        if (c.amount == 0) revert InvalidAmount();
        if (c.deadline < block.timestamp) revert ClaimExpired();
        if (usedNonce[c.nonce]) revert AlreadyClaimed();
        if (c.amount > maxPerClaim) revert OverClaimCap();
        if (claimedAmount[c.recipient] + c.amount > maxPerUser) revert OverUserCap();
        if (totalClaimed + c.amount > maxTotal) revert OverTotalCap();
        if (ECDSA.recover(hashClaim(c), signature) != signer) revert InvalidSignature();

        usedNonce[c.nonce] = true;
        claimedAmount[c.recipient] += c.amount;
        totalClaimed += c.amount;

        bem.safeTransfer(c.recipient, c.amount);
        emit Claimed(c.recipient, c.amount, c.nonce);
    }

    function hashClaim(RewardClaim calldata c) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(abi.encode(REWARD_CLAIM_TYPEHASH, c.recipient, c.amount, c.deadline, c.nonce))
        );
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    /// BEM currently held in the pool.
    function availableRewards() external view returns (uint256) {
        return bem.balanceOf(address(this));
    }

    /// Caps the owner may adjust (can be lowered immediately to contain a leak).
    function setCaps(uint256 maxPerClaim_, uint256 maxPerUser_, uint256 maxTotal_) external onlyOwner {
        if (maxPerClaim_ == 0 || maxPerUser_ == 0 || maxTotal_ == 0) revert InvalidAmount();
        maxPerClaim = maxPerClaim_;
        maxPerUser = maxPerUser_;
        maxTotal = maxTotal_;
        emit CapsUpdated(maxPerClaim_, maxPerUser_, maxTotal_);
    }

    function setSigner(address newSigner) external onlyOwner {
        if (newSigner == address(0)) revert InvalidSigner();
        emit SignerUpdated(signer, newSigner);
        signer = newSigner;
    }

    function pause() external onlyOwner { _pause(); }
    function unpause() external onlyOwner { _unpause(); }

    /// Owner reclaims unclaimed BEM.
    function withdraw(address to, uint256 amount) external onlyOwner nonReentrant {
        if (to == address(0)) revert InvalidRecipient();
        bem.safeTransfer(to, amount);
        emit Withdrawn(to, amount);
    }
}
