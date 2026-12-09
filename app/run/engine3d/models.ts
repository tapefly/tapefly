import * as THREE from "three";
import { CORE_X, CORE_Y, PART_CATALOG } from "@/sim/expedition/catalog";
import type { EnemyArchetype, PlacedPart } from "@/sim/expedition/types";
import type { LabAssetManager } from "./assetLoader";
import { createEnergyShieldMaterial } from "./shaders";
import { addInk, noInk, toon } from "./toon";

/*
 * Procedural creature rigs for the petri-dish battle.
 *
 * Art direction (visual pass 4, stylized toon):
 * - Cel-shaded (3 hard light bands) with ink outlines on every solid part.
 * - Every unit reads against the teal agar: the player is ivory + amber, every
 *   enemy carries its own saturated colour (orange / red / blue / lime / purple).
 * - Bodies are rounded ellipsoids, never boxes.
 * - Legs are real two-segment limbs that plant on the agar (or dangle, for the
 *   flying player) and walk with an alternating tripod gait.
 * - Every unit gets a soft contact shadow so it sits on the dish.
 * Models face local +X; the renderer yaws the root toward the sim angle.
 */

export interface JointRig {
  hip: THREE.Group;
  knee: THREE.Group;
  phase: number;
  /** resting yaw of the hip (outward direction) */
  baseYaw: number;
  /** forward/back swing amplitude (rad) */
  swing: number;
  /** lift amplitude (rad) */
  lift: number;
}

export interface FlyRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wingL: THREE.Mesh;
  wingR: THREE.Mesh;
  coreMesh: THREE.Mesh;
  shieldMesh: THREE.Mesh;
  hardpointsGroup: THREE.Group;
  sawsGroup: THREE.Group;
  chassisSignature: string;
  abdomen: THREE.Group;
  legs: JointRig[];
  halteres: THREE.Group[];
  coreRing: THREE.Object3D | null;
  /** animated handles on bolted-on parts (rebuilt with the chassis) */
  partFx: PartFx[];
  /** 0..1 gun recoil, kicked by the renderer on every shot */
  recoil: number;
  /** circuit traces from the core to every part; glow when the brain fires */
  traceMat: THREE.MeshToonMaterial;
  /** 0..1 brain pulse, kicked on CHIP_FIRE */
  brainPulse: number;
}

export interface PartFx {
  kind: "stinger" | "arc_coil" | "acid_mortar" | "compound_eye" | "thruster" | "capacitor" | "saw";
  node: THREE.Object3D;
  nodes?: THREE.Object3D[];
  mats?: THREE.MeshToonMaterial[];
}

export interface EnemyRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  bodyMesh: THREE.Mesh;
  /** rest height of bodyGroup above the agar (model units, before `scale`) */
  baseY: number;
  /** visual scale that fits the model (legs included) to the sim hit radius */
  scale: number;
  /** where the floating health bar sits */
  barY: number;
  barWidth: number;
  shieldMesh?: THREE.Mesh;
  ventMesh?: THREE.Mesh;
  legs: JointRig[];
  beamGroup?: THREE.Group;
  telegraphMesh?: THREE.Mesh;
  radialTelegraph?: THREE.Mesh;
  acidTelegraph?: THREE.Mesh;
  abdomen?: THREE.Group;
  weapon?: THREE.Group;
  ventLight?: THREE.PointLight;
  /** main shell colour (debris on death uses it) */
  paint: string;
  /** glowing accents that brighten while the unit winds up an attack */
  glowMats: THREE.MeshToonMaterial[];
}

// ---------------------------------------------------------------------------
// shared geometry + helpers
// ---------------------------------------------------------------------------

const GEO_SPHERE = new THREE.SphereGeometry(1, 28, 18);
const GEO_SPHERE_LO = new THREE.SphereGeometry(1, 12, 8);
/** unit cylinder along +Y; the far (+Y) end is the thin one */
const GEO_TAPER = new THREE.CylinderGeometry(0.55, 1, 1, 10);
const GEO_BEAM = new THREE.CylinderGeometry(1, 1, 1, 10);

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, cast = true): THREE.Mesh {
  const part = new THREE.Mesh(geometry, material);
  part.castShadow = cast;
  part.receiveShadow = true;
  return part;
}

function ellipsoid(
  parent: THREE.Object3D,
  material: THREE.Material,
  position: [number, number, number],
  scale: [number, number, number],
  geo: THREE.BufferGeometry = GEO_SPHERE
): THREE.Mesh {
  const part = mesh(geo, material);
  part.position.set(position[0], position[1], position[2]);
  part.scale.set(scale[0], scale[1], scale[2]);
  parent.add(part);
  return part;
}

/** A cylinder strung between two local points. */
function bone(
  parent: THREE.Object3D,
  start: THREE.Vector3,
  end: THREE.Vector3,
  radius: number,
  material: THREE.Material,
  geo: THREE.BufferGeometry = GEO_BEAM
): THREE.Mesh {
  const part = mesh(geo, material);
  const delta = end.clone().sub(start);
  part.position.copy(start).addScaledVector(delta, 0.5);
  part.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.clone().normalize());
  part.scale.set(radius, delta.length(), radius);
  parent.add(part);
  return part;
}

/** Torus band wrapped around the local X axis (a segment ring on a body). */
function band(parent: THREE.Object3D, radius: number, tube: number, position: [number, number, number], material: THREE.Material): THREE.Mesh {
  const part = mesh(new THREE.TorusGeometry(radius, tube, 8, 36), material, false);
  part.rotation.y = Math.PI / 2;
  part.position.set(position[0], position[1], position[2]);
  parent.add(part);
  return part;
}

interface LegSpec {
  /** attach point in the parent (bodyGroup) frame */
  x: number;
  y: number;
  z: number;
  /** outward direction on the ground plane */
  dirX: number;
  dirZ: number;
  /** horizontal distance from hip to foot */
  reach: number;
  /** how far the knee rises above the hip */
  rise: number;
  /** foot height in the parent frame (ground for walkers, below the body for flyers) */
  footY: number;
  upperR: number;
  lowerR: number;
  phase: number;
  swing: number;
  lift: number;
  mat: THREE.Material;
  jointMat: THREE.Material;
  /** optional foot segment (tarsus) with a claw tip */
  tarsus?: number;
}

function buildLeg(parent: THREE.Object3D, s: LegSpec): JointRig {
  const hip = new THREE.Group();
  hip.position.set(s.x, s.y, s.z);
  // Ry(yaw) maps local +X to (cos yaw, 0, -sin yaw)
  const baseYaw = Math.atan2(-s.dirZ, s.dirX);
  hip.rotation.y = baseYaw;

  const kneeAt = new THREE.Vector3(s.reach * 0.4, s.rise, 0);
  bone(hip, new THREE.Vector3(0, 0, 0), kneeAt, s.upperR, s.mat, GEO_TAPER);
  ellipsoid(hip, s.jointMat, [0, 0, 0], [s.upperR * 1.35, s.upperR * 1.35, s.upperR * 1.35], GEO_SPHERE_LO);

  const knee = new THREE.Group();
  knee.position.copy(kneeAt);
  hip.add(knee);
  ellipsoid(knee, s.jointMat, [0, 0, 0], [s.upperR * 1.1, s.upperR * 1.1, s.upperR * 1.1], GEO_SPHERE_LO);
  const foot = new THREE.Vector3(s.reach * 0.6, s.footY - (s.y + s.rise), 0);
  bone(knee, new THREE.Vector3(0, 0, 0), foot, s.lowerR, s.mat, GEO_TAPER);
  ellipsoid(knee, s.jointMat, [foot.x, foot.y, foot.z], [s.lowerR * 1.1, s.lowerR * 1.1, s.lowerR * 1.1], GEO_SPHERE_LO);
  if (s.tarsus) {
    // tarsus: a short foot segment ending in a forked claw
    const tip = foot.clone().add(new THREE.Vector3(s.tarsus, -s.tarsus * 0.12, 0));
    bone(knee, foot, tip, s.lowerR * 0.62, s.mat, GEO_TAPER);
    for (const c of [-1, 1]) {
      const claw = bone(knee, tip, tip.clone().add(new THREE.Vector3(s.tarsus * 0.35, -s.tarsus * 0.1, c * s.tarsus * 0.22)), s.lowerR * 0.32, s.jointMat, GEO_TAPER);
      claw.castShadow = false;
    }
  }

  parent.add(hip);
  return { hip, knee, phase: s.phase, baseYaw, swing: s.swing, lift: s.lift };
}

/** Six legs in an alternating-tripod layout along the body sides. */
function insectLegs(
  parent: THREE.Object3D,
  o: {
    front: number;
    back: number;
    halfWidth: number;
    hipY: number;
    footY: number;
    reach: number;
    rise: number;
    upperR: number;
    lowerR: number;
    swing: number;
    lift: number;
    mat: THREE.Material;
    jointMat: THREE.Material;
    rake?: number;
    tarsus?: number;
  }
): JointRig[] {
  const legs: JointRig[] = [];
  const rake = o.rake ?? 0.75;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const f = i / 2; // 0 front .. 1 back
      const x = o.front + (o.back - o.front) * f;
      const dirX = rake * (1 - f * 2); // front legs reach forward, back legs back
      const tripod = (i % 2 === 0) === (side > 0) ? 0 : Math.PI;
      legs.push(
        buildLeg(parent, {
          x,
          y: o.hipY,
          z: side * o.halfWidth,
          dirX,
          dirZ: side,
          reach: o.reach * (i === 1 ? 0.92 : 1),
          rise: o.rise,
          footY: o.footY,
          upperR: o.upperR,
          lowerR: o.lowerR,
          phase: tripod,
          swing: o.swing,
          lift: o.lift,
          mat: o.mat,
          jointMat: o.jointMat,
          tarsus: o.tarsus,
        })
      );
    }
  }
  return legs;
}

/** Drive a leg set. `t` is the gait clock, `amp` 0..1 how hard it walks. */
export function animateLegs(legs: JointRig[], t: number, amp: number) {
  for (const leg of legs) {
    const ph = t + leg.phase;
    const up = Math.max(0, Math.cos(ph));
    leg.hip.rotation.y = leg.baseYaw + Math.sin(ph) * leg.swing * amp;
    leg.hip.rotation.z = up * leg.lift * amp;
    leg.knee.rotation.z = up * leg.lift * amp * 0.5;
  }
}

// contact shadow --------------------------------------------------------------

let blobTexture: THREE.Texture | null = null;
function getBlobTexture(): THREE.Texture {
  if (blobTexture) return blobTexture;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, "rgba(0,0,0,0.85)");
  grad.addColorStop(0.45, "rgba(0,0,0,0.45)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  blobTexture = new THREE.CanvasTexture(c);
  return blobTexture;
}

export function createContactShadow(radius: number, opacity = 0.55): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({ map: getBlobTexture(), transparent: true, opacity, depthWrite: false, toneMapped: false })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.03;
  m.renderOrder = 1;
  m.userData.isShadow = true;
  return noInk(m);
}

// ---------------------------------------------------------------------------
// materials
// ---------------------------------------------------------------------------

function chitin(color: string, _opts: { metal?: number; rough?: number; irid?: number; sheen?: string } = {}): THREE.MeshToonMaterial {
  return toon(color);
}

function glow(color: string, intensity: number, base = color): THREE.MeshToonMaterial {
  return toon(base, color, intensity);
}

const MAT_LEG_DARK = toon("#2E2428");
const MAT_JOINT = toon("#F0B548");
const MAT_BRASS = toon("#E8AE48");
const MAT_GUNMETAL = toon("#56606B");
const MAT_UNDERSIDE = toon("#2C2024");

const MAT_PLAYER_SHELL = toon("#F5F0E4");
const MAT_PLAYER_DARK = toon("#3B3D45");
const MAT_FLY_EYE = toon("#E3303E", "#F0454F", 0.35);
const MAT_ENEMY_EYE = glow("#FFE36B", 1.6, "#FFF2A8");
const MAT_AGAR_CORE = toon("#F2B64B", "#F2B64B", 1.3);
const MAT_WING = new THREE.MeshBasicMaterial({
  color: "#EAFBF8",
  transparent: true,
  opacity: 0.38,
  side: THREE.DoubleSide,
  depthWrite: false,
});

// ---------------------------------------------------------------------------
// player fly
// ---------------------------------------------------------------------------

function buildWing(side: -1 | 1): THREE.Mesh {
  // drawn in the XZ plane: root at the origin, sweeping back (-X) and out (side*Z)
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(-0.25, 0.55, -0.85, 1.05, -1.45, 0.98);
  shape.bezierCurveTo(-1.75, 0.92, -1.7, 0.45, -1.2, 0.22);
  shape.bezierCurveTo(-0.8, 0.05, -0.35, -0.08, 0, 0);
  const geo = new THREE.ShapeGeometry(shape, 28);
  geo.rotateX(Math.PI / 2); // shape Y -> +Z
  if (side < 0) geo.scale(1, 1, -1);
  const wing = new THREE.Mesh(geo, MAT_WING);
  wing.renderOrder = 2;

  const veinMat = new THREE.LineBasicMaterial({ color: "#F2E6C8", transparent: true, opacity: 0.55 });
  const veins: [number, number][][] = [
    [[0, 0], [-0.6, 0.42], [-1.42, 0.9]],
    [[-0.08, 0.02], [-0.7, 0.2], [-1.55, 0.5]],
    [[-0.5, 0.12], [-1.0, 0.68]],
    [[-0.9, 0.25], [-1.3, 0.3]],
  ];
  for (const v of veins) {
    const pts = v.map(([x, z]) => new THREE.Vector3(x, 0.004, z * side));
    wing.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), veinMat));
  }
  const edge = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(shape.getPoints(40).map((p) => new THREE.Vector3(p.x, 0.004, p.y * side))),
    new THREE.LineBasicMaterial({ color: "#BFE9E3", transparent: true, opacity: 0.7 })
  );
  wing.add(edge);
  return wing;
}

const MAT_FLY_TAN = toon("#D99A4E");
const MAT_FLY_EYE_FACET = toon("#E3303E", "#F0454F", 0.3);
const MAT_SHINE = new THREE.MeshBasicMaterial({ color: new THREE.Color("#FFFFFF").multiplyScalar(1.4) });
const MAT_WING_BLUR = new THREE.MeshBasicMaterial({
  color: "#EAFBF8",
  transparent: true,
  opacity: 0.12,
  side: THREE.DoubleSide,
  depthWrite: false,
});
const GEO_EYE = new THREE.IcosahedronGeometry(1, 2);

export function createMechanicalFlyRig(assets?: LabAssetManager): FlyRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const glbFly = assets?.getModelClone("fly_chassis");
  let coreMesh: THREE.Mesh;
  let wingL: THREE.Mesh;
  let wingR: THREE.Mesh;
  const abdomen = new THREE.Group();
  const halteres: THREE.Group[] = [];
  let coreRing: THREE.Object3D | null = null;

  // legs dangle under the hovering fly, each ending in a clawed tarsus
  const legs = insectLegs(bodyGroup, {
    front: 0.28,
    back: -0.22,
    halfWidth: 0.2,
    hipY: -0.22,
    footY: -0.7,
    reach: 0.62,
    rise: 0.12,
    upperR: 0.05,
    lowerR: 0.034,
    swing: 0.22,
    lift: 0.25,
    mat: MAT_PLAYER_DARK,
    jointMat: MAT_JOINT,
    rake: 0.9,
    tarsus: 0.16,
  });

  if (glbFly) {
    bodyGroup.add(glbFly);
    coreMesh = (glbFly.getObjectByName("socket_core") as THREE.Mesh) ?? new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 1), MAT_AGAR_CORE.clone());
    if (!glbFly.getObjectByName("socket_core")) {
      coreMesh.position.set(0.02, 0.42, 0);
      bodyGroup.add(coreMesh);
    }
    wingL = (glbFly.getObjectByName("socket_wing_L") as THREE.Mesh) ?? new THREE.Mesh();
    wingR = (glbFly.getObjectByName("socket_wing_R") as THREE.Mesh) ?? new THREE.Mesh();
  } else {
    // --- thorax: ivory shell, tan scutum plate, riveted seam ---
    ellipsoid(bodyGroup, MAT_PLAYER_SHELL, [0, 0, 0], [0.56, 0.46, 0.46]);
    ellipsoid(bodyGroup, MAT_FLY_TAN, [-0.02, 0.16, 0], [0.46, 0.32, 0.38]);
    band(bodyGroup, 0.44, 0.04, [0.34, 0, 0], MAT_BRASS);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const x = -0.3 + i * 0.15;
        const z = side * 0.46 * Math.sqrt(Math.max(0, 1 - (x / 0.56) ** 2 - (0.04 / 0.46) ** 2));
        const rivet = ellipsoid(bodyGroup, MAT_BRASS, [x, 0.04, z], [0.028, 0.028, 0.028], GEO_SPHERE_LO);
        rivet.castShadow = false;
      }
    }
    // bristles (macrochaetae): two rows sweeping back off the scutum
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const x = -0.28 + i * 0.16;
        const z = side * 0.27;
        const y = 0.16 + 0.32 * Math.sqrt(Math.max(0, 1 - (x / 0.46) ** 2 - (z / 0.38) ** 2));
        const b = bone(bodyGroup, new THREE.Vector3(x, y - 0.01, z), new THREE.Vector3(x - 0.16, y + 0.17, z * 1.18), 0.016, MAT_PLAYER_DARK, GEO_TAPER);
        b.castShadow = false;
      }
    }

    // --- agar core in a brass socket, circled by a spinning containment ring ---
    const socket = mesh(new THREE.CylinderGeometry(0.22, 0.27, 0.12, 20), MAT_BRASS);
    socket.position.set(0.02, 0.44, 0);
    bodyGroup.add(socket);
    coreMesh = mesh(new THREE.OctahedronGeometry(0.2, 1), MAT_AGAR_CORE.clone(), false);
    coreMesh.position.set(0.02, 0.6, 0);
    bodyGroup.add(coreMesh);
    const ringHolder = new THREE.Group();
    ringHolder.position.copy(coreMesh.position);
    const ring = mesh(new THREE.TorusGeometry(0.29, 0.022, 6, 32), MAT_BRASS, false);
    ring.rotation.x = Math.PI / 2 - 0.35;
    ringHolder.add(ring);
    bodyGroup.add(ringHolder);
    coreRing = ringHolder;

    // --- head: faceted red compound eyes with a cartoon shine, ocelli, antennae ---
    ellipsoid(bodyGroup, MAT_PLAYER_DARK, [0.56, 0.04, 0], [0.24, 0.27, 0.3]);
    for (const side of [-1, 1]) {
      ellipsoid(bodyGroup, MAT_FLY_EYE_FACET, [0.62, 0.1, side * 0.22], [0.2, 0.25, 0.17], GEO_EYE);
      const shine = noInk(ellipsoid(bodyGroup, MAT_SHINE, [0.72, 0.25, side * 0.3], [0.045, 0.045, 0.045], GEO_SPHERE_LO));
      shine.castShadow = false;
      // antenna: scape -> pedicel -> feathered arista
      const a0 = new THREE.Vector3(0.74, 0.18, side * 0.07);
      const a1 = new THREE.Vector3(0.86, 0.24, side * 0.1);
      const a2 = new THREE.Vector3(1.02, 0.38, side * 0.2);
      bone(bodyGroup, a0, a1, 0.03, MAT_PLAYER_DARK, GEO_TAPER).castShadow = false;
      ellipsoid(bodyGroup, MAT_FLY_TAN, [a1.x, a1.y, a1.z], [0.045, 0.04, 0.04], GEO_SPHERE_LO).castShadow = false;
      bone(bodyGroup, a1, a2, 0.01, MAT_PLAYER_DARK).castShadow = false;
      for (let k = 1; k <= 3; k++) {
        const pt = a1.clone().lerp(a2, k / 4);
        bone(bodyGroup, pt, pt.clone().add(new THREE.Vector3(0.02, 0.06, side * 0.03)), 0.006, MAT_PLAYER_DARK).castShadow = false;
      }
    }
    for (const [x, z] of [[0.5, 0], [0.46, 0.05], [0.46, -0.05]] as const) {
      noInk(ellipsoid(bodyGroup, glow("#F2B64B", 1.2), [x, 0.3, z], [0.025, 0.02, 0.025], GEO_SPHERE_LO)).castShadow = false;
    }
    // proboscis with a padded labellum
    bone(bodyGroup, new THREE.Vector3(0.66, -0.12, 0), new THREE.Vector3(0.78, -0.32, 0), 0.04, MAT_PLAYER_DARK, GEO_TAPER);
    ellipsoid(bodyGroup, MAT_FLY_TAN, [0.8, -0.35, 0], [0.07, 0.04, 0.09], GEO_SPHERE_LO);

    // --- abdomen: ivory segments with dark tergite bands, like a real Drosophila ---
    abdomen.position.set(-0.4, -0.02, 0);
    bodyGroup.add(abdomen);
    const segs: [number, number, number][] = [
      [-0.2, 0.4, 0.38],
      [-0.5, 0.36, 0.34],
      [-0.78, 0.29, 0.27],
      [-1.0, 0.19, 0.18],
    ];
    segs.forEach(([x, r, w], i) => {
      ellipsoid(abdomen, i === 3 ? MAT_PLAYER_DARK : MAT_PLAYER_SHELL, [x, -0.025 * i, 0], [0.24, r * 0.85, w]);
      if (i < 3) band(abdomen, r * 0.8, 0.045, [x - 0.1, -0.025 * i + 0.02, 0], MAT_PLAYER_DARK);
    });
    // a small glowing exhaust at the tip
    noInk(ellipsoid(abdomen, glow("#F2B64B", 1.4), [-1.17, -0.08, 0], [0.05, 0.05, 0.05], GEO_SPHERE_LO));

    // --- wings: crisp membrane + two faint "motion blur" copies at the stroke ends ---
    wingL = buildWing(-1);
    wingR = buildWing(1);
    wingL.position.set(0.12, 0.34, -0.16);
    wingR.position.set(0.12, 0.34, 0.16);
    bodyGroup.add(wingL, wingR);
    for (const w of [wingL, wingR]) {
      const side = w === wingL ? -1 : 1;
      for (const a of [-0.5, 0.5]) {
        const blur = new THREE.Mesh(w.geometry, MAT_WING_BLUR);
        blur.position.copy(w.position);
        blur.rotation.x = a * side;
        blur.renderOrder = 1;
        bodyGroup.add(noInk(blur));
      }
    }

    // --- halteres: the little balance knobs behind the wings ---
    for (const side of [-1, 1]) {
      const h = new THREE.Group();
      h.position.set(-0.22, 0.2, side * 0.3);
      bone(h, new THREE.Vector3(0, 0, 0), new THREE.Vector3(-0.06, 0.1, side * 0.1), 0.014, MAT_PLAYER_DARK).castShadow = false;
      ellipsoid(h, MAT_FLY_TAN, [-0.07, 0.12, side * 0.12], [0.04, 0.04, 0.04], GEO_SPHERE_LO).castShadow = false;
      bodyGroup.add(h);
      halteres.push(h);
    }
  }

  const hardpointsGroup = new THREE.Group();
  bodyGroup.add(hardpointsGroup);

  const sawsGroup = new THREE.Group();
  root.add(sawsGroup);

  const shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(1.1, 40, 24), createEnergyShieldMaterial("#86A7D6", 0.22));
  shieldMesh.visible = false;
  root.add(shieldMesh);

  root.position.y = 1.05;
  addInk(root);

  return {
    root,
    bodyGroup,
    wingL,
    wingR,
    coreMesh,
    shieldMesh,
    hardpointsGroup,
    sawsGroup,
    chassisSignature: "",
    abdomen,
    legs,
    halteres,
    coreRing,
    partFx: [],
    recoil: 0,
    traceMat: toon("#3B3D45", "#F2B64B", 0),
    brainPulse: 0,
  };
}

function sawGeometry(): THREE.BufferGeometry {
  const teeth = 14;
  const rOut = 0.6;
  const rIn = 0.48;
  const shape = new THREE.Shape();
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2;
    const a1 = ((i + 0.55) / teeth) * Math.PI * 2;
    const a2 = ((i + 1) / teeth) * Math.PI * 2;
    if (i === 0) shape.moveTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
    shape.lineTo(Math.cos(a1) * rOut, Math.sin(a1) * rOut);
    shape.lineTo(Math.cos(a2) * rIn, Math.sin(a2) * rIn);
  }
  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.14, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false });
  geo.translate(0, 0, -0.025);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

let SAW_GEO: THREE.BufferGeometry | null = null;

/** Height of the thorax/scutum shell at a local (x, z), 0 if off the shell. */
function shellTop(x: number, z: number): number {
  const thorax = 0.46 * Math.sqrt(Math.max(0, 1 - (x / 0.56) ** 2 - (z / 0.46) ** 2));
  const scutum = 0.16 + 0.32 * Math.sqrt(Math.max(0, 1 - ((x + 0.02) / 0.46) ** 2 - (z / 0.38) ** 2));
  return Math.max(thorax, (x + 0.02) ** 2 / 0.2116 + z ** 2 / 0.1444 < 1 ? scutum : 0);
}

export function syncFlyChassisMeshes(rig: FlyRig, chassis: PlacedPart[]) {
  const sig = chassis.map((p) => `${p.uid}:${p.partId}:${p.gx},${p.gy},${p.rot}`).join("|");
  if (rig.chassisSignature === sig) return;
  rig.chassisSignature = sig;

  rig.hardpointsGroup.clear();
  rig.sawsGroup.clear();
  rig.partFx = [];

  let sawCount = 0;

  for (const placed of chassis) {
    const def = PART_CATALOG[placed.partId];
    if (!def) continue;

    // the 5x5 grid is squeezed onto the shell; outer slots ride on brass outriggers
    const lx = (CORE_Y - placed.gy) * 0.22;
    const lz = (placed.gx - CORE_X) * 0.2;
    if (def.stats.orbitSaw) sawCount += 1;

    const top = shellTop(lx, lz);
    const onShell = top > 0.12;
    const mountY = onShell ? top - 0.02 : 0.22;
    const mount = new THREE.Group();
    mount.position.set(lx, mountY, lz);
    if (!onShell) {
      const anchor = new THREE.Vector3(lx * 0.45, shellTop(lx * 0.45, lz * 0.45) * 0.8, lz * 0.45);
      bone(rig.hardpointsGroup, anchor, new THREE.Vector3(lx, mountY, lz), 0.035, MAT_BRASS);
    }
    // a circuit trace from the brain socket to this part, hugging the shell
    {
      const from = new THREE.Vector3(0.02, 0.44, 0);
      const mid = new THREE.Vector3((lx + 0.02) / 2, Math.max(shellTop((lx + 0.02) / 2, lz / 2), 0.2) + 0.015, lz / 2);
      const to = new THREE.Vector3(lx, mountY + 0.02, lz);
      if (from.distanceTo(to) > 0.08) {
        bone(rig.hardpointsGroup, from, mid, 0.014, rig.traceMat).castShadow = false;
        bone(rig.hardpointsGroup, mid, to, 0.014, rig.traceMat).castShadow = false;
      }
    }

    const bracket = mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.08, 12), MAT_GUNMETAL);
    mount.add(bracket);
    for (let r = 0; r < 4; r++) {
      const a = (r / 4) * Math.PI * 2 + Math.PI / 4;
      ellipsoid(mount, MAT_BRASS, [Math.cos(a) * 0.1, 0.04, Math.sin(a) * 0.1], [0.018, 0.018, 0.018], GEO_SPHERE_LO).castShadow = false;
    }

    switch (def.meshKind) {
      case "stinger": {
        const gun = new THREE.Group();
        const housing = mesh(new THREE.CapsuleGeometry(0.09, 0.22, 4, 12), MAT_GUNMETAL);
        housing.rotation.z = -Math.PI / 2;
        housing.position.set(0.12, 0.09, 0);
        gun.add(housing);
        for (let k = 0; k < 3; k++) {
          const fin = mesh(new THREE.TorusGeometry(0.1, 0.018, 6, 18), MAT_BRASS, false);
          fin.rotation.y = Math.PI / 2;
          fin.position.set(0.04 + k * 0.07, 0.09, 0);
          gun.add(fin);
        }
        const barrel = mesh(new THREE.CylinderGeometry(0.035, 0.055, 0.6, 12), MAT_BRASS);
        barrel.rotation.z = -Math.PI / 2;
        barrel.position.set(0.5, 0.09, 0);
        const muzzle = mesh(new THREE.TorusGeometry(0.05, 0.018, 6, 14), MAT_GUNMETAL, false);
        muzzle.rotation.y = Math.PI / 2;
        muzzle.position.set(0.8, 0.09, 0);
        const tipMat = glow("#E8F0EB", 1.2);
        const tip = noInk(mesh(new THREE.SphereGeometry(0.035, 10, 8), tipMat, false));
        tip.position.set(0.81, 0.09, 0);
        gun.add(barrel, muzzle, tip);
        mount.add(gun);
        rig.partFx.push({ kind: "stinger", node: gun, mats: [tipMat] });
        break;
      }
      case "arc_coil": {
        const pylon = mesh(new THREE.CylinderGeometry(0.045, 0.08, 0.46, 10), MAT_GUNMETAL);
        pylon.position.y = 0.25;
        mount.add(pylon);
        const spin = new THREE.Group();
        for (let r = 0; r < 3; r++) {
          const coil = mesh(new THREE.TorusGeometry(0.13 - r * 0.025, 0.02, 6, 20), MAT_BRASS, false);
          coil.rotation.x = Math.PI / 2 + (r - 1) * 0.25;
          coil.position.y = 0.13 + r * 0.12;
          spin.add(coil);
        }
        mount.add(spin);
        const orbMat = glow("#86A7D6", 1.8, "#C9DAF2");
        const orb = mesh(new THREE.IcosahedronGeometry(0.08, 1), orbMat, false);
        orb.position.y = 0.53;
        mount.add(orb);
        const sparks = new THREE.Group();
        sparks.position.y = 0.53;
        for (let k = 0; k < 2; k++) {
          const sp = noInk(mesh(GEO_SPHERE_LO, glow("#C9DAF2", 2.4), false));
          sp.scale.setScalar(0.022);
          sp.position.set(Math.cos(k * Math.PI) * 0.15, 0, Math.sin(k * Math.PI) * 0.15);
          sparks.add(sp);
        }
        mount.add(sparks);
        rig.partFx.push({ kind: "arc_coil", node: spin, nodes: [orb, sparks], mats: [orbMat] });
        break;
      }
      case "acid_mortar": {
        const podMat = glow("#A3E36A", 0.8, "#8CCB4E");
        const pod = mesh(new THREE.SphereGeometry(0.19, 18, 14), podMat);
        pod.position.y = 0.18;
        const cage = mesh(new THREE.TorusGeometry(0.2, 0.016, 6, 24), MAT_BRASS, false);
        cage.rotation.x = Math.PI / 2;
        cage.position.y = 0.18;
        const nozzle = mesh(new THREE.CylinderGeometry(0.075, 0.055, 0.24, 12), MAT_GUNMETAL);
        nozzle.position.set(0.12, 0.33, 0);
        nozzle.rotation.z = -0.6;
        mount.add(pod, cage, nozzle);
        const bubbles: THREE.Object3D[] = [];
        for (let k = 0; k < 4; k++) {
          const b = noInk(mesh(GEO_SPHERE_LO, toon("#E6FFC8", "#C8F58A", 0.6), false));
          b.scale.setScalar(0.03 + (k % 2) * 0.015);
          b.userData.seed = k * 1.7;
          mount.add(b);
          bubbles.push(b);
        }
        rig.partFx.push({ kind: "acid_mortar", node: pod, nodes: bubbles, mats: [podMat] });
        break;
      }
      case "carapace": {
        const plate = mesh(new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), MAT_GUNMETAL);
        plate.scale.set(0.25, 0.1, 0.25);
        plate.position.y = 0.04;
        const rim = mesh(new THREE.TorusGeometry(0.245, 0.022, 6, 28), MAT_BRASS, false);
        rim.rotation.x = Math.PI / 2;
        rim.position.y = 0.04;
        mount.add(plate, rim);
        for (let r = 0; r < 6; r++) {
          const a = (r / 6) * Math.PI * 2;
          ellipsoid(mount, MAT_BRASS, [Math.cos(a) * 0.17, 0.1, Math.sin(a) * 0.17], [0.02, 0.02, 0.02], GEO_SPHERE_LO).castShadow = false;
        }
        break;
      }
      case "compound_eye": {
        const gimbal = new THREE.Group();
        gimbal.position.y = 0.16;
        const yoke = mesh(new THREE.TorusGeometry(0.15, 0.018, 6, 20, Math.PI), MAT_BRASS, false);
        yoke.rotation.y = Math.PI / 2;
        gimbal.add(yoke);
        const lens = mesh(GEO_EYE, MAT_FLY_EYE_FACET);
        lens.scale.setScalar(0.13);
        gimbal.add(lens);
        const shine = noInk(mesh(GEO_SPHERE_LO, MAT_SHINE, false));
        shine.scale.setScalar(0.028);
        shine.position.set(0.07, 0.08, 0.05);
        gimbal.add(shine);
        mount.add(gimbal);
        rig.partFx.push({ kind: "compound_eye", node: gimbal });
        break;
      }
      case "thruster": {
        // +Y maps to -X below, so the wide (exhaust) radius goes on top
        const bell = mesh(new THREE.CylinderGeometry(0.14, 0.07, 0.26, 14, 1, true), MAT_GUNMETAL);
        bell.rotation.z = Math.PI / 2;
        bell.position.set(-0.16, 0.08, 0);
        const lip = mesh(new THREE.TorusGeometry(0.14, 0.02, 6, 18), MAT_BRASS, false);
        lip.rotation.y = Math.PI / 2;
        lip.position.set(-0.29, 0.08, 0);
        const inner = noInk(mesh(new THREE.CircleGeometry(0.12, 16), glow("#F2B64B", 1.8), false));
        inner.rotation.y = -Math.PI / 2;
        inner.position.set(-0.24, 0.08, 0);
        const flameGeo = new THREE.ConeGeometry(0.11, 0.5, 14, 1, true);
        flameGeo.translate(0, 0.25, 0); // base at the origin, tip along +Y
        const flame = noInk(
          new THREE.Mesh(
            flameGeo,
            new THREE.MeshBasicMaterial({ color: new THREE.Color("#FFB84A").multiplyScalar(2), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false })
          )
        );
        flame.rotation.z = Math.PI / 2; // Rz(+90deg) maps +Y to -X: the flame trails out of the bell
        flame.position.set(-0.29, 0.08, 0);
        mount.add(bell, lip, inner, flame);
        rig.partFx.push({ kind: "thruster", node: flame });
        break;
      }
      case "capacitor": {
        const cell = mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.36, 14), MAT_PLAYER_SHELL);
        cell.position.y = 0.22;
        const cap = mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.06, 12), MAT_BRASS);
        cap.position.y = 0.43;
        mount.add(cell, cap);
        const bars: THREE.MeshToonMaterial[] = [];
        for (let k = 0; k < 3; k++) {
          const m = glow("#F2B64B", 0.0, "#6A5A40");
          const bar = mesh(new THREE.CylinderGeometry(0.104, 0.104, 0.07, 14), m, false);
          bar.position.y = 0.1 + k * 0.1;
          mount.add(bar);
          bars.push(m);
        }
        rig.partFx.push({ kind: "capacitor", node: cell, mats: bars });
        break;
      }
      default: {
        const hub = mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 10), MAT_GUNMETAL);
        hub.position.y = 0.08;
        mount.add(hub);
      }
    }

    rig.hardpointsGroup.add(mount);
  }

  if (!SAW_GEO) SAW_GEO = sawGeometry();
  const sawMat = toon("#F5F0E4", "#F2B64B", 0.35);
  const blurMat = new THREE.MeshBasicMaterial({ color: "#FFE7B0", transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
  for (let i = 0; i < sawCount; i++) {
    const a = (i * Math.PI * 2) / sawCount;
    const sawUnit = new THREE.Group();
    sawUnit.position.set(Math.cos(a) * 2.65, 0, Math.sin(a) * 2.65);
    const disc = mesh(SAW_GEO, sawMat);
    const hub = mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 12), MAT_BRASS);
    const blur = noInk(new THREE.Mesh(new THREE.RingGeometry(0.46, 0.66, 40), blurMat));
    blur.rotation.x = -Math.PI / 2;
    sawUnit.add(disc, hub, blur);
    rig.sawsGroup.add(sawUnit);
    rig.partFx.push({ kind: "saw", node: disc });
  }
  addInk(rig.hardpointsGroup);
  addInk(rig.sawsGroup);
}

export interface FlyPartDrive {
  t: number;
  dt: number;
  /** 0..1 movement speed */
  speed: number;
  dashing: boolean;
  /** 0..100 overclock charge */
  charge: number;
  overclock: boolean;
}

/** Animate the fly's anatomy and every bolted-on part. */
export function animateFlyParts(rig: FlyRig, d: FlyPartDrive) {
  rig.recoil = Math.max(0, rig.recoil - d.dt * 9);
  rig.brainPulse = Math.max(0, rig.brainPulse - d.dt * 2.2);
  rig.traceMat.emissiveIntensity = rig.brainPulse * 3.2 + rig.recoil * 0.5 + 0.15;
  if (rig.coreRing) rig.coreRing.rotation.y = d.t * (d.overclock ? 9 : 2.2);
  rig.coreMesh.rotation.y = d.t * 1.4;
  const corePulse = 1 + Math.sin(d.t * (d.overclock ? 18 : 4)) * (d.overclock ? 0.12 : 0.05);
  rig.coreMesh.scale.setScalar(corePulse);
  rig.halteres.forEach((h, i) => (h.rotation.x = Math.sin(d.t * 48 + i * Math.PI) * 0.5));

  for (const fx of rig.partFx) {
    switch (fx.kind) {
      case "stinger": {
        fx.node.position.x = -rig.recoil * 0.12;
        if (fx.mats) fx.mats[0].emissiveIntensity = 1.2 + rig.recoil * 3;
        break;
      }
      case "arc_coil": {
        fx.node.rotation.y = d.t * 5;
        const [orb, sparks] = fx.nodes ?? [];
        if (orb) orb.scale.setScalar(1 + Math.sin(d.t * 23) * 0.15);
        if (sparks) sparks.rotation.y = -d.t * 11;
        if (fx.mats) fx.mats[0].emissiveIntensity = 1.8 + Math.max(0, Math.sin(d.t * 37)) * 1.5;
        break;
      }
      case "acid_mortar": {
        fx.node.scale.setScalar(1 + Math.sin(d.t * 6) * 0.04);
        (fx.nodes ?? []).forEach((b) => {
          const k = ((d.t * 0.7 + (b.userData.seed as number)) % 1 + 1) % 1;
          const a = (b.userData.seed as number) * 2.4 + d.t;
          const r = 0.19 * Math.sin(Math.PI * (0.25 + k * 0.5));
          b.position.set(Math.cos(a) * r, 0.18 + (k - 0.5) * 0.36, Math.sin(a) * r);
        });
        break;
      }
      case "compound_eye": {
        fx.node.rotation.y = Math.sin(d.t * 1.3) * 0.7;
        fx.node.rotation.z = Math.sin(d.t * 0.9) * 0.2;
        break;
      }
      case "thruster": {
        const power = d.dashing ? 1.6 : 0.35 + d.speed * 0.8;
        const flick = 0.85 + Math.sin(d.t * 60) * 0.1 + Math.sin(d.t * 97) * 0.06;
        fx.node.scale.set(1, power * flick, 1);
        break;
      }
      case "capacitor": {
        (fx.mats ?? []).forEach((m, k) => {
          const lit = d.overclock || d.charge >= (k + 1) * 33;
          m.emissiveIntensity = lit ? (d.overclock ? 1.6 + Math.sin(d.t * 20) * 0.6 : 1.4) : 0;
          m.color.set(lit ? "#F2B64B" : "#6A5A40");
        });
        break;
      }
      case "saw": {
        fx.node.rotation.y = d.t * 24;
        break;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// enemies
// ---------------------------------------------------------------------------

/**
 * Model -> world scale per archetype. The rigs are modelled generously (legs
 * splayed wide); these factors bring the full footprint, legs included, back to
 * roughly the sim hit radius so units sit in proportion to the dish.
 * Attack telegraphs are NOT scaled: they show true hit areas.
 */
const VIS_SCALE: Record<EnemyArchetype, number> = {
  swarmling: 0.5,
  brood: 0.8,
  burrower: 0.74,
  sniper: 0.7,
  mite: 0.74,
  charger: 0.7,
  scarab: 0.68,
  spitter: 0.68,
  matriarch: 0.6,
};

/** The 3D view has no bespoke models for the newer bugs: borrow the nearest look. */
const RIG_FALLBACK: Partial<Record<EnemyArchetype, EnemyArchetype>> = { swarmling: "mite", brood: "scarab", burrower: "mite", sniper: "spitter" };

export function createEnemyRig(kindIn: EnemyArchetype, _assets?: LabAssetManager): EnemyRig {
  const kind = RIG_FALLBACK[kindIn] ?? kindIn;
  const rig: Omit<EnemyRig, "scale"> =
    kind === "mite" ? buildMite()
    : kind === "charger" ? buildCharger()
    : kind === "scarab" ? buildScarab()
    : kind === "spitter" ? buildSpitter()
    : buildMatriarch();
  const k = VIS_SCALE[kind] ?? 0.7;
  const out = rig as EnemyRig;
  out.scale = k;
  out.bodyGroup.scale.setScalar(k);
  out.bodyGroup.position.y = out.baseY * k;
  for (const child of out.root.children) if (child.userData.isShadow) child.scale.setScalar(k);
  if (out.shieldMesh) {
    out.shieldMesh.scale.setScalar(k);
    out.shieldMesh.position.y *= k;
  }
  out.barY = out.barY * k + 0.25;
  out.barWidth = Math.max(0.9, out.barWidth * k);
  addInk(out.root);
  return out;
}

/** Mite: small rust-orange tick, the swarm fodder. Sim radius 0.85. */
function buildMite(): Omit<EnemyRig, "scale"> {
  const root = new THREE.Group();
  const baseY = 0.42;
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = baseY;
  root.add(createContactShadow(1.0, 0.5), bodyGroup);

  const shell = chitin("#EE7A33");
  const body = ellipsoid(bodyGroup, shell, [-0.05, 0.08, 0], [0.55, 0.34, 0.47]);
  ellipsoid(bodyGroup, MAT_UNDERSIDE, [-0.05, -0.04, 0], [0.5, 0.2, 0.42]);
  // dorsal ridge plates
  for (let i = 0; i < 3; i++) {
    ellipsoid(bodyGroup, MAT_UNDERSIDE, [0.18 - i * 0.24, 0.34 - Math.abs(i - 1) * 0.04, 0], [0.07, 0.05, 0.3 - Math.abs(i - 1) * 0.05], GEO_SPHERE_LO);
  }
  // head + glowing eyes + mandibles
  ellipsoid(bodyGroup, MAT_UNDERSIDE, [0.46, 0.02, 0], [0.2, 0.17, 0.22]);
  const eyeGlow = MAT_ENEMY_EYE.clone();
  for (const s of [-1, 1]) {
    ellipsoid(bodyGroup, eyeGlow, [0.6, 0.1, s * 0.1], [0.055, 0.055, 0.055], GEO_SPHERE_LO);
    const m = bone(bodyGroup, new THREE.Vector3(0.58, -0.04, s * 0.1), new THREE.Vector3(0.82, -0.08, s * 0.02), 0.035, MAT_BRASS, GEO_TAPER);
    m.castShadow = false;
  }

  const legs = insectLegs(bodyGroup, {
    front: 0.22,
    back: -0.28,
    halfWidth: 0.32,
    hipY: 0.0,
    footY: -baseY,
    reach: 0.72,
    rise: 0.24,
    upperR: 0.045,
    lowerR: 0.03,
    swing: 0.42,
    lift: 0.4,
    mat: MAT_LEG_DARK,
    jointMat: MAT_JOINT,
    tarsus: 0.14,
  });
  return { root, bodyGroup, bodyMesh: body, paint: "#EE7A33", baseY, barY: 1.35, barWidth: 1.0, legs, glowMats: [eyeGlow] };
}

/** Charger: crimson rhino beetle with a glowing horn. Sim radius 1.05. */
function buildCharger(): Omit<EnemyRig, "scale"> {
  const root = new THREE.Group();
  const baseY = 0.62;
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = baseY;
  root.add(createContactShadow(1.35, 0.55), bodyGroup);

  const shell = chitin("#E0384A");
  // split elytra over a dark underside
  let body: THREE.Mesh | null = null;
  for (const s of [-1, 1]) {
    const e = ellipsoid(bodyGroup, shell, [-0.28, 0.14, s * 0.24], [0.78, 0.42, 0.34]);
    e.rotation.x = s * 0.12;
    if (!body) body = e;
  }
  ellipsoid(bodyGroup, MAT_UNDERSIDE, [-0.2, -0.04, 0], [0.82, 0.3, 0.52]);
  // pronotum shield + head
  ellipsoid(bodyGroup, shell, [0.42, 0.14, 0], [0.42, 0.38, 0.52]);
  ellipsoid(bodyGroup, MAT_UNDERSIDE, [0.78, 0.0, 0], [0.24, 0.22, 0.28]);

  // the horn: two tapered segments sweeping forward and up
  const hornMat = glow("#FFD15A", 0.9, "#FFE08A");
  bone(bodyGroup, new THREE.Vector3(0.82, 0.06, 0), new THREE.Vector3(1.28, 0.32, 0), 0.13, hornMat, GEO_TAPER);
  bone(bodyGroup, new THREE.Vector3(1.26, 0.31, 0), new THREE.Vector3(1.48, 0.7, 0), 0.075, hornMat, GEO_TAPER);
  // a smaller back horn on the pronotum
  bone(bodyGroup, new THREE.Vector3(0.45, 0.48, 0), new THREE.Vector3(0.78, 0.66, 0), 0.06, MAT_UNDERSIDE, GEO_TAPER);

  const eyeGlow = MAT_ENEMY_EYE.clone();
  for (const s of [-1, 1]) {
    ellipsoid(bodyGroup, eyeGlow, [0.9, 0.08, s * 0.2], [0.06, 0.06, 0.06], GEO_SPHERE_LO);
    // rear thrusters, amber when charging
    const pipe = mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.32, 14, 1, true), MAT_GUNMETAL);
    pipe.rotation.z = Math.PI / 2;
    pipe.position.set(-1.0, 0.18, s * 0.26);
    bodyGroup.add(pipe);
  }
  const thrustGlow = glow("#F2B64B", 1.0);
  for (const s of [-1, 1]) {
    const disc = noInk(mesh(new THREE.CircleGeometry(0.1, 14), thrustGlow, false));
    disc.rotation.y = -Math.PI / 2;
    disc.position.set(-1.16, 0.18, s * 0.26);
    bodyGroup.add(disc);
  }

  const legs = insectLegs(bodyGroup, {
    front: 0.38,
    back: -0.55,
    halfWidth: 0.38,
    hipY: -0.05,
    footY: -baseY,
    reach: 1.0,
    rise: 0.34,
    upperR: 0.07,
    lowerR: 0.045,
    swing: 0.38,
    lift: 0.32,
    mat: MAT_LEG_DARK,
    jointMat: MAT_JOINT,
    tarsus: 0.2,
  });

  const teleGeo = new THREE.PlaneGeometry(14.5, 0.62);
  teleGeo.rotateX(-Math.PI / 2);
  teleGeo.translate(7.25, 0.08, 0);
  const telegraphMesh = new THREE.Mesh(
    teleGeo,
    new THREE.MeshBasicMaterial({ color: "#F0454F", transparent: true, opacity: 0.44, side: THREE.DoubleSide, depthWrite: false })
  );
  telegraphMesh.visible = false;
  root.add(telegraphMesh);

  return { root, bodyGroup, bodyMesh: body!, paint: "#E0384A", baseY, barY: 1.85, barWidth: 1.3, legs, telegraphMesh, glowMats: [hornMat, thrustGlow] };
}

/** Scarab: armoured steel-blue dome behind a frontal energy shield. Sim radius 1.2. */
function buildScarab(): Omit<EnemyRig, "scale"> {
  const root = new THREE.Group();
  const baseY = 0.6;
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = baseY;
  root.add(createContactShadow(1.55, 0.6), bodyGroup);

  const shell = chitin("#4F86E8");
  const body = ellipsoid(bodyGroup, shell, [-0.15, 0.18, 0], [0.92, 0.6, 0.82]);
  ellipsoid(bodyGroup, MAT_UNDERSIDE, [-0.1, -0.02, 0], [0.9, 0.28, 0.78]);
  // elytra seam + brass trim ring
  const seam = mesh(new THREE.TorusGeometry(0.62, 0.025, 6, 40, Math.PI), MAT_UNDERSIDE, false);
  seam.scale.set(1.42, 1, 1);
  seam.position.set(-0.15, 0.18, 0);
  bodyGroup.add(seam);
  band(bodyGroup, 0.74, 0.04, [0.5, 0.1, 0], MAT_BRASS);
  // head with a brass shield emitter
  ellipsoid(bodyGroup, MAT_UNDERSIDE, [0.78, 0.04, 0], [0.3, 0.26, 0.44]);
  const emitterGlow = glow("#86A7D6", 2.2, "#C9DAF2");
  const emitter = mesh(new THREE.CylinderGeometry(0.1, 0.16, 0.26, 14), MAT_BRASS);
  emitter.position.set(0.72, 0.36, 0);
  const lamp = mesh(new THREE.SphereGeometry(0.1, 14, 10), emitterGlow, false);
  lamp.position.set(0.72, 0.52, 0);
  bodyGroup.add(emitter, lamp);
  const eyeGlow = MAT_ENEMY_EYE.clone();
  for (const s of [-1, 1]) {
    ellipsoid(bodyGroup, eyeGlow, [1.0, 0.08, s * 0.22], [0.06, 0.06, 0.06], GEO_SPHERE_LO);
    // shield arms out to the rails
    bone(bodyGroup, new THREE.Vector3(0.55, 0.15, s * 0.5), new THREE.Vector3(1.1, 0.25, s * 1.12), 0.05, MAT_GUNMETAL);
  }

  const legs = insectLegs(bodyGroup, {
    front: 0.4,
    back: -0.62,
    halfWidth: 0.55,
    hipY: -0.05,
    footY: -baseY,
    reach: 1.05,
    rise: 0.32,
    upperR: 0.075,
    lowerR: 0.05,
    swing: 0.26,
    lift: 0.24,
    mat: MAT_LEG_DARK,
    jointMat: MAT_JOINT,
    tarsus: 0.2,
  });

  // frontal energy shield (+X) with a bright brass-and-light frame so the arc reads
  const shieldGeo = new THREE.CylinderGeometry(1.62, 1.62, 1.55, 28, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
  shieldGeo.rotateY(Math.PI / 2);
  const shieldMesh = new THREE.Mesh(shieldGeo, createEnergyShieldMaterial("#86A7D6", 0.85));
  shieldMesh.position.y = 0.98;
  const frameMat = glow("#86A7D6", 2.0, "#C9DAF2");
  for (const yOff of [-0.775, 0.775]) {
    const arcHolder = new THREE.Group();
    arcHolder.rotation.y = -Math.PI * 0.42;
    const arc = mesh(new THREE.TorusGeometry(1.62, 0.03, 6, 40, Math.PI * 0.84), frameMat, false);
    arc.rotation.x = -Math.PI / 2;
    arcHolder.add(arc);
    arcHolder.position.y = yOff;
    shieldMesh.add(arcHolder);
  }
  for (const s of [-1, 1]) {
    const a = s * Math.PI * 0.42;
    const rail = mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.6, 8), MAT_BRASS);
    rail.position.set(Math.cos(a) * 1.62, 0, Math.sin(a) * 1.62);
    shieldMesh.add(rail);
  }
  root.add(shieldMesh);

  return { root, bodyGroup, bodyMesh: body, paint: "#4F86E8", baseY, barY: 2.2, barWidth: 1.5, shieldMesh, legs, glowMats: [eyeGlow] };
}

/** Spitter: olive gunner with a glowing acid sac raised over its back. Sim radius 0.95. */
function buildSpitter(): Omit<EnemyRig, "scale"> {
  const root = new THREE.Group();
  const baseY = 0.62;
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = baseY;
  root.add(createContactShadow(1.2, 0.5), bodyGroup);

  const shell = chitin("#7DB83A");
  const body = ellipsoid(bodyGroup, shell, [0.12, 0.08, 0], [0.5, 0.4, 0.44]);
  ellipsoid(bodyGroup, MAT_UNDERSIDE, [0.15, -0.06, 0], [0.46, 0.24, 0.4]);
  ellipsoid(bodyGroup, MAT_UNDERSIDE, [0.55, 0.06, 0], [0.2, 0.2, 0.24]);

  // abdomen sac tilted up like a bombardier
  const abdomen = new THREE.Group();
  abdomen.position.set(-0.25, 0.2, 0);
  abdomen.rotation.z = 0.45;
  bodyGroup.add(abdomen);
  const sacMat = toon("#C8F58A", "#A3E36A", 0.9);
  ellipsoid(abdomen, sacMat, [-0.5, 0, 0], [0.58, 0.44, 0.44]);
  for (let i = 0; i < 3; i++) band(abdomen, 0.42 - i * 0.07, 0.03, [-0.18 - i * 0.3, 0, 0], shell);

  // mortar barrel (the weapon group recoils on fire)
  const weapon = new THREE.Group();
  weapon.position.set(0.38, 0.32, 0);
  weapon.rotation.z = 0.35;
  const barrel = mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.6, 14), MAT_GUNMETAL);
  barrel.rotation.z = -Math.PI / 2;
  barrel.position.x = 0.3;
  const muzzle = mesh(new THREE.TorusGeometry(0.13, 0.04, 8, 18), MAT_BRASS, false);
  muzzle.rotation.y = Math.PI / 2;
  muzzle.position.x = 0.6;
  const muzzleGlow = glow("#A3E36A", 1.4);
  const plug = noInk(mesh(new THREE.CircleGeometry(0.1, 14), muzzleGlow, false));
  plug.rotation.y = Math.PI / 2;
  plug.position.x = 0.61;
  weapon.add(barrel, muzzle, plug);
  bodyGroup.add(weapon);

  const eyeGlow = MAT_ENEMY_EYE.clone();
  for (const s of [-1, 1]) ellipsoid(bodyGroup, eyeGlow, [0.7, 0.12, s * 0.12], [0.05, 0.05, 0.05], GEO_SPHERE_LO);

  const legs = insectLegs(bodyGroup, {
    front: 0.38,
    back: -0.12,
    halfWidth: 0.3,
    hipY: -0.05,
    footY: -baseY,
    reach: 0.95,
    rise: 0.36,
    upperR: 0.055,
    lowerR: 0.036,
    swing: 0.34,
    lift: 0.3,
    mat: MAT_LEG_DARK,
    jointMat: MAT_JOINT,
    tarsus: 0.18,
  });

  return { root, bodyGroup, bodyMesh: body, paint: "#7DB83A", baseY, barY: 1.9, barWidth: 1.15, abdomen, weapon, legs, glowMats: [eyeGlow, muzzleGlow] };
}

/** MATRIARCH-08: obsidian spider-mother with eight planted legs and an overheating vent. */
function buildMatriarch(): Omit<EnemyRig, "scale"> {
  const root = new THREE.Group();
  const baseY = 1.7;
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = baseY;
  root.add(createContactShadow(3.6, 0.65), bodyGroup);

  const shell = chitin("#4A2A57");
  const accent = glow("#FF4D5C", 1.2, "#FF6B77");

  // cephalothorax
  const body = ellipsoid(bodyGroup, shell, [0.7, 0.05, 0], [1.25, 0.72, 1.12]);
  ellipsoid(bodyGroup, MAT_UNDERSIDE, [0.7, -0.25, 0], [1.1, 0.4, 1.0]);
  // abdomen: big, raised, with crimson markings
  const ab = { x: -1.55, y: 0.45, rx: 1.75, ry: 1.35, rz: 1.5 };
  ellipsoid(bodyGroup, shell, [ab.x, ab.y, 0], [ab.rx, ab.ry, ab.rz]);
  ellipsoid(bodyGroup, MAT_UNDERSIDE, [-0.55, 0.05, 0], [0.45, 0.45, 0.55]);
  // markings sit exactly on the abdomen surface
  const topAt = (x: number) => ab.y + ab.ry * Math.sqrt(Math.max(0, 1 - ((x - ab.x) / ab.rx) ** 2));
  const sideAt = (x: number, y: number) =>
    ab.rz * Math.sqrt(Math.max(0, 1 - ((x - ab.x) / ab.rx) ** 2 - ((y - ab.y) / ab.ry) ** 2));
  for (let i = 0; i < 3; i++) {
    const x = -0.95 - i * 0.55;
    const mark = ellipsoid(bodyGroup, accent, [x, topAt(x) - 0.015, 0], [0.22 - i * 0.03, 0.06, 0.5 - i * 0.1], GEO_SPHERE_LO);
    mark.castShadow = false;
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const x = -1.2 - i * 0.7;
      const y = 1.05;
      const mark = ellipsoid(bodyGroup, accent, [x, y, s * (sideAt(x, y) - 0.01)], [0.3, 0.05, 0.1], GEO_SPHERE_LO);
      mark.rotation.x = s * 0.75;
      mark.castShadow = false;
    }
  }

  // eye cluster: two big, six small
  const eyeGlow = MAT_ENEMY_EYE.clone();
  for (const s of [-1, 1]) {
    ellipsoid(bodyGroup, eyeGlow, [1.82, 0.32, s * 0.22], [0.15, 0.15, 0.15], GEO_SPHERE_LO);
    ellipsoid(bodyGroup, eyeGlow, [1.7, 0.5, s * 0.5], [0.09, 0.09, 0.09], GEO_SPHERE_LO);
    ellipsoid(bodyGroup, eyeGlow, [1.55, 0.62, s * 0.18], [0.08, 0.08, 0.08], GEO_SPHERE_LO);
    ellipsoid(bodyGroup, eyeGlow, [1.78, 0.12, s * 0.48], [0.07, 0.07, 0.07], GEO_SPHERE_LO);
    // chelicerae + fangs
    bone(bodyGroup, new THREE.Vector3(1.75, -0.1, s * 0.3), new THREE.Vector3(2.1, -0.45, s * 0.26), 0.16, shell, GEO_TAPER);
    bone(bodyGroup, new THREE.Vector3(2.1, -0.45, s * 0.26), new THREE.Vector3(2.15, -0.85, s * 0.12), 0.07, MAT_BRASS, GEO_TAPER);
    // pedipalps
    bone(bodyGroup, new THREE.Vector3(1.6, -0.1, s * 0.6), new THREE.Vector3(2.3, 0.05, s * 0.85), 0.07, MAT_LEG_DARK, GEO_TAPER);
  }

  // overheat vent: a glowing core inside brass cooling fins at the tail
  const ventMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.62, 20, 16),
    toon("#5A2A30", "#F2B64B", 0.28)
  );
  ventMesh.position.set(-3.15, 0.55, 0);
  bodyGroup.add(ventMesh);
  for (let r = 0; r < 3; r++) {
    band(bodyGroup, 0.9 - r * 0.16, 0.06, [-2.75 - r * 0.22, 0.55, 0], MAT_BRASS);
  }
  const ventLight = new THREE.PointLight("#F2B64B", 0, 9);
  ventLight.position.set(-3.4, 0.55, 0);
  bodyGroup.add(ventLight);

  // eight legs: high knees, feet planted wide on the agar
  const legs: JointRig[] = [];
  const legAngles = [0.6, 1.15, 1.75, 2.35];
  for (const side of [-1, 1]) {
    legAngles.forEach((ang, i) => {
      const dirX = Math.cos(ang);
      const dirZ = Math.sin(ang) * side;
      legs.push(
        buildLeg(bodyGroup, {
          x: 0.7 + dirX * 0.75,
          y: 0.0,
          z: dirZ * 0.75,
          dirX,
          dirZ,
          reach: 3.3 - Math.abs(i - 1.5) * 0.3,
          rise: 1.35,
          footY: -baseY,
          upperR: 0.15,
          lowerR: 0.1,
          phase: (i % 2 === 0) === (side > 0) ? 0 : Math.PI,
          swing: 0.2,
          lift: 0.2,
          mat: shell,
          jointMat: MAT_BRASS,
          tarsus: 0.45,
        })
      );
    });
  }

  // attack telegraphs + beam (kept identical in size to the sim's hit areas)
  const beamGroup = new THREE.Group();
  const beamMat = new THREE.MeshBasicMaterial({ color: "#F0454F", transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
  const beamCoreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#FFF3D8").multiplyScalar(3) });
  const beamGeo = new THREE.CylinderGeometry(0.82, 0.82, 44, 16);
  beamGeo.rotateZ(Math.PI / 2);
  const coreGeo = new THREE.CylinderGeometry(0.16, 0.16, 44, 10);
  coreGeo.rotateZ(Math.PI / 2);
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  const beamCore = noInk(new THREE.Mesh(coreGeo, beamCoreMat));
  beamMesh.position.y = 1.15;
  beamCore.position.y = 1.15;
  beamGroup.add(beamMesh, beamCore);
  beamGroup.visible = false;

  const teleGeo = new THREE.PlaneGeometry(44, 1.9);
  teleGeo.rotateX(-Math.PI / 2);
  const telegraphMesh = new THREE.Mesh(
    teleGeo,
    new THREE.MeshBasicMaterial({ color: "#F2B64B", transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false })
  );
  telegraphMesh.position.y = 0.09;
  telegraphMesh.visible = false;

  const radialTelegraph = new THREE.Mesh(
    new THREE.RingGeometry(2.25, 2.6, 64),
    new THREE.MeshBasicMaterial({ color: "#F0454F", transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false })
  );
  radialTelegraph.rotation.x = -Math.PI / 2;
  radialTelegraph.position.y = 0.12;
  radialTelegraph.visible = false;
  const acidTelegraph = new THREE.Mesh(
    new THREE.RingGeometry(2.8, 3.05, 64),
    new THREE.MeshBasicMaterial({ color: "#A3E36A", transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false })
  );
  acidTelegraph.rotation.x = -Math.PI / 2;
  acidTelegraph.position.y = 0.12;
  acidTelegraph.visible = false;

  root.add(beamGroup, telegraphMesh, radialTelegraph, acidTelegraph);
  return {
    root,
    bodyGroup,
    bodyMesh: body,
    paint: "#4A2A57",
    baseY,
    barY: 5.2,
    barWidth: 4,
    ventMesh,
    legs,
    beamGroup,
    telegraphMesh,
    radialTelegraph,
    acidTelegraph,
    ventLight,
    glowMats: [eyeGlow, accent],
  };
}
