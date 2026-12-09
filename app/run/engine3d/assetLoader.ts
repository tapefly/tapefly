import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export type AssetKey =
  | "fly_chassis"
  | "enemy_mite"
  | "enemy_charger"
  | "enemy_scarab"
  | "enemy_spitter"
  | "boss_matriarch";

const ASSET_URLS: Record<AssetKey, string> = {
  fly_chassis: "/models/fly_chassis.glb",
  enemy_mite: "/models/enemy_mite.glb",
  enemy_charger: "/models/enemy_charger.glb",
  enemy_scarab: "/models/enemy_scarab.glb",
  enemy_spitter: "/models/enemy_spitter.glb",
  boss_matriarch: "/models/boss_matriarch.glb",
};

/**
 * Hybrid GLB asset manager.
 * Preloads sculpted `.glb` meshes from `public/models/` when present and
 * falls back cleanly to the articulated procedural rigs in `models.ts`.
 */
export class LabAssetManager {
  private loader = new GLTFLoader();
  private cache = new Map<AssetKey, THREE.Group>();
  private attempted = new Set<AssetKey>();
  /** null = not checked yet; false = no manifest, stay procedural (no 404 spam). */
  private manifest: Promise<boolean> | null = null;

  async preloadAll(): Promise<void> {
    if (!this.manifest) this.manifest = this.fetchManifest();
    if (!(await this.manifest)) return;
    const keys = Object.keys(ASSET_URLS) as AssetKey[];
    await Promise.allSettled(keys.map((k) => this.loadOne(k)));
  }

  /** One cheap probe for the optional model pack; a 404 here means procedural is intended. */
  private fetchManifest(): Promise<boolean> {
    return fetch("/models/manifest.json")
      .then((r) => (r.ok ? r.json() : false))
      .then((j) => (Array.isArray(j) ? true : Array.isArray(j?.models) || j?.ok === true))
      .catch(() => false);
  }

  private async loadOne(key: AssetKey): Promise<void> {
    if (this.attempted.has(key)) return;
    this.attempted.add(key);
    try {
      const gltf = await this.loader.loadAsync(ASSET_URLS[key]);
      gltf.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
        }
      });
      this.cache.set(key, gltf.scene);
    } catch {
      // Expected until custom .glb assets are placed in public/models/
    }
  }

  getModelClone(key: AssetKey): THREE.Group | null {
    const template = this.cache.get(key);
    return template ? template.clone(true) : null;
  }
}
