// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {TapeFlyPassport721} from "../src/TapeFlyPassport721.sol";

interface Vm721 {
    function envUint(string calldata name) external view returns (uint256);
    function envAddress(string calldata name) external view returns (address);
    function startBroadcast(uint256 privateKey) external;
    function stopBroadcast() external;
}

contract DeployTapeFlyPassport721 {
    Vm721 private constant vm = Vm721(address(uint160(uint256(keccak256("hevm cheat code")))));

    event Deployed(address passport, address signer);

    function run() external returns (TapeFlyPassport721 passport) {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address claimSigner = vm.envAddress("CLAIM_SIGNER_ADDRESS");

        vm.startBroadcast(deployerKey);
        passport = new TapeFlyPassport721(claimSigner);
        vm.stopBroadcast();

        emit Deployed(address(passport), claimSigner);
    }
}
