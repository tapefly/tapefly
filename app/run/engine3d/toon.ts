import * as THREE from "three";

/*
 * Toon toolkit for the battle scene: a shared 3-band cel ramp and an
 * inverted-hull ink outline whose width stays roughly constant on screen.
 */

export const INK = "#0B1C20";

let ramp: THREE.DataTexture | null = null;

/** Three hard light bands: shadow, mid, lit. */
export function toonRamp(): THREE.DataTexture {
  if (ramp) return ramp;
  const data = new Uint8Array([92, 92, 92, 255, 170, 170, 170, 255, 255, 255, 255, 255]);
  ramp = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  ramp.minFilter = THREE.NearestFilter;
  ramp.magFilter = THREE.NearestFilter;
  ramp.generateMipmaps = false;
  ramp.needsUpdate = true;
  return ramp;
}

export function toon(color: string, emissive?: string, emissiveIntensity = 0): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color,
    gradientMap: toonRamp(),
    emissive: emissive ?? "#000000",
    emissiveIntensity: emissive ? emissiveIntensity : 0,
  });
}

let inkMat: THREE.ShaderMaterial | null = null;

/** Back-face hull pushed out along view-space normals; width scales with depth so it reads as ~2-3px. */
export function inkMaterial(): THREE.ShaderMaterial {
  if (inkMat) return inkMat;
  inkMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uColor: { value: new THREE.Color(INK) },
      uWidth: { value: 0.0024 },
    },
    vertexShader: /* glsl */ `
      uniform float uWidth;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        mv.xyz += n * uWidth * max(1.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      void main() { gl_FragColor = vec4(uColor, 1.0); }
    `,
  });
  return inkMat;
}

/** Mark an object (and its whole subtree) as not getting outlines. */
export function noInk<T extends THREE.Object3D>(obj: T): T {
  obj.userData.noInk = true;
  return obj;
}

/** Add ink outlines to every solid mesh under `root` (skips flagged subtrees and existing hulls). */
export function addInk(root: THREE.Object3D) {
  const targets: THREE.Mesh[] = [];
  const walk = (o: THREE.Object3D) => {
    if (o.userData.noInk || o.userData.isInk) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as unknown as THREE.InstancedMesh).isInstancedMesh) {
      const mat = m.material as THREE.Material;
      if (!mat.transparent && !m.children.some((c) => c.userData.isInk)) targets.push(m);
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
  for (const m of targets) {
    const hull = new THREE.Mesh(m.geometry, inkMaterial());
    hull.userData.isInk = true;
    hull.castShadow = false;
    hull.receiveShadow = false;
    hull.raycast = () => {};
    m.add(hull);
  }
}
