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
}

contract MockBEM is ERC20 {
    constructor() ERC20("BEM", "BEM") {}
    function decimals() public pure override returns (uint8) { return 8; }
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}

contract TapeFlyBEMClaimTest {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    MockBEM bem;
    TapeFlyBEMClaim claims;

    uint256 signerKey = 0xA11CE;
    address signer;
    address treasury = address(0xF00D);
    address user = address(0xBEEF);

    bytes32 constant TYPEHASH =
        keccak256("RewardClaim(address recipient,uint256 amount,uint64 deadline,bytes32 nonce)");

    function setUp() public {
        signer = vm.addr(signerKey);
        bem = new MockBEM();
        claims = new TapeFlyBEMClaim(bem, signer, 1_000e8, 1_000e8, 1_000e8);
        bem.mint(address(claims), 1_000e8); // 1000 BEM pool, 8 decimals
    }

    function _sign(TapeFlyBEMClaim.RewardClaim memory c, uint256 key) internal returns (bytes memory) {
        bytes32 structHash = keccak256(abi.encode(TYPEHASH, c.recipient, c.amount, c.deadline, c.nonce));
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", claims.domainSeparator(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest);
        return abi.encodePacked(r, s, v);
    }

    function _claim(bytes32 nonce) internal pure returns (TapeFlyBEMClaim.RewardClaim memory) {
        return TapeFlyBEMClaim.RewardClaim(address(0xBEEF), 5e8, uint64(1_000_000_000_000), nonce);
    }

    function testClaimPaysBEM() public {
        TapeFlyBEMClaim.RewardClaim memory c = _claim(bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.prank(user);
        claims.claim(c, sig);
        require(bem.balanceOf(user) == 5e8, "no payout");
        require(claims.claimedAmount(user) == 5e8, "claimedAmount");
        require(claims.totalClaimed() == 5e8, "totalClaimed");
        require(claims.availableRewards() == 1_000e8 - 5e8, "pool");
    }

    function testCannotReuseNonce() public {
        TapeFlyBEMClaim.RewardClaim memory c = _claim(bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.startPrank(user);
        claims.claim(c, sig);
        vm.expectRevert(TapeFlyBEMClaim.AlreadyClaimed.selector);
        claims.claim(c, sig);
        vm.stopPrank();
    }

    function testBadSignerRejected() public {
        TapeFlyBEMClaim.RewardClaim memory c = _claim(bytes32(uint256(1)));
        bytes memory sig = _sign(c, 0xBAD);
        vm.prank(user);
        vm.expectRevert(TapeFlyBEMClaim.InvalidSignature.selector);
        claims.claim(c, sig);
    }

    function testExpiredRejected() public {
        TapeFlyBEMClaim.RewardClaim memory c =
            TapeFlyBEMClaim.RewardClaim(user, 5e8, uint64(0), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.prank(user);
        vm.expectRevert(TapeFlyBEMClaim.ClaimExpired.selector);
        claims.claim(c, sig);
    }

    function testRecipientMustBeCaller() public {
        TapeFlyBEMClaim.RewardClaim memory c = _claim(bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.prank(treasury);
        vm.expectRevert(TapeFlyBEMClaim.InvalidRecipient.selector);
        claims.claim(c, sig);
    }

    function testCannotPayMoreThanPool() public {
        TapeFlyBEMClaim.RewardClaim memory c =
            TapeFlyBEMClaim.RewardClaim(user, 1_001e8, uint64(1_000_000_000_000), bytes32(uint256(1)));
        bytes memory sig = _sign(c, signerKey);
        vm.prank(user);
        vm.expectRevert();
        claims.claim(c, sig);
    }
}
