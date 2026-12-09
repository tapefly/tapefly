// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {TapeFlyCircuitClaims} from "../src/TapeFlyCircuitClaims.sol";

interface Vm {
    function envUint(string calldata name) external view returns (uint256);
    function envAddress(string calldata name) external view returns (address);
    function startBroadcast(uint256 privateKey) external;
    function stopBroadcast() external;
}

contract DeployTapeFlyCircuitClaims {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    event Deployed(address claims, address signer);

    function run() external returns (TapeFlyCircuitClaims claims) {
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address claimSigner = vm.envAddress("CLAIM_SIGNER_ADDRESS");

        vm.startBroadcast(deployerKey);
        claims = new TapeFlyCircuitClaims(claimSigner);
        vm.stopBroadcast();

        emit Deployed(address(claims), claimSigner);
    }
}
