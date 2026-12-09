# TapeFly 3D Asset Pipeline Specification (Blender -> Three.js)

`app/run/engine3d/assetLoader.ts` automatically loads `.glb` meshes from `public/models/` and falls back cleanly to the articulated procedural rigs in `models.ts` if any file is absent.

## Expected Files
| File | Poly Budget | Scale (Y-up, +X forward) | Required Named Socket Nodes |
| :--- | :--- | :--- | :--- |
| `public/models/fly_chassis.glb` | 1,800 - 3,500 tris | Length ~2.0m | `socket_core`, `socket_wing_L`, `socket_wing_R` |
| `public/models/enemy_mite.glb` | 600 - 1,200 tris | Diameter ~1.4m | None |
| `public/models/enemy_charger.glb` | 1,000 - 1,800 tris | Length ~2.2m | None |
| `public/models/enemy_scarab.glb` | 1,200 - 2,000 tris | Width ~1.7m | None |
| `public/models/enemy_spitter.glb` | 900 - 1,600 tris | Diameter ~1.6m | None |
| `public/models/boss_matriarch.glb` | 4,000 - 7,500 tris | Span ~6.5m | Optional `socket_vent` |

## Material Palette Alignment (docs/DESIGN.md)
- Primary Anodized Chitin: `#1B3B42` (metallic `0.78`, roughness `0.28`)
- Secondary Chassis Frame: `#0C252B` (metallic `0.85`, roughness `0.35`)
- Brass Hardware Trim: `#B58A3A` (metallic `0.88`, roughness `0.30`)
- Emissive Compound Eyes & Danger: `#F0454F`
- Emissive NAND Core / Overheat Vent: `#F2B64B`
- Emissive Acid / Emerald Sugar: `#A3E36A`
