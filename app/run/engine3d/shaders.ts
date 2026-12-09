import * as THREE from "three";

/**
 * Translucent microscope agar dish shader:
 * - Deep sea-glass teal base (#06191E) matching TapeFly DESIGN.md
 * - Subtle optical caustics & polar specimen reticle
 * - Concentric measurement rings + crisp 1px-feeling hairline calibration ticks
 */
export function createAgarDishMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uRadius: { value: 19.5 },
      uColorBench: { value: new THREE.Color("#09242B") },
      uColorSlide: { value: new THREE.Color("#244C52") },
      uColorWire: { value: new THREE.Color("#416E70") },
      uColorAgar: { value: new THREE.Color("#F2B64B") },
      uHitPulse: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vPos = worldPos.xz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uRadius;
      uniform vec3 uColorBench;
      uniform vec3 uColorSlide;
      uniform vec3 uColorWire;
      uniform vec3 uColorAgar;
      uniform float uHitPulse;
      varying vec2 vPos;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        float r = length(vPos);
        float normR = r / uRadius;
        if (normR > 1.0) discard;

        // Toon agar: three flat light bands from the condenser lamp, no gradients.
        float light = 1.0 - smoothstep(0.0, 0.95, normR);
        // gently wobble the band edges so they read as liquid agar, not CAD circles
        float wob = (noise(vPos * 0.35 + uTime * 0.05) - 0.5) * 0.06;
        float l = light + wob;
        vec3 base = uColorBench * 1.35;
        base = mix(base, uColorSlide * 1.25, step(0.18, l));
        base = mix(base, uColorSlide * 1.6 + vec3(0.03, 0.05, 0.04), step(0.55, l));

        // big soft cel "caustic" blobs drifting slowly
        float c = noise(vPos * 0.22 + vec2(uTime * 0.06, -uTime * 0.04));
        base += vec3(0.04, 0.07, 0.06) * step(0.68, c) * (1.0 - normR);

        // quiet grid, crisp rings and axes (scale reference only)
        vec2 grid = abs(fract(vPos / 2.5 - 0.5) - 0.5) / fwidth(vPos / 2.5);
        float gridLine = 1.0 - min(min(grid.x, grid.y), 1.0);
        base = mix(base, uColorWire * 1.3, gridLine * 0.12);
        float ringDist = abs(fract(r / 4.875) - 0.5) * 4.875;
        float ring = 1.0 - smoothstep(0.03, 0.07, ringDist);
        base = mix(base, uColorWire * 1.8, ring * 0.3);

        // microbe colonies: flat cream dots with an ink rim, like a cartoon petri dish
        vec2 cell = floor(vPos / 3.0);
        vec2 f = fract(vPos / 3.0) - 0.5;
        float h = hash(cell);
        vec2 off = vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5;
        float d = length(f - off * 0.5) * 3.0;
        float rad = 0.12 + h * 0.22;
        float has = step(0.72, h) * step(normR, 0.92);
        float dotFill = 1.0 - smoothstep(rad - 0.03, rad, d);
        float dotRim = (1.0 - smoothstep(rad + 0.02, rad + 0.06, d)) - dotFill;
        base = mix(base, vec3(0.05, 0.11, 0.12), dotRim * has * 0.7);
        base = mix(base, vec3(0.55, 0.62, 0.42), dotFill * has * 0.5);

        // dish edge: inked line then a lit meniscus band
        float edgeInk = smoothstep(0.955, 0.965, normR) * (1.0 - smoothstep(0.975, 0.985, normR));
        base = mix(base, vec3(0.75, 0.92, 0.88), smoothstep(0.985, 0.995, normR) * 0.6);
        base = mix(base, vec3(0.04, 0.1, 0.11), edgeInk * 0.8);

        // crimson flash at the rim on heavy impact
        base += vec3(0.94, 0.27, 0.31) * uHitPulse * 0.12 * smoothstep(0.9, 1.0, normR);

        gl_FragColor = vec4(base, 1.0);
      }
    `,
  });
}

/**
 * Fresnel hex energy shield shader used for directional Scarab shields and player Nano-Shields.
 */
export function createEnergyShieldMaterial(hexColor: string, opacity = 0.58): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(hexColor) },
      uOpacity: { value: opacity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec2 vUv;

      void main() {
        float fresnel = pow(1.0 - abs(dot(vNormal, vViewDir)), 2.2);
        float scan = 0.72 + 0.28 * sin(vUv.y * 28.0 - uTime * 6.0);
        float edge = smoothstep(0.0, 0.15, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
        float alpha = clamp((fresnel * 0.9 + 0.28) * scan * uOpacity * (0.4 + 0.6 * edge), 0.0, 1.0);
        gl_FragColor = vec4(uColor * (1.1 + fresnel * 0.8), alpha);
      }
    `,
  });
}

/**
 * Post-processing Microscope Optics ShaderPass:
 * Subtle macro lens vignette, radial chromatic micro-aberration on hit trauma, and clinical tone crispness.
 */
export const MicroscopeOpticsShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTrauma: { value: 0.0 },
    uOverclock: { value: 0.0 },
    uLowHp: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTrauma;
    uniform float uOverclock;
    uniform float uLowHp;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - 0.5;
      float dist = length(centered);
      // Slight chromatic aberration scaled by impact trauma
      float shift = uTrauma * 0.0045 * dist;
      float r = texture2D(tDiffuse, vUv + centered * shift).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - centered * shift).b;
      vec3 col = vec3(r, g, b);

      // Microscope optical barrel vignette (gentle: the corners must stay readable)
      float vig = smoothstep(0.92, 0.34, dist);
      col *= mix(0.86, 1.0, vig);

      // Subtle amber rim tint during Overclock (Q)
      col += vec3(0.95, 0.71, 0.29) * uOverclock * smoothstep(0.32, 0.78, dist) * 0.18;

      // Subtle crimson warning edge on critical HP
      col += vec3(0.94, 0.27, 0.31) * uLowHp * smoothstep(0.36, 0.75, dist) * 0.24;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};
