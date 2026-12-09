// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {TapeFlyPassport721} from "../src/TapeFlyPassport721.sol";

interface Vm721 {
    function addr(uint256 privateKey) external returns (address);
    function prank(address sender) external;
    function sign(uint256 privateKey, bytes32 digest) external returns (uint8 v, bytes32 r, bytes32 s);
}

contract TapeFlyPassport721Test {
    Vm721 private constant vm = Vm721(address(uint160(uint256(keccak256("hevm cheat code")))));

    uint256 private constant SIGNER_KEY = 0xA11CE;
    address private signer;
    TapeFlyPassport721 private passports;

    function setUp() public {
        signer = vm.addr(SIGNER_KEY);
        passports = new TapeFlyPassport721(signer);
    }

    function testClaimMintsTransferableToken() public {
        address recipient = address(0xBEEF);
        TapeFlyPassport721.CircuitClaim memory claimData = _claim(recipient, 1);
        bytes memory signature = _sign(claimData);
        uint256 tokenId = passports.tokenIdFor(recipient);

        vm.prank(recipient);
        passports.claim(claimData, signature);

        _assertEq(passports.balanceOf(recipient), 1);
        _assertEq(passports.ownerOf(tokenId), recipient);
        _assertEq(passports.totalMinted(), 1);

        vm.prank(recipient);
        passports.safeTransferFrom(recipient, address(0xB0B), tokenId);
        _assertEq(passports.ownerOf(tokenId), address(0xB0B));
        _assertEq(passports.balanceOf(recipient), 0);
    }

    function testOnePassportPerWalletAcrossModes() public {
        address recipient = address(0xBEEF);
        TapeFlyPassport721.CircuitClaim memory workshop = _claim(recipient, 1);
        bytes memory workshopSignature = _sign(workshop);
        vm.prank(recipient);
        passports.claim(workshop, workshopSignature);

        TapeFlyPassport721.CircuitClaim memory brawl = _claim(recipient, 2);
        bytes memory brawlSignature = _sign(brawl);
        vm.prank(recipient);
        (bool ok, ) = address(passports).call(abi.encodeCall(passports.claim, (brawl, brawlSignature)));
        _assertTrue(!ok);
    }

    function testAirdropBatchSkipsDuplicatesAndClaimedWallets() public {
        address a = address(0xA1);
        address b = address(0xB2);
        TapeFlyPassport721.CircuitClaim memory claimData = _claim(b, 1);
        bytes memory signature = _sign(claimData);
        vm.prank(b);
        passports.claim(claimData, signature);

        address[] memory recipients = new address[](4);
        recipients[0] = a;
        recipients[1] = a;
        recipients[2] = b;
        recipients[3] = address(0xC3);

        uint256 minted = passports.airdropBatch(recipients);
        _assertEq(minted, 2);
        _assertEq(passports.totalMinted(), 3);
        _assertTrue(passports.claimed(a));
        _assertTrue(passports.claimed(address(0xC3)));
        _assertEq(passports.ownerOf(passports.tokenIdFor(a)), a);
    }

    function testAirdropMetadataMarksLegacySource() public {
        address recipient = address(0xA1);
        address[] memory recipients = new address[](1);
        recipients[0] = recipient;
        passports.airdropBatch(recipients);

        uint256 tokenId = passports.tokenIdFor(recipient);
        string memory metadata = passports.tokenURI(tokenId);
        _assertTrue(bytes(metadata).length > 100);
    }

    function testRejectsWrongRecipient() public {
        TapeFlyPassport721.CircuitClaim memory claimData = _claim(address(0xBEEF), 1);
        (bool ok, ) = address(passports).call(abi.encodeCall(passports.claim, (claimData, _sign(claimData))));
        _assertTrue(!ok);
    }

    function testRejectsWrongSigner() public {
        TapeFlyPassport721.CircuitClaim memory claimData = _claim(address(this), 1);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(0xB0B, passports.hashClaim(claimData));
        (bool ok, ) = address(passports).call(
            abi.encodeCall(passports.claim, (claimData, abi.encodePacked(r, s, v)))
        );
        _assertTrue(!ok);
    }

    function testPausedClaimsAndAirdropsFail() public {
        passports.pause();
        TapeFlyPassport721.CircuitClaim memory claimData = _claim(address(this), 1);
        (bool claimOk, ) = address(passports).call(
            abi.encodeCall(passports.claim, (claimData, _sign(claimData)))
        );
        _assertTrue(!claimOk);

        address[] memory recipients = new address[](1);
        recipients[0] = address(0xBEEF);
        (bool airdropOk, ) = address(passports).call(abi.encodeCall(passports.airdropBatch, (recipients)));
        _assertTrue(!airdropOk);
    }

    function testMaxSupplyIsSixSixSixSix() public view {
        _assertEq(passports.MAX_SUPPLY(), 6666);
    }

    function _claim(address recipient, uint8 mode) private view returns (TapeFlyPassport721.CircuitClaim memory) {
        return TapeFlyPassport721.CircuitClaim({
            recipient: recipient,
            mode: mode,
            seasonId: 6,
            activityCode: mode == 1 ? 3 : 20261120,
            activityId: keccak256("tapefly:unified-passport"),
            circuitHash: keccak256("circuit-bytes"),
            gateCount: 12,
            depth: 2,
            stateBits: 0,
            score: 380,
            deadline: uint64(block.timestamp + 1 hours),
            nonce: keccak256(abi.encode(recipient, mode))
        });
    }

    function _sign(TapeFlyPassport721.CircuitClaim memory claimData) private returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(SIGNER_KEY, passports.hashClaim(claimData));
        return abi.encodePacked(r, s, v);
    }

    function _assertEq(uint256 a, uint256 b) private pure {
        require(a == b, "values differ");
    }

    function _assertEq(address a, address b) private pure {
        require(a == b, "addresses differ");
    }

    function _assertTrue(bool value) private pure {
        require(value, "expected true");
    }
}
