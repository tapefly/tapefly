import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { ARENA_RADIUS, CHIP_CATALOG } from "@/sim/expedition/catalog";
import type { ExpeditionState } from "@/sim/expedition/types";
import { createAgarDishMaterial, MicroscopeOpticsShader } from "./shaders";
import { LabAssetManager } from "./assetLoader";
import { addInk, noInk, toon } from "./toon";
import { BattleFX } from "./fx";
import { buildLabProps } from "./props";
import { animateFlyParts, animateLegs, createContactShadow, createEnemyRig, createMechanicalFlyRig, syncFlyChassisMeshes, type EnemyRig, type FlyRig } from "./models";

interface SparkParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  color: THREE.Color;
  scale: number;
}

const MAX_PROJECTILES = 240;
const MAX_SUGARS = 180;
const MAX_SPARKS = 320;

export class LabRenderer3D {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private opticsPass: ShaderPass;
  private environmentTarget: THREE.WebGLRenderTarget;
  private agarMat: THREE.ShaderMaterial;

  private assets = new LabAssetManager();
  private flyRig: FlyRig;
  private enemyRigs = new Map<number, EnemyRig>();
  private poolMeshes = new Map<number, THREE.Mesh>();
  private arcLinesGroup = new THREE.Group();
  private pillarMeshes: THREE.Mesh[] = [];

  private projInstanced: THREE.InstancedMesh;
  private projGlowInstanced: THREE.InstancedMesh;
  private playerMarker = new THREE.Group();
  private hpBars = new Map<number, { group: THREE.Group; fill: THREE.Mesh; width: number }>();
  private hpBarGeo = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
  /** killed enemies shrink out over a few frames instead of popping off */
  private dyingRigs: { rig: EnemyRig; t: number }[] = [];
  private rigAge = new Map<number, number>();
  private fx!: BattleFX;
  /** projectile ids already seen, so each new shot gets exactly one muzzle flash */
  private seenShots = new Set<number>();
  private nextSeen = new Set<number>();
  /** dash afterimages: amber silhouettes cloned from the fly */
  private ghosts: { obj: THREE.Object3D; mat: THREE.MeshBasicMaterial; life: number }[] = [];
  private ghostSig = "";
  private ghostTimer = 0;
  private ghostNext = 0;
  private killSpots: { x: number; z: number }[] = [];
  /** camera recoil from our own guns, decays quickly */
  private camKick = new THREE.Vector3();
  /** flat danger dots under enemy bullets so their path reads on the floor */
  private dangerDots!: THREE.InstancedMesh;
  /** player preference: screen shake on/off (set from the settings menu) */
  shakeEnabled = true;
  /** UI language for in-world labels */
  lang: "zh" | "en" = "en";
  private holos: { sprite: THREE.Sprite; life: number }[] = [];
  private bloomPass!: UnrealBloomPass;
  private lowQuality = false;
  /** colour-blind palette: danger red -> orange, acid green -> cyan */
  colorblind = false;
  showDamageNumbers = true;
  /** the 2D view hides the reticle under auto-aim; the 3D scene keeps it */
  autoAim = false;
  private hemi!: THREE.HemisphereLight;
  private key!: THREE.DirectionalLight;
  private rim!: THREE.DirectionalLight;
  private holoPool: THREE.Sprite[] = [];
  private sugarInstanced: THREE.InstancedMesh;
  private sparkInstanced: THREE.InstancedMesh;
  private sparks: SparkParticle[] = [];

  private raycaster = new THREE.Raycaster();
  private aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.0);
  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();
  private camPos = new THREE.Vector3(0, 16.5, 12.2);
  private camTarget = new THREE.Vector3(0, 0.7, 0);
  private desiredCamPos = new THREE.Vector3();
  private desiredCamTarget = new THREE.Vector3();
  private workshopOrbitAngle = 0;

  // aiming reticle on the agar + floating damage numbers
  private reticle: THREE.Group = new THREE.Group();
  private dmgPops: { sprite: THREE.Sprite; life: number; maxLife: number; base: number; vx: number }[] = [];
  private dmgPool: THREE.Sprite[] = [];
  private readonly BASE_FOV = 46;

  constructor(private container: HTMLElement) {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    // preserveDrawingBuffer keeps the composited frame readable after present so
    // taken screenshots never capture a cleared buffer.
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Neutral keeps the flat toon colours saturated (ACES greys them out)
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#06191E");
    this.scene.fog = new THREE.FogExp2("#06191E", 0.011);
    const room = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.environmentTarget = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.environmentTarget.texture;
    this.scene.environmentIntensity = 0.8;
    room.dispose();
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.5, 160);
    this.camera.position.copy(this.camPos);

    // Post-processing pipeline: Bloom -> Microscope Optics -> SMAA -> Output.
    // NOTE: a multisampled (samples:4) compositor target intermittently fails to
    // resolve on ANGLE-Metal and presents fully black frames, so we keep the
    // target single-sampled and anti-alias in linear space with SMAA instead.
    const msaaTarget = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 0 });
    this.composer = new EffectComposer(this.renderer, msaaTarget);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.38, 0.4, 1.0);
    this.composer.addPass(bloom);
    this.bloomPass = bloom;
    this.opticsPass = new ShaderPass(MicroscopeOpticsShader);
    this.composer.addPass(this.opticsPass);
    this.composer.addPass(new SMAAPass());
    this.composer.addPass(new OutputPass());

    // Microscope studio lighting. Directional lights only: the old point-light
    // rim/fill (intensity 16 / 8 with physical decay) barely reached the arena.
    const hemi = new THREE.HemisphereLight("#D8F0EA", "#2A3A3C", 1.35);
    this.scene.add(hemi);
    this.hemi = hemi;

    const key = new THREE.DirectionalLight("#FFF4E0", 2.7);
    key.position.set(10, 26, 12);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -22;
    key.shadow.camera.right = 22;
    key.shadow.camera.top = 22;
    key.shadow.camera.bottom = -22;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 70;
    key.shadow.normalBias = 0.03;
    key.shadow.bias = -0.0004;
    key.shadow.radius = 3;
    this.scene.add(key);
    this.key = key;

    // cool rim from behind the action: carves silhouettes out of the agar
    const rimLight = new THREE.DirectionalLight("#9FE6EA", 1.3);
    rimLight.position.set(-8, 10, -22);
    this.scene.add(rimLight);
    this.rim = rimLight;

    // warm low fill from the camera side so chitin and metal read in the shadows
    const fill = new THREE.DirectionalLight("#FFE2B0", 0.45);
    fill.position.set(6, 6, 18);
    this.scene.add(fill);

    // the lab bench the dish sits on, so the arena is not floating in a void
    const bench = new THREE.Mesh(
      new THREE.CircleGeometry(90, 64),
      toon("#10282D")
    );
    bench.rotation.x = -Math.PI / 2;
    bench.position.y = -0.06;
    bench.receiveShadow = true;
    this.scene.add(bench);
    buildLabProps(this.scene);
    const benchShadow = createContactShadow(ARENA_RADIUS + 3.5, 0.7);
    benchShadow.position.y = -0.04;
    this.scene.add(benchShadow);

    // 3D Glass Petri Dish + Agar Shader Floor
    this.agarMat = createAgarDishMaterial();
    const dishFloor = new THREE.Mesh(new THREE.CircleGeometry(ARENA_RADIUS, 96), this.agarMat);
    dishFloor.rotation.x = -Math.PI / 2;
    this.scene.add(dishFloor);
    const contactFloor = new THREE.Mesh(
      new THREE.CircleGeometry(ARENA_RADIUS - 0.04, 96),
      new THREE.ShadowMaterial({ color: "#020D10", opacity: 0.42, depthWrite: false })
    );
    contactFloor.rotation.x = -Math.PI / 2;
    contactFloor.position.y = 0.015;
    contactFloor.receiveShadow = true;
    this.scene.add(contactFloor);

    // Double-walled translucent laboratory glass rim
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: "#8BA9A5",
      transparent: true,
      opacity: 0.2,
      roughness: 0.06,
      metalness: 0.1,
      clearcoat: 1,
      side: THREE.DoubleSide,
    });
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(ARENA_RADIUS + 0.15, ARENA_RADIUS + 0.15, 2.2, 72, 1, true),
      glassMat
    );
    wall.position.y = 1.1;
    this.scene.add(wall);

    const rimRing = new THREE.Mesh(
      new THREE.TorusGeometry(ARENA_RADIUS + 0.15, 0.14, 10, 72),
      toon("#E8AE48")
    );
    rimRing.rotation.x = Math.PI / 2;
    rimRing.position.y = 2.2;
    addInk(rimRing);
    this.scene.add(rimRing);
    // a thin bright meniscus where agar meets glass
    const meniscus = new THREE.Mesh(
      new THREE.TorusGeometry(ARENA_RADIUS + 0.05, 0.05, 6, 120),
      new THREE.MeshBasicMaterial({ color: new THREE.Color("#BFE9E3").multiplyScalar(1.4) })
    );
    meniscus.rotation.x = Math.PI / 2;
    meniscus.position.y = 0.04;
    this.scene.add(meniscus);

    // player ground marker: an amber ring + soft shadow that always says "you are here"
    const markerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.78, 0.88, 48),
      new THREE.MeshBasicMaterial({ color: new THREE.Color("#F2B64B").multiplyScalar(1.6), transparent: true, opacity: 0.85, depthWrite: false })
    );
    markerRing.rotation.x = -Math.PI / 2;
    const markerArrow = new THREE.Mesh(
      new THREE.CircleGeometry(0.16, 3),
      new THREE.MeshBasicMaterial({ color: new THREE.Color("#F2B64B").multiplyScalar(1.6), transparent: true, opacity: 0.9, depthWrite: false })
    );
    markerArrow.rotation.x = -Math.PI / 2;
    markerArrow.position.x = 1.08;
    markerArrow.name = "arrow";
    this.playerMarker.add(createContactShadow(0.85, 0.55), markerRing, markerArrow);
    markerRing.position.y = 0.045;
    markerArrow.position.y = 0.045;
    markerRing.renderOrder = 2;
    markerArrow.renderOrder = 2;
    this.scene.add(this.playerMarker);

    // Player Mechanical Fruit Fly
    void this.assets.preloadAll();
    this.flyRig = createMechanicalFlyRig(this.assets);
    this.scene.add(this.flyRig.root);
    this.scene.add(this.arcLinesGroup);

    // InstancedMesh pools for zero-GC 60fps rendering
    const projGeo = new THREE.CapsuleGeometry(0.22, 0.8, 3, 8);
    projGeo.rotateZ(-Math.PI / 2);
    const projMat = new THREE.MeshBasicMaterial({ color: "#FFFFFF" });
    this.projInstanced = new THREE.InstancedMesh(projGeo, projMat, MAX_PROJECTILES);
    const glowGeo = new THREE.SphereGeometry(0.5, 12, 8);
    glowGeo.scale(2.4, 1, 1);
    this.projGlowInstanced = new THREE.InstancedMesh(
      glowGeo,
      new THREE.MeshBasicMaterial({ color: "#FFFFFF", transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }),
      MAX_PROJECTILES
    );
    this.projGlowInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.projGlowInstanced.setColorAt(0, new THREE.Color("#E8F0EB"));
    this.projGlowInstanced.count = 0;
    this.projGlowInstanced.frustumCulled = false;
    this.scene.add(this.projGlowInstanced);
    this.projInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.projInstanced.setColorAt(0, new THREE.Color("#E8F0EB"));
    this.projInstanced.count = 0;
    this.projInstanced.frustumCulled = false;
    this.scene.add(this.projInstanced);

    const sugarGeo = new THREE.OctahedronGeometry(0.3, 0);
    sugarGeo.scale(1, 1.4, 1);
    const sugarMat = toon("#D2F7A4", "#A3E36A", 0.9);
    this.sugarInstanced = new THREE.InstancedMesh(sugarGeo, sugarMat, MAX_SUGARS);
    this.sugarInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sugarInstanced.count = 0;
    this.sugarInstanced.frustumCulled = false;
    this.scene.add(this.sugarInstanced);

    const sparkGeo = new THREE.BoxGeometry(0.1, 0.1, 0.5);
    const sparkMat = new THREE.MeshBasicMaterial({ color: "#FFFFFF" });
    this.sparkInstanced = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARKS);
    this.sparkInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkInstanced.setColorAt(0, new THREE.Color("#F2B64B"));
    this.sparkInstanced.count = 0;
    this.sparkInstanced.frustumCulled = false;
    this.scene.add(this.sparkInstanced);

    this.fx = new BattleFX(this.scene);

    const dotGeo = new THREE.RingGeometry(0.16, 0.3, 20);
    dotGeo.rotateX(-Math.PI / 2);
    this.dangerDots = new THREE.InstancedMesh(
      dotGeo,
      new THREE.MeshBasicMaterial({ color: "#FF2D45", transparent: true, opacity: 0.55, depthWrite: false }),
      MAX_PROJECTILES
    );
    this.dangerDots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dangerDots.count = 0;
    this.dangerDots.frustumCulled = false;
    this.dangerDots.renderOrder = 2;
    this.scene.add(this.dangerDots);
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.lowQuality ? 1 : Math.min(2, window.devicePixelRatio || 1));
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
  }

  screenToWorldAim(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.aimPlane, hit)) {
      return { x: hit.x, z: hit.z };
    }
    return null;
  }

  /** The aiming reticle drawn on the agar where the cursor points. */
  private buildReticle() {
    const mat = new THREE.MeshBasicMaterial({ color: "#F2B64B", transparent: true, opacity: 0.85, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.46, 28), mat);
    ring.rotation.x = -Math.PI / 2;
    this.reticle.add(ring);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.09, 12), mat);
    dot.rotation.x = -Math.PI / 2;
    this.reticle.add(dot);
    const tickMat = new THREE.MeshBasicMaterial({ color: "#E8F0EB", transparent: true, opacity: 0.5, depthWrite: false });
    for (let i = 0; i < 4; i++) {
      const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.26), tickMat);
      tick.rotation.x = -Math.PI / 2;
      tick.rotation.z = (i * Math.PI) / 2;
      tick.position.set(Math.cos((i * Math.PI) / 2) * 0.72, 0, -Math.sin((i * Math.PI) / 2) * 0.72);
      this.reticle.add(tick);
    }
    this.reticle.renderOrder = 3;
    this.scene.add(this.reticle);
  }

  /** A pooled floating damage number. */
  private spawnDmgPop(x: number, z: number, amount: number, crit: boolean) {
    if (!this.showDamageNumbers || !Number.isFinite(amount) || amount <= 0) return;
    let sprite = this.dmgPool.pop();
    if (!sprite) {
      const canvas = document.createElement("canvas");
      canvas.width = 128;
      canvas.height = 64;
      const tex = new THREE.CanvasTexture(canvas);
      tex.minFilter = THREE.LinearFilter;
      sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
      sprite.scale.set(1.7, 0.85, 1);
      sprite.renderOrder = 5;
      this.scene.add(sprite);
      (sprite as unknown as { canvas: HTMLCanvasElement }).canvas = canvas;
    }
    const canvas = (sprite as unknown as { canvas: HTMLCanvasElement }).canvas;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, 128, 64);
    ctx.font = crit ? "900 46px system-ui, sans-serif" : "800 36px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = crit ? 10 : 8;
    ctx.strokeStyle = "#0B1C20";
    const label = crit ? `${amount}!` : String(amount);
    ctx.strokeText(label, 64, 34);
    ctx.fillStyle = crit ? "#FFD15A" : "#FFFFFF";
    ctx.fillText(label, 64, 34);
    (sprite.material as THREE.SpriteMaterial).map!.needsUpdate = true;
    sprite.position.set(x + (Math.random() - 0.5) * 0.4, 1.7, z);
    sprite.visible = true;
    (sprite.material as THREE.SpriteMaterial).opacity = 1;
    this.dmgPops.push({ sprite, life: 0, maxLife: crit ? 0.95 : 0.7, base: crit ? 2.3 : 1.7, vx: (Math.random() - 0.5) * 1.6 });
  }

  private updateDmgPops(dt: number) {
    for (let i = this.dmgPops.length - 1; i >= 0; i--) {
      const pop = this.dmgPops[i];
      pop.life += dt;
      // pop in big, settle, then float up and fade in the last 40%
      const t = pop.life;
      const punch = t < 0.07 ? 0.5 + (t / 0.07) * 0.85 : 1 + Math.max(0, 0.35 - (t - 0.07) * 3);
      pop.sprite.scale.set(pop.base * punch, pop.base * 0.5 * punch, 1);
      pop.sprite.position.y += dt * (t < 0.15 ? 4.5 : 1.6);
      pop.sprite.position.x += pop.vx * dt;
      const mat = pop.sprite.material as THREE.SpriteMaterial;
      const k = pop.life / pop.maxLife;
      mat.opacity = k < 0.6 ? 1 : Math.max(0, 1 - (k - 0.6) / 0.4);
      if (pop.life >= pop.maxLife) {
        pop.sprite.visible = false;
        this.dmgPops.splice(i, 1);
        this.dmgPool.push(pop.sprite);
      }
    }
  }

  private spawnBurst(x: number, z: number, colorHex: string, count: number, speed = 8) {
    const col = new THREE.Color(colorHex);
    for (let i = 0; i < count; i++) {
      if (this.sparks.length >= MAX_SPARKS) this.sparks.shift();
      const a = Math.random() * Math.PI * 2;
      const spd = (0.4 + Math.random() * 0.9) * speed;
      this.sparks.push({
        x,
        y: 1.0,
        z,
        vx: Math.cos(a) * spd,
        vy: 2.0 + Math.random() * 4.5,
        vz: Math.sin(a) * spd,
        life: 0.25 + Math.random() * 0.25,
        maxLife: 0.5,
        color: col,
        scale: 0.7 + Math.random() * 0.7,
      });
    }
  }

  render(state: ExpeditionState, dt: number, aimX: number, aimZ: number) {
    this.agarMat.uniforms.uTime.value = state.timeSec;
    this.agarMat.uniforms.uHitPulse.value = state.player.hitFlash * 4.0;

    // aim reticle: only meaningful in live combat
    if (this.reticle.children.length === 0) this.buildReticle();
    this.reticle.visible = state.phase === "COMBAT";
    this.reticle.position.set(aimX, 0.06, aimZ);

    // Build cover pillars once
    if (this.pillarMeshes.length === 0 && state.pillars.length > 0) {
      // specimen columns: frosted glass with brass collars and a lit cap
      const pilMat = toon("#5FA7AE");
      const capMat = toon("#E8AE48");
      const lampMat = toon("#EAFBF8", "#BFE9E3", 1.2);
      for (const pil of state.pillars) {
        const mesh = new THREE.Mesh(
          new THREE.CylinderGeometry(pil.radius * 0.94, pil.radius, pil.height, 20),
          pilMat
        );
        mesh.position.set(pil.x, pil.height * 0.5, pil.z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(pil.radius * 0.96, 0.07, 8, 24), capMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = pil.height * 0.5;
        mesh.add(ring);
        const foot = new THREE.Mesh(new THREE.TorusGeometry(pil.radius * 1.0, 0.1, 8, 28), capMat);
        foot.rotation.x = Math.PI / 2;
        foot.position.y = -pil.height * 0.5 + 0.08;
        foot.castShadow = true;
        mesh.add(foot);
        const lamp = new THREE.Mesh(new THREE.CircleGeometry(pil.radius * 0.78, 28), lampMat);
        lamp.rotation.x = -Math.PI / 2;
        lamp.position.y = pil.height * 0.5 + 0.01;
        mesh.add(noInk(lamp));
        addInk(mesh);
        this.scene.add(mesh);
        this.pillarMeshes.push(mesh);
      }
    }

    // Spawn sparks + comic flashes / shockwaves from combat events
    this.killSpots.length = 0;
    for (const ev of state.events) {
      switch (ev.type) {
        case "HIT": this.fx.flash(ev.x, 1.0, ev.z, "#FFFFFF", 1.0, 0.07); break;
        case "CRIT": this.fx.flash(ev.x, 1.0, ev.z, "#FFD15A", 2.0, 0.12); this.fx.shockwave(ev.x, ev.z, "#FFD15A", 1.6, 0.25); break;
        case "KILL": {
          const r = ev.intensity ?? 1;
          this.fx.flash(ev.x, 1.0, ev.z, "#FFF4D6", 2.2 + r, 0.16);
          this.fx.shockwave(ev.x, ev.z, "#FFE6A8", 1.8 + r * 1.4, 0.4);
          this.fx.smoke(ev.x, ev.z, 5 + Math.round(r * 3), 0.35 + r * 0.15);
          this.killSpots.push({ x: ev.x, z: ev.z });
          break;
        }
        case "SHIELD_BLOCK": this.fx.flash(ev.x, 1.1, ev.z, "#9CC0F2", 1.6, 0.1); break;
        case "PLAYER_HIT": this.fx.flash(ev.x, 1.1, ev.z, "#FF4D5C", 2.6, 0.14); this.fx.shockwave(ev.x, ev.z, "#FF4D5C", 2.6, 0.35); break;
        case "DASH": this.fx.shockwave(ev.x, ev.z, "#F2B64B", 1.8, 0.3); this.fx.smoke(ev.x, ev.z, 3, 0.3); break;
        case "GRAZE": this.fx.flash(ev.x, 1.1, ev.z, "#A3E36A", 1.3, 0.1); break;
        case "OVERCLOCK": this.fx.flash(ev.x, 1.2, ev.z, "#F2B64B", 4, 0.22); this.fx.shockwave(ev.x, ev.z, "#F2B64B", 6, 0.55); break;
        case "PILLAR_SLAM": this.fx.shockwave(ev.x, ev.z, "#FF4D5C", 3.2, 0.4); this.fx.smoke(ev.x, ev.z, 6, 0.5); break;
        case "CHIP_FIRE": {
          // the brain fired: traces flash, the core flares, a hologram names the chip
          this.flyRig.brainPulse = 1;
          this.fx.shockwave(state.player.x, state.player.z, "#F2B64B", 2.4, 0.35);
          const rt = ev.slotIndex !== undefined ? state.chips[ev.slotIndex] : undefined;
          const def = rt ? CHIP_CATALOG[rt.chipId] : undefined;
          if (def) this.spawnHolo(this.lang === "zh" ? def.nameZh : def.nameEn, `NAND x${def.gates}`);
          break;
        }
        case "BOSS_PHASE": this.fx.shockwave(ev.x, ev.z, "#FF4D5C", 9, 0.8); this.fx.flash(ev.x, 2, ev.z, "#FF4D5C", 6, 0.3); break;
        default: break;
      }
    }
    for (const ev of state.events) {
      if (ev.type === "HIT") { this.spawnBurst(ev.x, ev.z, "#E8F0EB", 5, 6); this.spawnDmgPop(ev.x, ev.z, Math.round(ev.intensity ?? 0), false); }
      else if (ev.type === "CRIT") { this.spawnBurst(ev.x, ev.z, "#F2B64B", 12, 11); this.spawnDmgPop(ev.x, ev.z, Math.round(ev.intensity ?? 0), true); }
      else if (ev.type === "SHIELD_BLOCK") this.spawnBurst(ev.x, ev.z, "#86A7D6", 9, 9);
      else if (ev.type === "KILL") this.spawnBurst(ev.x, ev.z, "#A3E36A", 16, 12);
      else if (ev.type === "DASH") this.spawnBurst(ev.x, ev.z, "#F2B64B", 10, 7);
      else if (ev.type === "GRAZE") this.spawnBurst(ev.x, ev.z, "#A3E36A", 12, 9);
      else if (ev.type === "PILLAR_SLAM") this.spawnBurst(ev.x, ev.z, "#F0454F", 18, 13);
      else if (ev.type === "PLAYER_HIT") this.spawnBurst(ev.x, ev.z, "#F0454F", 15, 11);
    }

    // Update Mechanical Fly
    const p = state.player;
    syncFlyChassisMeshes(this.flyRig, state.chassis);
    this.flyRig.root.position.set(p.x, 0.85 + Math.sin(state.timeSec * 6.5) * 0.06, p.z);
    this.flyRig.bodyGroup.rotation.y = -p.aimAngle;
    // Dynamic banking tilt during movement / dash
    const speedNorm = Math.hypot(p.vx, p.vz) / 14;
    const forwardSpeed = p.vx * Math.cos(p.aimAngle) + p.vz * Math.sin(p.aimAngle);
    const sideSpeed = -p.vx * Math.sin(p.aimAngle) + p.vz * Math.cos(p.aimAngle);
    this.flyRig.bodyGroup.rotation.z = THREE.MathUtils.clamp(-forwardSpeed * 0.018, -0.24, 0.16);
    this.flyRig.bodyGroup.rotation.x = THREE.MathUtils.clamp(sideSpeed * 0.016, -0.18, 0.18);
    // dash stretches the fly along its heading; getting hit squashes it
    const dashK = p.dashTimer > 0 ? 1 : 0;
    const hurtK = Math.min(1, Math.max(0, p.hitFlash) * 6);
    const F = FLY_SCALE;
    this.flyRig.bodyGroup.scale.set(F * (1 + dashK * 0.3 - hurtK * 0.1), F * (1 - dashK * 0.12 + hurtK * 0.12), F * (1 - dashK * 0.12 - hurtK * 0.08));
    this.flyRig.abdomen.rotation.z = THREE.MathUtils.clamp(forwardSpeed * 0.012, -0.12, 0.12) + Math.sin(state.timeSec * 6.5) * 0.035;
    // dangling legs paddle lazily, harder when moving
    animateLegs(this.flyRig.legs, state.timeSec * 7, 0.25 + Math.min(1, speedNorm) * 0.6);
    // ground marker follows the fly and points where it aims
    this.playerMarker.position.set(p.x, 0, p.z);
    this.playerMarker.rotation.y = -p.aimAngle;
    this.playerMarker.visible = state.phase === "COMBAT";

    // new shots -> muzzle flash + recoil (enemy shots flash red at their muzzle)
    this.nextSeen.clear();
    for (const b of state.projectiles) {
      this.nextSeen.add(b.id);
      if (this.seenShots.has(b.id)) continue;
      if (b.fromPlayer) {
        const col = b.kind === "acid_lob" ? "#A3E36A" : b.kind === "arc_bolt" ? "#9CC0F2" : b.crit ? "#FFD15A" : "#FFF4D6";
        this.fx.flash(b.x, b.y, b.z, col, 0.9, 0.06);
        this.flyRig.recoil = 1;
        if (this.shakeEnabled) {
          const sp = Math.hypot(b.vx, b.vz) || 1;
          this.camKick.x -= (b.vx / sp) * 0.09;
          this.camKick.z -= (b.vz / sp) * 0.09;
        }
      } else {
        this.fx.flash(b.x, b.y, b.z, "#FF4D5C", 1.0, 0.08);
      }
    }
    const swap = this.seenShots;
    this.seenShots = this.nextSeen;
    this.nextSeen = swap;

    animateFlyParts(this.flyRig, {
      t: state.timeSec,
      dt,
      speed: Math.min(1, speedNorm),
      dashing: p.dashTimer > 0,
      charge: p.overclockCharge,
      overclock: p.overclockTimer > 0,
    });
    this.updateGhosts(dt, p.dashTimer > 0);
    this.flyRig.wingL.rotation.x = Math.sin(p.wingPhase) * 0.65;
    this.flyRig.wingR.rotation.x = -Math.sin(p.wingPhase) * 0.65;
    this.flyRig.sawsGroup.rotation.y = -p.sawAngle;

    this.flyRig.shieldMesh.visible = p.shield > 0;
    if (this.flyRig.shieldMesh.visible) {
      (this.flyRig.shieldMesh.material as THREE.ShaderMaterial).uniforms.uTime.value = state.timeSec;
    }

    const coreMat = this.flyRig.coreMesh.material as THREE.MeshToonMaterial;
    coreMat.emissiveIntensity = (p.overclockTimer > 0 ? 2.2 : p.hitFlash > 0 ? 2.4 : 1.15) + this.flyRig.brainPulse * 2.5;
    coreMat.emissive.set(p.hitFlash > 0 ? "#F0454F" : "#F2B64B");

    // Sync Enemies
    const activeIds = new Set<number>();
    for (const e of state.enemies) {
      activeIds.add(e.id);
      let rig = this.enemyRigs.get(e.id);
      if (!rig) {
        rig = createEnemyRig(e.kind, this.assets);
        if (e.elite) this.makeElite(rig);
        if (this.colorblind) this.recolorRig(rig, true);
        this.scene.add(rig.root);
        this.enemyRigs.set(e.id, rig);
      }
      rig.root.position.set(e.x, 0, e.z);
      rig.root.rotation.y = -e.angle;
      // spawn: pop up out of the agar with a little overshoot
      const age = (this.rigAge.get(e.id) ?? 0) + dt;
      this.rigAge.set(e.id, age);
      rig.root.scale.setScalar(easeOutBack(Math.min(1, age / 0.32)));

      const bodyMat = rig.bodyMesh.material as THREE.MeshToonMaterial;
      if (e.hitFlash > 0) {
        bodyMat.emissive.set("#E8F0EB");
        bodyMat.emissiveIntensity = 1.4;
      } else if (e.aiState === "STUNNED") {
        bodyMat.emissive.set("#F2B64B");
        bodyMat.emissiveIntensity = 0.8 + Math.sin(state.timeSec * 25) * 0.4;
      } else {
        bodyMat.emissive.set("#000000");
        bodyMat.emissiveIntensity = 0;
      }

      if (rig.shieldMesh) {
        rig.shieldMesh.visible = e.aiState !== "STUNNED";
        (rig.shieldMesh.material as THREE.ShaderMaterial).uniforms.uTime.value = state.timeSec;
      }

      if (rig.telegraphMesh) {
        const nextAttack = (e.attackIndex + 1) % 3;
        rig.telegraphMesh.visible = e.aiState === "TELEGRAPH" && (e.kind !== "matriarch" || nextAttack === 0);
        if (e.kind === "matriarch") {
          rig.telegraphMesh.rotation.y = e.angle - e.telegraphAngle;
        }
      }
      if (rig.radialTelegraph) {
        rig.radialTelegraph.visible = e.aiState === "TELEGRAPH" && (e.attackIndex + 1) % 3 === 1;
        rig.radialTelegraph.scale.setScalar(1 + (0.85 - Math.max(0, e.stateTimer)) * 0.35);
      }
      if (rig.acidTelegraph) {
        rig.acidTelegraph.visible = e.aiState === "TELEGRAPH" && (e.attackIndex + 1) % 3 === 2;
        rig.acidTelegraph.position.set((e.telegraphTargetX ?? p.x) - e.x, 0.12, (e.telegraphTargetZ ?? p.z) - e.z);
        rig.acidTelegraph.rotation.z = e.angle;
      }

      if (rig.beamGroup) {
        rig.beamGroup.visible = e.kind === "matriarch" && e.aiState === "STRIKE" && e.attackIndex === 0;
      }

      if (rig.ventMesh) {
        const ventMat = rig.ventMesh.material as THREE.MeshToonMaterial;
        const overheating = e.aiState === "OVERHEAT";
        ventMat.emissiveIntensity = overheating ? 2.6 + Math.sin(state.timeSec * 18) * 0.8 : 0.25;
        ventMat.color.set(overheating ? "#F2B64B" : "#442228");
        if (rig.ventLight) rig.ventLight.intensity = overheating ? 14 : 0;
        rig.ventMesh.scale.setScalar(overheating ? 1 + Math.sin(state.timeSec * 9) * 0.05 : 1);
      }

      {
        const moveSpd = Math.hypot(e.vx, e.vz);
        const isBoss = e.kind === "matriarch";
        const overheating = e.aiState === "OVERHEAT";
        const stunned = e.aiState === "STUNNED";
        rig.bodyGroup.position.y = rig.baseY * rig.scale + Math.sin(state.timeSec * (isBoss ? 3 : 7) + e.id) * (isBoss ? 0.05 : 0.025);
        // chargers rear back on the wind-up and dip into the charge
        rig.bodyGroup.rotation.z = e.aiState === "TELEGRAPH" && e.kind === "charger" ? 0.14 : e.aiState === "STRIKE" && e.kind === "charger" ? -0.1 : 0;
        // stunned units sag
        if (stunned) rig.bodyGroup.position.y -= 0.09;
        const gaitRate = isBoss ? 3.2 + moveSpd * 0.9 : 6 + moveSpd * 2.2;
        const amp = overheating || stunned ? 0.1 : Math.min(1, 0.2 + moveSpd / (isBoss ? 2.5 : 3.5));
        animateLegs(rig.legs, state.timeSec * gaitRate + e.id * 0.7, amp);
        // squash on hit, a cartoon "thwack"
        const hit = Math.min(1, Math.max(0, e.hitFlash) * 8);
        rig.bodyGroup.scale.set(rig.scale * (1 + hit * 0.18), rig.scale * (1 - hit * 0.2), rig.scale * (1 + hit * 0.18));
        // rock back on impact (nose up), selling the sim's knockback
        if (!isBoss) rig.bodyGroup.rotation.z += hit * 0.32;
        const eliteRing = rig.root.getObjectByName("eliteRing");
        if (eliteRing) {
          eliteRing.rotation.z = state.timeSec * 1.5;
          eliteRing.scale.setScalar(1 + Math.sin(state.timeSec * 5 + e.id) * 0.06);
        }
      }

      // attack wind-up: eyes / horn / muzzle flare so the player reads the threat
      const winding = e.aiState === "TELEGRAPH" || e.aiState === "STRIKE";
      for (const gm of rig.glowMats) {
        if (gm.userData.baseIntensity === undefined) gm.userData.baseIntensity = gm.emissiveIntensity;
        const base = gm.userData.baseIntensity as number;
        gm.emissiveIntensity = winding ? base * (1.8 + Math.sin(state.timeSec * 30) * 0.5) : base;
      }

      // floating health bar once the unit has taken damage
      this.syncHpBar(e.id, rig, e.hp, e.maxHp, e.kind === "matriarch", !!e.elite);

      if (rig.abdomen) {
        if (rig.abdomen.userData.baseTilt === undefined) rig.abdomen.userData.baseTilt = rig.abdomen.rotation.z;
        // the acid sac pulses and swells while the spitter winds up
        rig.abdomen.rotation.z = (rig.abdomen.userData.baseTilt as number) + Math.sin(state.timeSec * 5 + e.id) * 0.06;
        rig.abdomen.scale.setScalar(e.aiState === "TELEGRAPH" ? 1 + Math.sin(state.timeSec * 22) * 0.06 + 0.05 : 1);
      }
      if (rig.weapon) rig.weapon.position.x = 0.38 - Math.max(0, 0.22 - e.stateTimer) * 0.9;
    }

    for (const [id, rig] of this.enemyRigs.entries()) {
      if (!activeIds.has(id)) {
        // keep it around briefly to shrink out; it is removed in updateDying()
        this.dyingRigs.push({ rig, t: 0 });
        const rx = rig.root.position.x;
        const rz = rig.root.position.z;
        if (this.killSpots.some((k) => Math.hypot(k.x - rx, k.z - rz) < 3.5)) {
          const big = rig.barWidth > 3;
          this.fx.debris(rx, rz, rig.paint, big ? 50 : 12, big ? 0.22 : 0.11, rig.baseY * rig.scale + 0.25);
        }
        this.enemyRigs.delete(id);
        this.rigAge.delete(id);
        const bar = this.hpBars.get(id);
        if (bar) {
          this.scene.remove(bar.group);
          bar.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) ((o as THREE.Mesh).material as THREE.Material).dispose(); });
          this.hpBars.delete(id);
        }
      }
    }

    this.updateDying(dt);

    // Sync Acid Pools
    const activePools = new Set<number>();
    for (const pool of state.acidPools) {
      activePools.add(pool.id);
      let mesh = this.poolMeshes.get(pool.id);
      if (!mesh) {
        mesh = new THREE.Mesh(
          new THREE.CircleGeometry(pool.radius, 24),
          new THREE.MeshBasicMaterial({
            color: this.cb(pool.fromPlayer ? "#A3E36A" : "#F0454F"),
            transparent: true,
            opacity: 0.34,
            depthWrite: false,
          })
        );
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(pool.x, 0.06, pool.z);
        this.scene.add(mesh);
        this.poolMeshes.set(pool.id, mesh);
      }
      (mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(0.4, (pool.life / pool.maxLife) * 0.45);
    }
    for (const [id, mesh] of this.poolMeshes.entries()) {
      if (!activePools.has(id)) {
        this.scene.remove(mesh);
        this.poolMeshes.delete(id);
      }
    }

    // Sync Lightning Arcs (dispose previous frame buffers to prevent WebGL leaks)
    for (const child of this.arcLinesGroup.children) {
      const line = child as THREE.Line;
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    }
    this.arcLinesGroup.clear();
    for (const arc of state.arcs) {
      const pts: THREE.Vector3[] = [];
      const steps = 6;
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        const jx = i === 0 || i === steps ? 0 : (Math.random() - 0.5) * 0.7;
        const jz = i === 0 || i === steps ? 0 : (Math.random() - 0.5) * 0.7;
        pts.push(new THREE.Vector3(arc.x1 + (arc.x2 - arc.x1) * f + jx, 1.1, arc.z1 + (arc.z2 - arc.z1) * f + jz));
      }
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: arc.color })
      );
      this.arcLinesGroup.add(line);
    }

    // Instanced Projectiles
    const pCount = Math.min(MAX_PROJECTILES, state.projectiles.length);
    this.projInstanced.count = pCount;
    this.projGlowInstanced.count = pCount;
    for (let i = 0; i < pCount; i++) {
      const b = state.projectiles[i];
      this.dummy.position.set(b.x, b.y, b.z);
      const s = b.radius * 2.3;
      this.dummy.scale.set(s, s, s);
      this.dummy.rotation.set(0, -Math.atan2(b.vz, b.vx), 0);
      this.dummy.updateMatrix();
      this.projInstanced.setMatrixAt(i, this.dummy.matrix);
      this.tmpColor.set(
        !b.fromPlayer ? this.cb("#FF4D58") : b.crit ? "#F2B64B" : b.kind === "acid_lob" ? "#A3E36A" : b.kind === "arc_bolt" ? "#86A7D6" : "#E8F0EB"
      );
      // the glow halo: larger, additive, tinted
      this.projGlowInstanced.setColorAt(i, this.tmpColor);
      const g = s * (b.fromPlayer ? 1.25 : 2.1);
      // stretch the halo into a streak along the flight direction
      const streak = 1 + Math.min(1.6, Math.hypot(b.vx, b.vz) * 0.035);
      this.dummy.scale.set(g * streak, g, g);
      this.dummy.updateMatrix();
      this.projGlowInstanced.setMatrixAt(i, this.dummy.matrix);
      // the core is pushed above 1.0 so bloom picks it up; enemy shots are white-hot
      // pink so they never blend with red enemies or the red telegraphs
      if (b.fromPlayer) this.tmpColor.multiplyScalar(2.2);
      else this.tmpColor.set(this.colorblind ? "#FFF0C8" : "#FFD6DC").multiplyScalar(2.6);
      this.projInstanced.setColorAt(i, this.tmpColor);
    }
    this.projInstanced.instanceMatrix.needsUpdate = true;
    if (this.projInstanced.instanceColor) this.projInstanced.instanceColor.needsUpdate = true;
    this.projGlowInstanced.instanceMatrix.needsUpdate = true;
    if (this.projGlowInstanced.instanceColor) this.projGlowInstanced.instanceColor.needsUpdate = true;

    let dots = 0;
    for (let i = 0; i < pCount; i++) {
      const b = state.projectiles[i];
      if (b.fromPlayer) continue;
      this.dummy.position.set(b.x, 0.05, b.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(1 + b.radius * 1.5);
      this.dummy.updateMatrix();
      this.dangerDots.setMatrixAt(dots++, this.dummy.matrix);
    }
    this.dangerDots.count = dots;
    this.dangerDots.instanceMatrix.needsUpdate = true;

    // Instanced Emerald Sugar Drops
    const sCount = Math.min(MAX_SUGARS, state.sugars.length);
    this.sugarInstanced.count = sCount;
    for (let i = 0; i < sCount; i++) {
      const s = state.sugars[i];
      this.dummy.position.set(s.x, 0.55 + Math.sin(state.timeSec * 5 + i) * 0.14, s.z);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.rotation.set(0, state.timeSec * 3 + i, Math.PI * 0.25);
      this.dummy.updateMatrix();
      this.sugarInstanced.setMatrixAt(i, this.dummy.matrix);
    }
    this.sugarInstanced.instanceMatrix.needsUpdate = true;

    // Instanced Sparks
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.life -= dt;
      if (sp.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      sp.x += sp.vx * dt;
      sp.y = Math.max(0.1, sp.y + sp.vy * dt);
      sp.z += sp.vz * dt;
      sp.vy -= 14 * dt;
    }
    this.sparkInstanced.count = this.sparks.length;
    for (let i = 0; i < this.sparks.length; i++) {
      const sp = this.sparks[i];
      const f = sp.life / sp.maxLife;
      this.dummy.position.set(sp.x, sp.y, sp.z);
      this.dummy.scale.setScalar(sp.scale * f);
      // streaks point along their velocity
      this.dummy.lookAt(sp.x + sp.vx, sp.y + sp.vy, sp.z + sp.vz);
      this.dummy.updateMatrix();
      this.sparkInstanced.setMatrixAt(i, this.dummy.matrix);
      this.tmpColor.copy(sp.color).multiplyScalar(2.6);
      this.sparkInstanced.setColorAt(i, this.tmpColor);
    }
    this.sparkInstanced.instanceMatrix.needsUpdate = true;
    if (this.sparkInstanced.instanceColor) this.sparkInstanced.instanceColor.needsUpdate = true;

    // floating damage numbers rise and fade on their own
    this.updateDmgPops(dt);
    this.fx.update(dt);
    this.updateHolos(dt);

    // Camera Rig: Macro Combat Lead vs Smooth Workshop Inspection Orbit
    if (state.phase === "WORKSHOP" || state.phase === "VICTORY") {
      this.workshopOrbitAngle += dt * 0.45;
      const desiredPos = this.desiredCamPos.set(
        p.x + Math.cos(this.workshopOrbitAngle) * 5.2,
        4.2,
        p.z + Math.sin(this.workshopOrbitAngle) * 5.2
      );
      this.camPos.lerp(desiredPos, 1 - Math.exp(-4.5 * dt));
      this.camTarget.lerp(this.desiredCamTarget.set(p.x - 1.4, 1.1, p.z), 1 - Math.exp(-5 * dt));
    } else {
      // close, action-RPG framing that leans toward the cursor
      const leadLength = Math.hypot(aimX - p.x, aimZ - p.z) || 1;
      const leadScale = Math.min(3.4, leadLength * 0.3) / leadLength;
      const leadX = (aimX - p.x) * leadScale;
      const leadZ = (aimZ - p.z) * leadScale;
      const shake = this.shakeEnabled ? state.cameraTrauma * state.cameraTrauma * 0.65 : 0;
      const sx = (Math.random() - 0.5) * shake;
      const sz = (Math.random() - 0.5) * shake;
      const boss = state.enemies.find((e) => e.kind === "matriarch");
      const focusX = boss ? p.x * 0.62 + boss.x * 0.38 : p.x * 0.94;
      const focusZ = boss ? p.z * 0.62 + boss.z * 0.38 : p.z * 0.94;
      const height = boss ? 20 : 16.5;
      const back = boss ? 14.5 : 12.2;
      const desiredPos = this.desiredCamPos.set(focusX + leadX + sx, height, focusZ + back + leadZ + sz);
      this.camPos.lerp(desiredPos, 1 - Math.exp(-6.5 * dt));
      this.camTarget.lerp(this.desiredCamTarget.set(focusX + leadX * 0.6, 0.6, focusZ + leadZ * 0.6), 1 - Math.exp(-8 * dt));
    }

    this.camKick.multiplyScalar(Math.exp(-18 * dt));
    if (this.camKick.lengthSq() > 0.09) this.camKick.setLength(0.3);
    this.camera.position.copy(this.camPos).add(this.camKick);
    this.camera.lookAt(this.camTarget);
    for (const bar of this.hpBars.values()) bar.group.quaternion.copy(this.camera.quaternion);

    // FOV punch while dashing: a short breath-in that snaps back
    const wantFov = this.BASE_FOV + (p.dashTimer > 0 ? 5.5 : 0) + (p.overclockTimer > 0 ? 3 : 0);
    if (Math.abs(this.camera.fov - wantFov) > 0.01) {
      this.camera.fov += (wantFov - this.camera.fov) * Math.min(1, 12 * dt);
      this.camera.updateProjectionMatrix();
    }

    this.applyWaveMood(state, dt);

    // Optics shader feedback
    this.opticsPass.uniforms.uTrauma.value = this.shakeEnabled ? state.cameraTrauma : 0;
    this.opticsPass.uniforms.uOverclock.value = p.overclockTimer > 0 ? 1.0 : 0.0;
    this.opticsPass.uniforms.uLowHp.value = p.hp < p.maxHp * 0.35 ? 1.0 : 0.0;

    this.composer.render();
  }

  /**
   * Each wave gets its own lighting mood so the run has a visual arc:
   * morning lab -> cool night shift -> green culture bloom -> amber alarm -> crimson boss.
   */
  private applyWaveMood(state: ExpeditionState, dt: number) {
    const boss = state.enemies.some((e) => e.kind === "matriarch");
    const moods = [
      { sky: "#D8F0EA", ground: "#2A3A3C", key: "#FFF4E0", rim: "#9FE6EA", bg: "#06191E" },
      { sky: "#C8E0F4", ground: "#1E2A3C", key: "#E6EEFF", rim: "#8FB8FF", bg: "#061420" },
      { sky: "#D6F2C8", ground: "#24362A", key: "#F4FFE6", rim: "#B8F27A", bg: "#071A14" },
      { sky: "#F4E0C8", ground: "#3A2A24", key: "#FFE2B8", rim: "#FFB060", bg: "#1A120C" },
      { sky: "#F0C8D8", ground: "#3A1E2A", key: "#FFD6DC", rim: "#FF4D5C", bg: "#1A0A12" },
    ];
    const m = boss ? moods[4] : moods[Math.min(moods.length - 2, Math.max(0, state.wave - 1) % (moods.length - 1))];
    const k = 1 - Math.exp(-1.5 * dt);
    this.hemi.color.lerp(this.tmpColor.set(m.sky), k);
    this.hemi.groundColor.lerp(this.tmpColor.set(m.ground), k);
    this.key.color.lerp(this.tmpColor.set(m.key), k);
    this.rim.color.lerp(this.tmpColor.set(m.rim), k);
    const bg = this.scene.background as THREE.Color;
    bg.lerp(this.tmpColor.set(m.bg), k);
    (this.scene.fog as THREE.FogExp2).color.copy(bg);
  }

  /** Map a danger/acid colour onto the colour-blind palette when that mode is on. */
  private cb(hex: string): string {
    if (!this.colorblind) return hex;
    const h = hex.toUpperCase();
    if (h === "#F0454F" || h === "#FF4D58" || h === "#FF4D5C" || h === "#FF2D45") return "#FF8A00";
    if (h === "#A3E36A") return "#22C8FF";
    return hex;
  }

  /** Swap telegraph colours on a rig (originals kept in userData). */
  private recolorRig(rig: EnemyRig, on: boolean) {
    for (const m of [rig.telegraphMesh, rig.radialTelegraph, rig.acidTelegraph]) {
      if (!m) continue;
      const mat = m.material as THREE.MeshBasicMaterial;
      if (mat.userData.orig === undefined) mat.userData.orig = "#" + mat.color.getHexString();
      const orig = mat.userData.orig as string;
      const prev = this.colorblind;
      this.colorblind = on;
      mat.color.set(this.cb(orig));
      this.colorblind = prev;
    }
  }

  setColorblind(on: boolean) {
    this.colorblind = on;
    for (const rig of this.enemyRigs.values()) this.recolorRig(rig, on);
    (this.dangerDots.material as THREE.MeshBasicMaterial).color.set(on ? "#FF8A00" : "#FF2D45");
  }

  /** "low" trades bloom, shadows and retina resolution for frame rate on weak GPUs. */
  setQuality(q: "high" | "low") {
    this.lowQuality = q === "low";
    this.bloomPass.enabled = !this.lowQuality;
    this.key.castShadow = !this.lowQuality;
    this.resize();
  }

  /** A floating amber chip label above the fly: "the brain just did this". */
  private spawnHolo(title: string, sub: string) {
    let sprite = this.holoPool.pop();
    if (!sprite) {
      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 128;
      const tex = new THREE.CanvasTexture(canvas);
      tex.minFilter = THREE.LinearFilter;
      sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
      sprite.renderOrder = 9;
      (sprite as unknown as { canvas: HTMLCanvasElement }).canvas = canvas;
      this.scene.add(sprite);
    }
    const canvas = (sprite as unknown as { canvas: HTMLCanvasElement }).canvas;
    const g = canvas.getContext("2d")!;
    g.clearRect(0, 0, 512, 128);
    g.font = "800 40px system-ui, sans-serif";
    const tw = Math.min(480, g.measureText(title).width + 150);
    const x0 = 256 - tw / 2;
    g.fillStyle = "rgba(11,28,32,0.88)";
    g.strokeStyle = "#F2B64B";
    g.lineWidth = 5;
    g.beginPath();
    g.roundRect(x0, 18, tw, 88, 16);
    g.fill();
    g.stroke();
    // a little NAND glyph on the left of the label
    g.fillStyle = "#F2B64B";
    g.beginPath();
    g.moveTo(x0 + 22, 40);
    g.lineTo(x0 + 44, 40);
    g.arc(x0 + 44, 62, 22, -Math.PI / 2, Math.PI / 2);
    g.lineTo(x0 + 22, 84);
    g.closePath();
    g.fill();
    g.beginPath();
    g.arc(x0 + 73, 62, 6, 0, Math.PI * 2);
    g.fill();
    g.textAlign = "left";
    g.textBaseline = "middle";
    g.fillStyle = "#FFE2A0";
    g.fillText(title, x0 + 92, 52, tw - 104);
    g.font = "700 24px ui-monospace, monospace";
    g.fillStyle = "#BFE9E3";
    g.fillText(sub, x0 + 92, 88);
    (sprite.material as THREE.SpriteMaterial).map!.needsUpdate = true;
    const fly = this.flyRig.root.position;
    sprite.position.set(fly.x, 2.6, fly.z);
    sprite.scale.set(4.4, 1.1, 1);
    sprite.visible = true;
    this.holos.push({ sprite, life: 0 });
    // keep at most two stacked
    while (this.holos.length > 2) {
      const old = this.holos.shift()!;
      old.sprite.visible = false;
      this.holoPool.push(old.sprite);
    }
  }

  private updateHolos(dt: number) {
    for (let i = this.holos.length - 1; i >= 0; i--) {
      const h = this.holos[i];
      h.life += dt;
      const fly = this.flyRig.root.position;
      h.sprite.position.x += (fly.x - h.sprite.position.x) * Math.min(1, dt * 10);
      h.sprite.position.z += (fly.z - h.sprite.position.z) * Math.min(1, dt * 10);
      h.sprite.position.y = 2.6 + h.life * 0.9 + (this.holos.length - 1 - i) * 1.0;
      const pop = h.life < 0.08 ? 0.6 + (h.life / 0.08) * 0.5 : Math.max(1, 1.1 - (h.life - 0.08) * 1.2);
      h.sprite.scale.set(4.4 * pop, 1.1 * pop, 1);
      (h.sprite.material as THREE.SpriteMaterial).opacity = h.life < 0.9 ? 1 : Math.max(0, 1 - (h.life - 0.9) / 0.35);
      if (h.life > 1.25) {
        h.sprite.visible = false;
        this.holoPool.push(h.sprite);
        this.holos.splice(i, 1);
      }
    }
  }

  /** Elites: 12% bigger, a gold spinning ground ring and a gold crown of spikes. */
  private makeElite(rig: EnemyRig) {
    rig.scale *= 1.12;
    rig.barY = rig.barY * 1.12 + 0.3;
    const gold = new THREE.Color("#FFD15A").multiplyScalar(1.6);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.0, 1.14, 6, 1),
      new THREE.MeshBasicMaterial({ color: gold, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    ring.scale.setScalar(1);
    ring.name = "eliteRing";
    const holder = new THREE.Group();
    holder.scale.setScalar(rig.barWidth * 0.95);
    holder.add(ring);
    rig.root.add(holder);
    // move the name onto the ring itself so the renderer can spin it
    const crown = new THREE.Group();
    crown.position.y = rig.barY + 0.35;
    const spikeMat = toon("#FFD15A", "#FFB020", 0.8);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.26, 8), spikeMat);
      spike.position.set(Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2);
      crown.add(spike);
    }
    crown.add(new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.04, 6, 20).rotateX(Math.PI / 2), spikeMat));
    crown.name = "eliteCrown";
    addInk(crown);
    rig.root.add(crown);
  }

  private buildGhosts() {
    for (const g of this.ghosts) this.scene.remove(g.obj);
    this.ghosts = [];
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color("#F2B64B").multiplyScalar(1.3),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const obj = this.flyRig.bodyGroup.clone(true);
      obj.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.userData.isInk || (o as THREE.Line).isLine) { o.visible = false; return; }
        if (m.isMesh) {
          m.material = mat;
          m.castShadow = false;
          m.receiveShadow = false;
        }
      });
      obj.visible = false;
      this.scene.add(obj);
      this.ghosts.push({ obj, mat, life: 0 });
    }
    this.ghostSig = this.flyRig.chassisSignature;
  }

  /** Leave fading amber afterimages behind the fly while it dashes. */
  private updateGhosts(dt: number, dashing: boolean) {
    if (this.ghostSig !== this.flyRig.chassisSignature || this.ghosts.length === 0) this.buildGhosts();
    if (dashing) {
      this.ghostTimer -= dt;
      if (this.ghostTimer <= 0) {
        this.ghostTimer = 0.035;
        const g = this.ghosts[this.ghostNext++ % this.ghosts.length];
        g.obj.position.copy(this.flyRig.root.position);
        g.obj.rotation.copy(this.flyRig.bodyGroup.rotation);
        g.obj.scale.copy(this.flyRig.bodyGroup.scale);
        g.life = 0.26;
        g.obj.visible = true;
      }
    } else {
      this.ghostTimer = 0;
    }
    for (const g of this.ghosts) {
      if (g.life <= 0) continue;
      g.life -= dt;
      g.mat.opacity = Math.max(0, g.life / 0.26) * 0.42;
      if (g.life <= 0) g.obj.visible = false;
    }
  }

  private updateDying(dt: number) {
    for (let i = this.dyingRigs.length - 1; i >= 0; i--) {
      const d = this.dyingRigs[i];
      d.t += dt;
      const k = Math.min(1, d.t / 0.2);
      // a quick swell then collapse
      const sc = k < 0.3 ? 1 + k * 0.6 : Math.max(0.001, 1.18 * (1 - (k - 0.3) / 0.7));
      d.rig.root.scale.setScalar(sc);
      if (k >= 1) {
        this.scene.remove(d.rig.root);
        this.dyingRigs.splice(i, 1);
      }
    }
  }

  /** A small camera-facing health bar above damaged enemies (the boss uses the HUD bar). */
  private syncHpBar(id: number, rig: EnemyRig, hp: number, maxHp: number, isBoss: boolean, elite = false) {
    const frac = maxHp > 0 ? Math.max(0, Math.min(1, hp / maxHp)) : 0;
    let bar = this.hpBars.get(id);
    if (isBoss || frac >= 0.999) {
      if (bar) bar.group.visible = false;
      return;
    }
    if (!bar) {
      const group = new THREE.Group();
      const width = rig.barWidth;
      const back = new THREE.Mesh(
        this.hpBarGeo,
        new THREE.MeshBasicMaterial({ color: "#06191E", transparent: true, opacity: 0.75, depthTest: false, depthWrite: false })
      );
      back.scale.set(width + 0.08, 0.2, 1);
      back.position.x = -width / 2 - 0.04;
      const fill = new THREE.Mesh(
        this.hpBarGeo,
        new THREE.MeshBasicMaterial({ color: new THREE.Color(elite ? "#FFD15A" : "#F0454F").multiplyScalar(1.3), depthTest: false, depthWrite: false })
      );
      fill.position.set(-width / 2, 0, 0.001);
      fill.scale.set(width, 0.12, 1);
      back.renderOrder = 6;
      fill.renderOrder = 7;
      group.add(back, fill);
      this.scene.add(group);
      bar = { group, fill, width };
      this.hpBars.set(id, bar);
    }
    bar.group.visible = true;
    bar.group.position.set(rig.root.position.x, rig.barY, rig.root.position.z);
    bar.fill.scale.x = Math.max(0.001, bar.width * frac);
  }

  dispose() {
    this.environmentTarget.dispose();
    this.fx.dispose();
    this.composer.passes.forEach((pass) => pass.dispose());
    this.composer.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

/** The fly model is built ~1.5x its 0.72 hit radius; this brings it into proportion. */
const FLY_SCALE = 0.66;
