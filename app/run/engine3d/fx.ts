import * as THREE from "three";
import { toon } from "./toon";

/*
 * Battle effects layer (render-only, never touches the deterministic sim):
 * - star flashes: muzzle flashes and impact pops (additive sprites)
 * - shockwave rings on the agar
 * - chitin debris that tumbles, bounces and settles
 * - cartoon smoke puffs
 * Everything is pooled; nothing allocates per frame once warm.
 */

const MAX_DEBRIS = 260;
const MAX_PUFFS = 90;

let starTex: THREE.Texture | null = null;
function starTexture(): THREE.Texture {
  if (starTex) return starTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const glow = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  glow.addColorStop(0, "rgba(255,255,255,1)");
  glow.addColorStop(0.18, "rgba(255,255,255,0.85)");
  glow.addColorStop(0.45, "rgba(255,255,255,0.18)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, 128, 128);
  // four sharp rays: the comic "pow" star
  g.fillStyle = "rgba(255,255,255,0.95)";
  for (let i = 0; i < 4; i++) {
    g.save();
    g.translate(64, 64);
    g.rotate((i * Math.PI) / 2);
    g.beginPath();
    g.moveTo(0, -62);
    g.lineTo(7, 0);
    g.lineTo(0, 62);
    g.lineTo(-7, 0);
    g.closePath();
    g.fill();
    g.restore();
  }
  starTex = new THREE.CanvasTexture(c);
  return starTex;
}

interface Flash {
  sprite: THREE.Sprite;
  life: number;
  maxLife: number;
  size: number;
}

interface Wave {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  radius: number;
}

interface Chunk {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  rx: number; ry: number; spin: number;
  life: number; maxLife: number;
  size: number;
  color: THREE.Color;
}

interface Puff {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; maxLife: number;
  size: number;
}

export class BattleFX {
  private flashes: Flash[] = [];
  private flashPool: THREE.Sprite[] = [];
  private waves: Wave[] = [];
  private wavePool: THREE.Mesh[] = [];
  private waveGeo = new THREE.RingGeometry(0.82, 1, 56);
  private chunks: Chunk[] = [];
  private puffs: Puff[] = [];
  private debrisMesh: THREE.InstancedMesh;
  private puffMesh: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private tmp = new THREE.Color();

  constructor(private scene: THREE.Scene) {
    const shard = new THREE.TetrahedronGeometry(1, 0);
    shard.scale(1, 0.55, 0.8);
    this.debrisMesh = new THREE.InstancedMesh(shard, toon("#FFFFFF"), MAX_DEBRIS);
    this.debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.debrisMesh.setColorAt(0, new THREE.Color("#FFFFFF"));
    this.debrisMesh.count = 0;
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.castShadow = true;
    scene.add(this.debrisMesh);

    this.puffMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), toon("#DCE8E4"), MAX_PUFFS);
    this.puffMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.puffMesh.count = 0;
    this.puffMesh.frustumCulled = false;
    scene.add(this.puffMesh);
  }

  /** Additive star flash (muzzle flash, impact pop). */
  flash(x: number, y: number, z: number, color: string, size: number, life = 0.09) {
    let sprite = this.flashPool.pop();
    if (!sprite) {
      sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: starTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false })
      );
      sprite.renderOrder = 8;
      this.scene.add(sprite);
    }
    const mat = sprite.material as THREE.SpriteMaterial;
    mat.color.set(color).multiplyScalar(1.6);
    mat.rotation = Math.random() * Math.PI;
    mat.opacity = 1;
    sprite.position.set(x, y, z);
    sprite.scale.setScalar(size);
    sprite.visible = true;
    this.flashes.push({ sprite, life: 0, maxLife: life, size });
  }

  /** Expanding ring on the agar. */
  shockwave(x: number, z: number, color: string, radius: number, life = 0.35) {
    let m = this.wavePool.pop();
    if (!m) {
      m = new THREE.Mesh(
        this.waveGeo,
        new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
      );
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 2;
      this.scene.add(m);
    }
    (m.material as THREE.MeshBasicMaterial).color.set(color).multiplyScalar(1.5);
    m.position.set(x, 0.07, z);
    m.visible = true;
    this.waves.push({ mesh: m, life: 0, maxLife: life, radius });
  }

  /** Shell shards that burst out, tumble, bounce once or twice and settle. */
  debris(x: number, z: number, color: string, count: number, size = 0.14, y = 0.9) {
    const col = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      if (this.chunks.length >= MAX_DEBRIS) this.chunks.shift();
      const a = Math.random() * Math.PI * 2;
      const sp = 2.5 + Math.random() * 5;
      this.chunks.push({
        x, y, z,
        vx: Math.cos(a) * sp, vy: 3 + Math.random() * 5, vz: Math.sin(a) * sp,
        rx: Math.random() * 6, ry: Math.random() * 6, spin: (Math.random() - 0.5) * 22,
        life: 0, maxLife: 0.9 + Math.random() * 0.6,
        size: size * (0.6 + Math.random() * 0.9),
        // a few dark underside shards mixed into the shell colour
        color: i % 4 === 0 ? new THREE.Color("#2C2024") : col,
      });
    }
  }

  /** Cartoon smoke: puffs that swell fast, drift up and shrink away. */
  smoke(x: number, z: number, count: number, size = 0.45) {
    for (let i = 0; i < count; i++) {
      if (this.puffs.length >= MAX_PUFFS) this.puffs.shift();
      const a = Math.random() * Math.PI * 2;
      const sp = 0.8 + Math.random() * 1.6;
      this.puffs.push({
        x: x + Math.cos(a) * 0.3, y: 0.5 + Math.random() * 0.5, z: z + Math.sin(a) * 0.3,
        vx: Math.cos(a) * sp, vy: 0.8 + Math.random() * 1.2, vz: Math.sin(a) * sp,
        life: 0, maxLife: 0.45 + Math.random() * 0.3,
        size: size * (0.7 + Math.random() * 0.6),
      });
    }
  }

  update(dt: number) {
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life += dt;
      const k = f.life / f.maxLife;
      const mat = f.sprite.material as THREE.SpriteMaterial;
      mat.opacity = Math.max(0, 1 - k);
      f.sprite.scale.setScalar(f.size * (0.7 + k * 0.6));
      if (k >= 1) {
        f.sprite.visible = false;
        this.flashPool.push(f.sprite);
        this.flashes.splice(i, 1);
      }
    }

    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.life += dt;
      const k = w.life / w.maxLife;
      const ease = 1 - (1 - Math.min(1, k)) ** 3;
      w.mesh.scale.setScalar(0.2 + ease * w.radius);
      (w.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - k) * 0.9;
      if (k >= 1) {
        w.mesh.visible = false;
        this.wavePool.push(w.mesh);
        this.waves.splice(i, 1);
      }
    }

    let n = 0;
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const c = this.chunks[i];
      c.life += dt;
      if (c.life >= c.maxLife) {
        this.chunks.splice(i, 1);
        continue;
      }
      c.vy -= 22 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.z += c.vz * dt;
      if (c.y < c.size * 0.4) {
        // bounce, lose energy, slide to a stop
        c.y = c.size * 0.4;
        c.vy = Math.abs(c.vy) * 0.35;
        c.vx *= 0.55;
        c.vz *= 0.55;
        c.spin *= 0.5;
      }
      c.rx += c.spin * dt;
      c.ry += c.spin * 0.7 * dt;
    }
    for (const c of this.chunks) {
      const fade = Math.min(1, (c.maxLife - c.life) / 0.25);
      this.dummy.position.set(c.x, c.y, c.z);
      this.dummy.rotation.set(c.rx, c.ry, 0);
      this.dummy.scale.setScalar(c.size * fade);
      this.dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(n, this.dummy.matrix);
      this.debrisMesh.setColorAt(n, c.color);
      n++;
    }
    this.debrisMesh.count = n;
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;

    n = 0;
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.puffs.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 1 - 3 * dt;
      p.vz *= 1 - 3 * dt;
    }
    for (const p of this.puffs) {
      const k = p.life / p.maxLife;
      // swell quickly, then shrink away
      const s = k < 0.25 ? k / 0.25 : 1 - (k - 0.25) / 0.75;
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(Math.max(0.001, p.size * s));
      this.dummy.updateMatrix();
      this.puffMesh.setMatrixAt(n, this.dummy.matrix);
      n++;
    }
    this.puffMesh.count = n;
    this.puffMesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.debrisMesh.dispose();
    this.puffMesh.dispose();
    this.waveGeo.dispose();
  }
}
