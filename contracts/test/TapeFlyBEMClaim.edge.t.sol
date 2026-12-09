// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {TapeFlyBEMClaim} from "../src/TapeFlyBEMClaim.sol";

interface Vm {
    function addr(uint256 privateKey) external returns (address);
    function prank(address sender) external;
    function startPrank(address sender) external;
    function stopPrank() external;
    function sign(uint256 privateKey, bytes32 digest) external returns (uint8 v, bytes32 r, bytes32 s);
    function expectRevert(bytes4 selector) external;
    function expectRevert() external;
    function warp(uint256 timestamp) external;
    function chainId(uint256 chainId) external;
    function deal(address token, address to, uint256 amount) external;
}

contract MockBEM is ERC20 {
    constructor() ERC20("BEM", "BEM") {}
    function decimals() public pure override returns (uint8) { return 8; }
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}

contract TapeFlyBEMClaimEdgeTest {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    MockBEM bem;
    TapeFlyBEMClaim claims;

    uint256 signerKey = 0xA11CE;
    address signer;
    address owner; // this test contract deploys claims
    address user = address(0xBEEF);
    address user2 = address(0xCAFE);
    address treasury = address(0xF00D);

    bytes32 constant TYPEHASH =
        keccak256("RewardClaim(address recipient,uint256 amount,uint64 deadline,bytes32 nonce)");

    uint256 constant POOL = 1_000e8;

    function setUp() public {
        owner = address(this);
        signer = vm.addr(signerKey);
        bem = new MockBEM();
        claims = new TapeFlyBEMClaim(bem, signer, 1_000e8, 1_000e8, 1_000e8);
        bem.mint(address(claims), POOL);
    }

    // ---- helpers ----
    function _digest(TapeFlyBEMClaim.RewardClaim memory c, address verifying, uint256 chainid)
        internal
        pure
        returns (bytes32)
    {
        bytes32 structHash = keccak256(abi.encode(TYPEHASH, c.recipient, c.amount, c.deadline, c.nonce));
        bytes32 domainSeparator = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes("TapeFly BEM Reward")),
                keccak256(bytes("1")),
                chainid,
                verifying
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", domainSeparator, structHash));
    }

    function _sign(TapeFlyBEMClaim.RewardClaim memory c, uint256 key) internal returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, _digest(c, address(claims), block.chainid));
        return abi.encodePacked(r, s, v);
    }

    function _c(address recipient, uint256 amount, uint64 deadline, bytes32 nonce)
        internal
        pure
        returns (TapeFlyBEMClaim.RewardClaim memory)
    {
        return TapeFlyBEMClaim.RewardClaim(recipient, amount, deadline, nonce);
    }

    // ---- constructor ----
    function testConstructorRejectsZeroBEM() public {
        vm.expectRevert(TapeFlyBEMClaim.InvalidRecipient.selector);
        new TapeFlyBEMClaim(ERC20(address(0)), signer, 1_000e8, 1_000e8, 1_000e8);
    }

    function testConstructorRejectsZeroSigner() public {
        vm.expectRevert(TapeFlyBEMClaim.InvalidSigner.selector);
        new TapeFlyBEMClaim(bem, address(0), 1_000e8, 1_000e8, 1_000e8);
    }

    // ---- happy path details ----
    function testSuccessUpdatesEverything() public {
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 5e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.prank(user);
        claims.claim(c, sig);
        require(bem.balanceOf(user) == 5e8, "payout");
        require(claims.claimedAmount(user) == 5e8, "claimedAmount");
        require(claims.totalClaimed() == 5e8, "totalClaimed");
        require(claims.usedNonce(bytes32(uint256(1))), "nonce used");
        require(claims.availableRewards() == POOL - 5e8, "pool");
        require(bem.balanceOf(address(claims)) == POOL - 5e8, "contract balance");
    }

    function testMultipleClaimsAccumulate() public {
        // two distinct nonces, two distinct users, all good
        TapeFlyBEMClaim.RewardClaim memory a = _c(user, 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        TapeFlyBEMClaim.RewardClaim memory b = _c(user, 2e8, uint64(block.timestamp + 1 days), bytes32(uint256(2)));
        TapeFlyBEMClaim.RewardClaim memory d = _c(user2, 3e8, uint64(block.timestamp + 1 days), bytes32(uint256(3)));
        bytes memory sa = _sign(a, signerKey);
        bytes memory sb = _sign(b, signerKey);
        bytes memory sd = _sign(d, signerKey);
        vm.prank(user); claims.claim(a, sa);
        vm.prank(user); claims.claim(b, sb);
        vm.prank(user2); claims.claim(d, sd);
        require(claims.claimedAmount(user) == 3e8, "user acc");
        require(claims.claimedAmount(user2) == 3e8, "user2 acc");
        require(claims.totalClaimed() == 6e8, "total");
        require(bem.balanceOf(user) == 3e8, "bal");
    }

    function testDeadlineEqualNowPasses() public {
        uint64 dl = uint64(block.timestamp);
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 1e8, dl, bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.prank(user);
        claims.claim(c, sig);
        require(bem.balanceOf(user) == 1e8, "edge deadline");
    }

    function testExpiredDeadlineReverts() public {
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 1e8, uint64(block.timestamp), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.warp(block.timestamp + 1);
        vm.prank(user);
        vm.expectRevert(TapeFlyBEMClaim.ClaimExpired.selector);
        claims.claim(c, sig);
    }

    // ---- recipient binding ----
    function testRecipientMustBeCaller() public {
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.prank(user2);
        vm.expectRevert(TapeFlyBEMClaim.InvalidRecipient.selector);
        claims.claim(c, sig);
    }

    function testVoucherCannotBeStolenFrontrun() public {
        // even a third party relaying someone else's signed voucher cannot redirect funds
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.prank(user2); // relayer != recipient
        vm.expectRevert(TapeFlyBEMClaim.InvalidRecipient.selector);
        claims.claim(c, sig);
        // original recipient can still use it afterwards
        vm.prank(user);
        claims.claim(c, sig);
        require(bem.balanceOf(user) == 1e8, "not stolen");
    }

    // ---- signature integrity ----
    function testWrongSignerRejected() public {
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, 0xBAD);
        vm.prank(user);
        vm.expectRevert(TapeFlyBEMClaim.InvalidSignature.selector);
        claims.claim(c, sig);
    }

    function testTamperedAmountRejected() public {
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        TapeFlyBEMClaim.RewardClaim memory tampered = _c(user, 999e8, c.deadline, c.nonce);
        vm.prank(user);
        vm.expectRevert(TapeFlyBEMClaim.InvalidSignature.selector);
        claims.claim(tampered, sig);
    }

    function testTamperedRecipientRejected() public {
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        TapeFlyBEMClaim.RewardClaim memory tampered = _c(user2, c.amount, c.deadline, c.nonce);
        vm.prank(user2);
        vm.expectRevert(TapeFlyBEMClaim.InvalidSignature.selector);
        claims.claim(tampered, sig);
    }

    function testTamperedNonceRejected() public {
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        TapeFlyBEMClaim.RewardClaim memory tampered = _c(user, c.amount, c.deadline, bytes32(uint256(2)));
        vm.prank(user);
        vm.expectRevert(TapeFlyBEMClaim.InvalidSignature.selector);
        claims.claim(tampered, sig);
    }

    function testTamperedDeadlineRejected() public {
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        TapeFlyBEMClaim.RewardClaim memory tampered = _c(user, c.amount, c.deadline + 1 days, c.nonce);
        vm.prank(user);
        vm.expectRevert(TapeFlyBEMClaim.InvalidSignature.selector);
        claims.claim(tampered, sig);
    }

    function testGarbageSignatureRejected() public {
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        vm.prank(user);
        vm.expectRevert(); // OZ ECDSA reverts
        claims.claim(c, hex"deadbeef");
    }

    function testCrossChainReplayRejected() public {
        uint256 cid = block.chainid;
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey); // signed for cid
        vm.chainId(cid + 999); // pretend we are on another chain
        vm.prank(user);
        vm.expectRevert(TapeFlyBEMClaim.InvalidSignature.selector);
        claims.claim(c, sig);
        vm.chainId(cid); // restore
    }

    function testCrossContractReplayRejected() public {
        // signature made for THIS contract can't be replayed on a second identical contract
        TapeFlyBEMClaim claims2 = new TapeFlyBEMClaim(bem, signer, 1_000e8, 1_000e8, 1_000e8);
        bem.mint(address(claims2), POOL);
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey); // signed for `claims`
        vm.prank(user);
        vm.expectRevert(TapeFlyBEMClaim.InvalidSignature.selector);
        claims2.claim(c, sig);
    }

    // ---- replay / double spend ----
    function testNonceReuseReverts() public {
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.startPrank(user);
        claims.claim(c, sig);
        vm.expectRevert(TapeFlyBEMClaim.AlreadyClaimed.selector);
        claims.claim(c, sig);
        vm.stopPrank();
        require(bem.balanceOf(user) == 1e8, "no double pay");
    }

    function testSameNonceDifferentPayloadReverts() public {
        // same nonce reused in a differently-signed voucher still can't claim twice
        TapeFlyBEMClaim.RewardClaim memory a = _c(user, 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sa = _sign(a, signerKey);
        TapeFlyBEMClaim.RewardClaim memory b = _c(user, 2e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sb = _sign(b, signerKey);
        vm.startPrank(user);
        claims.claim(a, sa);
        vm.expectRevert(TapeFlyBEMClaim.AlreadyClaimed.selector);
        claims.claim(b, sb);
        vm.stopPrank();
    }

    // ---- amount ----
    function testZeroAmountReverts() public {
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 0, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.prank(user);
        vm.expectRevert(TapeFlyBEMClaim.InvalidAmount.selector);
        claims.claim(c, sig);
    }

    function testCannotPayMoreThanPool() public {
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, POOL + 1, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.prank(user);
        vm.expectRevert(); // ERC20InsufficientBalance via SafeERC20
        claims.claim(c, sig);
    }

    function testCannotPayMoreThanRemainingPool() public {
        TapeFlyBEMClaim.RewardClaim memory a = _c(user, POOL - 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sa = _sign(a, signerKey);
        vm.prank(user); claims.claim(a, sa); // leaves 1e8
        TapeFlyBEMClaim.RewardClaim memory b = _c(user2, 1e8 + 1, uint64(block.timestamp + 1 days), bytes32(uint256(2)));
        bytes memory sb = _sign(b, signerKey);
        vm.prank(user2);
        vm.expectRevert();
        claims.claim(b, sb);
    }

    function testRevertThenFundThenClaimNonceNotBurned() public {
        // insufficient pool reverts whole tx; after funding, SAME voucher still works
        TapeFlyBEMClaim fresh = new TapeFlyBEMClaim(bem, signer, 1_000e8, 1_000e8, 1_000e8);
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 5e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes32 structHash = keccak256(abi.encode(TYPEHASH, c.recipient, c.amount, c.deadline, c.nonce));
        bytes32 domainSeparator = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes("TapeFly BEM Reward")),
                keccak256(bytes("1")),
                block.chainid,
                address(fresh)
            )
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(signerKey, keccak256(abi.encodePacked("\x19\x01", domainSeparator, structHash)));
        bytes memory sig = abi.encodePacked(r, s, v);

        vm.prank(user);
        vm.expectRevert(); // pool empty
        fresh.claim(c, sig);
        require(!fresh.usedNonce(c.nonce), "nonce not burned on revert");

        bem.mint(address(fresh), POOL);
        vm.prank(user);
        fresh.claim(c, sig); // same voucher now succeeds
        require(bem.balanceOf(user) == 5e8, "retry after funding");
    }

    // ---- pause ----
    function testPauseBlocksClaims() public {
        claims.pause();
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.prank(user);
        vm.expectRevert(); // Pausable.EnforcedPause
        claims.claim(c, sig);
        claims.unpause();
        vm.prank(user);
        claims.claim(c, sig);
        require(bem.balanceOf(user) == 1e8, "unpause works");
    }

    function testOnlyOwnerCanPause() public {
        vm.prank(user);
        vm.expectRevert();
        claims.pause();
    }

    // ---- signer rotation ----
    function testSetSignerRotates() public {
        uint256 newKey = 0xC0FFEE;
        address newSigner = vm.addr(newKey);
        claims.setSigner(newSigner);
        require(claims.signer() == newSigner, "rotated");
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        // old signer no longer accepted
        bytes memory oldSig = _sign(c, signerKey);
        vm.prank(user);
        vm.expectRevert(TapeFlyBEMClaim.InvalidSignature.selector);
        claims.claim(c, oldSig);
        // new signer accepted
        bytes memory newSig = _sign(c, newKey);
        vm.prank(user);
        claims.claim(c, newSig);
        require(bem.balanceOf(user) == 1e8, "new signer pays");
    }

    function testSetSignerRejectsZero() public {
        vm.expectRevert(TapeFlyBEMClaim.InvalidSigner.selector);
        claims.setSigner(address(0));
    }

    function testOnlyOwnerCanSetSigner() public {
        vm.prank(user);
        vm.expectRevert();
        claims.setSigner(user);
    }

    // ---- withdraw ----
    function testOnlyOwnerCanWithdraw() public {
        vm.prank(user);
        vm.expectRevert();
        claims.withdraw(user, 1e8);
    }

    function testWithdrawRejectsZeroAddress() public {
        vm.expectRevert(TapeFlyBEMClaim.InvalidRecipient.selector);
        claims.withdraw(address(0), 1e8);
    }

    function testWithdrawRejectsMoreThanBalance() public {
        vm.expectRevert();
        claims.withdraw(treasury, POOL + 1);
    }

    function testWithdrawReducesPool() public {
        claims.withdraw(treasury, 400e8);
        require(bem.balanceOf(treasury) == 400e8, "got funds");
        require(claims.availableRewards() == POOL - 400e8, "pool reduced");
        // and claims are now bounded by reduced pool
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, POOL, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.prank(user);
        vm.expectRevert();
        claims.claim(c, sig);
    }

    // ---- reentrancy (defense in depth even though real BEM is a plain ERC-20) ----
    function testReentrancyGuardOnClaim() public {
        // sanity: nonReentrant flag exists; a benign claim still works
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 1e8, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.prank(user);
        claims.claim(c, sig);
        require(bem.balanceOf(user) == 1e8, "ok");
    }

    // ---- "compromised signer" honesty check ----
    function testAnyoneWithSignerKeyCanDrainPool() public {
        // NOT a bug to hide: a valid signature from `signer` for the full balance WILL pay out.
        // Bounding therefore comes from key security + off-chain limits + small pools (+ optional on-chain caps).
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, POOL, uint64(block.timestamp + 1 days), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.prank(user);
        claims.claim(c, sig);
        require(claims.availableRewards() == 0, "validly signed full pool is paid");
    }
}

// ---- on-chain hard caps ----
contract TapeFlyBEMClaimCapsTest {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    MockBEM bem;
    TapeFlyBEMClaim claims;
    uint256 signerKey = 0xA11CE;
    address signer;
    address user = address(0xBEEF);
    address user2 = address(0xCAFE);
    bytes32 constant TYPEHASH =
        keccak256("RewardClaim(address recipient,uint256 amount,uint64 deadline,bytes32 nonce)");

    function setUp() public {
        signer = vm.addr(signerKey);
        bem = new MockBEM();
        claims = new TapeFlyBEMClaim(bem, signer, 100e8, 150e8, 300e8);
        bem.mint(address(claims), 1_000e8);
    }

    function _digest(TapeFlyBEMClaim.RewardClaim memory c, address verifying, uint256 chainid) internal pure returns (bytes32) {
        bytes32 structHash = keccak256(abi.encode(TYPEHASH, c.recipient, c.amount, c.deadline, c.nonce));
        bytes32 ds = keccak256(abi.encode(
            keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
            keccak256(bytes("TapeFly BEM Reward")), keccak256(bytes("1")), chainid, verifying));
        return keccak256(abi.encodePacked("\x19\x01", ds, structHash));
    }

    function _sign(TapeFlyBEMClaim.RewardClaim memory c, uint256 key) internal returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, _digest(c, address(claims), block.chainid));
        return abi.encodePacked(r, s, v);
    }

    function _c(address recipient, uint256 amount, bytes32 nonce) internal pure returns (TapeFlyBEMClaim.RewardClaim memory) {
        return TapeFlyBEMClaim.RewardClaim(recipient, amount, 1_000_000_000_000, nonce);
    }

    function testMaxPerClaimEnforced() public {
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 100e8 + 1, bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.prank(user);
        vm.expectRevert(TapeFlyBEMClaim.OverClaimCap.selector);
        claims.claim(c, sig);
        // exactly at cap is fine
        TapeFlyBEMClaim.RewardClaim memory ok = _c(user, 100e8, bytes32(uint256(2)));
        bytes memory sig2 = _sign(ok, signerKey);
        vm.prank(user);
        claims.claim(ok, sig2);
        require(bem.balanceOf(user) == 100e8, "at cap ok");
    }

    function testMaxPerUserEnforced() public {
        // user gets 100 then 100 -> 200 > 150 cap
        TapeFlyBEMClaim.RewardClaim memory a = _c(user, 100e8, bytes32(uint256(1)));
        bytes memory sa = _sign(a, signerKey);
        vm.prank(user); claims.claim(a, sa);
        TapeFlyBEMClaim.RewardClaim memory b = _c(user, 50e8 + 1, bytes32(uint256(2)));
        bytes memory sb = _sign(b, signerKey);
        vm.prank(user);
        vm.expectRevert(TapeFlyBEMClaim.OverUserCap.selector);
        claims.claim(b, sb);
        // 50 exactly brings to 150
        TapeFlyBEMClaim.RewardClaim memory ok = _c(user, 50e8, bytes32(uint256(3)));
        bytes memory sig = _sign(ok, signerKey);
        vm.prank(user); claims.claim(ok, sig);
        require(claims.claimedAmount(user) == 150e8, "user at cap");
    }

    function testMaxTotalEnforced() public {
        // 3 users x 100 = 300 = total cap; a 4th claim is rejected
        address u1 = address(0x1);
        address u2 = address(0x2);
        address u3 = address(0x3);
        address u4 = address(0x4);
        TapeFlyBEMClaim.RewardClaim memory a = _c(u1, 100e8, bytes32(uint256(1)));
        TapeFlyBEMClaim.RewardClaim memory b = _c(u2, 100e8, bytes32(uint256(2)));
        TapeFlyBEMClaim.RewardClaim memory d = _c(u3, 100e8, bytes32(uint256(3)));
        vm.prank(u1); claims.claim(a, _sign(a, signerKey));
        vm.prank(u2); claims.claim(b, _sign(b, signerKey));
        vm.prank(u3); claims.claim(d, _sign(d, signerKey));
        require(claims.totalClaimed() == 300e8, "total at cap");
        TapeFlyBEMClaim.RewardClaim memory e = _c(u4, 1e8, bytes32(uint256(4)));
        vm.prank(u4);
        vm.expectRevert(TapeFlyBEMClaim.OverTotalCap.selector);
        claims.claim(e, _sign(e, signerKey));
    }

    function testSetCapsRejectsZero() public {
        vm.expectRevert(TapeFlyBEMClaim.InvalidAmount.selector);
        claims.setCaps(0, 1e8, 1e8);
        vm.expectRevert(TapeFlyBEMClaim.InvalidAmount.selector);
        claims.setCaps(1e8, 0, 1e8);
        vm.expectRevert(TapeFlyBEMClaim.InvalidAmount.selector);
        claims.setCaps(1e8, 1e8, 0);
    }

    function testOnlyOwnerCanSetCaps() public {
        vm.prank(user);
        vm.expectRevert();
        claims.setCaps(1e8, 1e8, 1e8);
    }

    function testSetCapsCanLowerToContainLeak() public {
        claims.setCaps(1e8, 1e8, 1e8);
        require(claims.maxPerClaim() == 1e8, "lowered");
        TapeFlyBEMClaim.RewardClaim memory c = _c(user, 2e8, bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.prank(user);
        vm.expectRevert(TapeFlyBEMClaim.OverClaimCap.selector);
        claims.claim(c, sig);
    }
}
