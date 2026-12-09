# Fly One · giant fiber escape circuit


- Source: FlyWire Codex 783
- Citation: FlyWire Consortium; Dorkenwald et al., Neuronal wiring diagram of an adult brain, Nature 634, 124–138 (2024). CC BY 4.0.
- Simplification: Binary threshold neurons updated once per step; synapse counts quantised to integer weights; only the strongest inputs kept; modulatory transmitters left out.

| Neuron | FlyWire root id | Inputs | Excitatory / inhibitory | Threshold |
|---|---|---|---|---|
| GF_720575940622838154 | 720575940622838154 | 17 | 13 / 4 | 4 |
| GF_720575940632499757 | 720575940632499757 | 17 | 13 / 4 | 4 |

**Circuit:** 370 two-input NAND gates, logic depth 40, 35 input bits (33 sensory + 2 previous spikes), 2 outputs. Removing 33 gates outside the output dependency cones leaves 337 gates for the TapeOut record.

**Checks:** 96,000 input vectors give exactly the same spikes as the weighted-sum reference. After the final TapeOut reordering, another 100,000 vectors match the original outputs.

## X Layer deployment

- Processor: `0xDFd3A2BB3a0B8bCDEBCD2230671c0af335b6A322`
- Transistors: `0x797c9Fa39723b0Aa7eD95C82163c258547D68E50`
- Circuit: `#1`
- Size: 337 NAND records, 2,359 bytes
- Netlist SHA-256: `7478c7e0aaa3492cc84f957871f4c2ed8a9e55ea57029e37244cba9474e56106`
- Tape-out transaction: `0xf0dc458efd3c3ea3a5757224ba06910ed95e19ca5abb0c5b691b005b9733d017`
- Verification: 2,048 sampled answers identical; stored bytes match the public TapeOut payload.
