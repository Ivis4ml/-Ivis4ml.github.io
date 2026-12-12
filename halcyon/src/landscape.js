// Five coastlines outside the window, built procedurally at load time:
// Amalfi, Santorini, Big Sur, Kamakura and the Outer Hebrides. Each location supplies a height field,
// a material palette, scatter rules for buildings / trees, and a few signature landmarks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeNoise2, rng, clamp, lerp, smooth, GLSL_NOISE, DEG } from './util.js';

const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };
// raise an island/stack only where its footprint is significant (never lifts the open sea floor)
const isle = (h, g, top, off) => Math.max(h, top - off - 500 * (1 - smooth(0.0, 0.25, g)));
const gauss = (x, z, cx, cz, rx, rz) => Math.exp(-(((x - cx) / rx) ** 2) - (((z - cz) / rz) ** 2));
const C = (hex) => new THREE.Color(hex);
const mixC = (a, b, t) => a.clone().lerp(b, clamp(t, 0, 1));

// ---------------------------------------------------------------- locations
export const LOCATIONS = {
  amalfi: {
    name: 'Amalfi', sub: 'Costiera Amalfitana · Campania', lat: 40.63, facing: 200, seed: 3,
    weather: 'clear', cloud: 0.22, haze: 0.35, fog: 0.000022, wind: 0.3, swell: 0.55, aurora: false,
    deep: [0.006, 0.04, 0.11], shallow: [0.05, 0.42, 0.5], scatter: [0.03, 0.25, 0.3], clarity: 5.0,
    birds: 'gulls', ambience: 'amalfi', season: 200,
  },
  santorini: {
    name: 'Santorini', sub: 'Οία · Κυκλάδες', lat: 36.46, facing: 265, seed: 8,
    weather: 'clear', cloud: 0.08, haze: 0.28, fog: 0.000016, wind: 0.55, swell: 0.4, aurora: false,
    deep: [0.004, 0.03, 0.12], shallow: [0.05, 0.35, 0.55], scatter: [0.02, 0.2, 0.35], clarity: 7.0,
    birds: 'gulls', ambience: 'santorini', season: 205,
  },
  bigsur: {
    name: 'Big Sur', sub: 'Pacific Coast · California', lat: 36.27, facing: 255, seed: 21,
    weather: 'cloudy', cloud: 0.25, haze: 0.45, fog: 0.00003, wind: 0.6, swell: 1.25, aurora: false,
    deep: [0.006, 0.035, 0.07], shallow: [0.05, 0.3, 0.3], scatter: [0.04, 0.25, 0.22], clarity: 3.0,
    birds: 'pelicans', ambience: 'bigsur', season: 230,
  },
  kamakura: {
    name: 'Kamakura', sub: '由比ヶ浜 · 相模湾', lat: 35.31, facing: 185, seed: 14,
    weather: 'clear', cloud: 0.32, haze: 0.45, fog: 0.000014, wind: 0.35, swell: 0.6, aurora: false,
    deep: [0.008, 0.045, 0.08], shallow: [0.07, 0.36, 0.38], scatter: [0.04, 0.26, 0.24], clarity: 3.5,
    birds: 'kites', ambience: 'kamakura', season: 120,
  },
  hebrides: {
    name: 'Hebrides', sub: 'Tràigh Losgaintir · Na h-Eileanan Siar', lat: 57.86, facing: 275, seed: 31,
    weather: 'cloudy', cloud: 0.55, haze: 0.3, fog: 0.000018, wind: 0.85, swell: 0.9, aurora: true,
    deep: [0.006, 0.035, 0.08], shallow: [0.12, 0.62, 0.6], scatter: [0.06, 0.35, 0.32], clarity: 9.0,
    birds: 'oystercatchers', ambience: 'hebrides', season: 255,
  },
};

// ---------------------------------------------------------------- height fields
// Every location is framed for a window that looks down -z with roughly ±35° of view: the house sits
// low enough (15–110 m) for the near sea to show, and the big land masses rise on the flanks of the view.
const flank = (x, d, x0 = 250, x1 = 1200, d0 = 700, d1 = 2500) => clamp(smooth(x0, x1, Math.abs(x)) + smooth(d0, d1, d), 0, 1);

function makeField(id) {
  const loc = LOCATIONS[id];
  const N = makeNoise2(loc.seed), M = makeNoise2(loc.seed + 100);
  if (id === 'amalfi') {
    const coast = (x) => -80 + (x < 0 ? 2.1 * Math.min(0, x + 220) : -1.35 * Math.max(0, x - 200)) + 40 * N(x / 520, 1.3) * smooth(60, 400, Math.abs(x)) + 30 * N(x / 160, 7.1) * smooth(30, 200, Math.abs(x));
    const f = (x, z) => {
      const d = z - coast(x);
      if (d < 0) return Math.max(-75, d * 0.35 + N(x / 60, z / 60) * 3);
      const cliff = 52 * smooth(0, 22, d);
      const mount = 1150 * (1 - Math.exp(-d / 750)) * flank(x, d) * (0.62 + 0.55 * N.ridge(x / 1100, z / 1100, 5));
      const gully = (-70 * Math.exp(-(((x + 700) / 70) ** 2)) - 50 * Math.exp(-(((x - 650) / 60) ** 2))) * smooth(0, 300, d);
      const rough = N.fbm(x / 80, z / 80, 4) * 16 * smooth(0, 50, d);
      return cliff + d * 0.11 + mount + gully + rough;
    };
    const islands = (x, z) => 70 * gauss(x, z, -1900, -5200, 90, 140) + 45 * gauss(x, z, -1750, -5050, 60, 60) - 60;
    return { coast, h: (x, z) => Math.max(f(x, z), islands(x, z)), N };
  }
  if (id === 'santorini') {
    const cx = 0, cz = -4300;
    const rim0 = (th) => 4150 + 260 * N(th * 2.2, 3.3) + 120 * N(th * 7, 1.1);
    const adj = 4262 - rim0(0);
    const rim = (th) => rim0(th) + adj * Math.exp(-((th / 0.3) ** 2));
    const f = (x, z) => {
      const dx = x - cx, dz = z - cz, rr = Math.hypot(dx, dz), th = Math.atan2(dx, dz);
      const Rc = rim(th);
      const t = rr - Rc;
      const gapA = Math.exp(-(((th - 1.95) / 0.28) ** 2)), gapB = Math.exp(-(((Math.abs(th) - 2.75) / 0.09) ** 2));
      const land = 1 - Math.max(gapA, gapB);
      let h;
      if (t < 0) h = Math.max(-320, t * 0.6);
      else {
        const top = (260 + 80 * N(th * 3, 9.1)) * land;
        h = top * smooth(0, 75, t) * (1 - smooth(500, 3800, t)) - 40 * smooth(2500, 4200, t);
        h += N.fbm(x / 70, z / 70, 4) * 10 * smooth(0, 40, t) * land;
        h = lerp(Math.max(-320, -t * 0.3 - 20), h, land);
      }
      h = isle(h, gauss(x, z, 350, -4400, 900, 650), 135 * gauss(x, z, 350, -4400, 900, 650) * (0.65 + 0.6 * N.fbm(x / 300, z / 300, 4)), 45);
      h = isle(h, gauss(x, z, -1100, -5200, 420, 330), 95 * gauss(x, z, -1100, -5200, 420, 330), 30);
      return h;
    };
    return { h: f, N, rim, cx, cz };
  }
  if (id === 'bigsur') {
    const coast = (x) => -95 + (x < 0 ? 1.9 * Math.min(0, x + 200) : -0.9 * Math.max(0, x - 250)) + (120 * N(x / 650, 2.1) + 50 * N(x / 190, 5.5)) * smooth(80, 500, Math.abs(x)) + 22 * N(x / 60, 1.7);
    const road = (x) => coast(x) + 70 + 20 * N(x / 400, 8.8);
    const hills = (x, z, d) => 1250 * (1 - Math.exp(-Math.max(0, d - 30) / 1500)) * flank(x, d, 200, 1100, 600, 2600) * (0.55 + 0.7 * N.ridge(x / 1500, z / 1500, 5));
    const f = (x, z) => {
      const d = z - coast(x);
      let h;
      if (d < 0) h = Math.max(-90, d * 0.5 + N(x / 50, z / 50) * 4);
      else {
        const cliff = (52 + 22 * N(x / 300, 3.3)) * smooth(0, 14, d);
        const canyon = (95 * Math.exp(-(((x + 430) / 48) ** 2)) + 70 * Math.exp(-(((x - 900) / 60) ** 2))) * smooth(5, 400, d);
        h = cliff + d * 0.1 + hills(x, z, d) - canyon + N.fbm(x / 70, z / 70, 4) * 14 * smooth(0, 30, d);
        const rd = Math.abs(z - road(x));
        const rz = road(x);
        const roadH = 52 * smooth(0, 14, rz - coast(x)) + (rz - coast(x)) * 0.1 + hills(x, rz, rz - coast(x));
        h = lerp(h, Math.max(roadH, 40), Math.exp(-((rd / 9) ** 2)) * (1 - Math.exp(-(((x + 430) / 48) ** 2))) * smooth(120, 300, Math.abs(x)));
      }
      h = isle(h, gauss(x, z, 1150, -2600, 160, 140), 115 * gauss(x, z, 1150, -2600, 160, 140) * (0.8 + 0.3 * N(x / 40, z / 40)), 5);
      for (const [sx, sz, sh] of [[-260, -760, 30], [-520, -1240, 36], [-900, -2050, 24], [200, -520, 18], [-700, -1600, 16]]) h = isle(h, gauss(x, z, sx, sz, 22, 18), sh * gauss(x, z, sx, sz, 22, 18) * (0.8 + 0.4 * N(x / 9, z / 9)), 4);
      return h;
    };
    return { coast, road, h: f, N };
  }
  if (id === 'kamakura') {
    const coast = (x) => -330 + 0.00012 * x * x - 900 * gauss(x, 0, 1150, 0, 260, 1) - 1100 * gauss(x, 0, -1250, 0, 300, 1) + 10 * N(x / 200, 4.4);
    const f = (x, z) => {
      const d = z - coast(x);
      let h;
      if (d < 0) h = Math.max(-45, d * 0.09 + N(x / 80, z / 80) * 1.2);
      else {
        h = Math.min(d, 45) * 0.06 + Math.max(0, d - 45) * 0.03;
        h += 170 * smooth(300, 1000, d) * (0.6 + 0.6 * N.fbm(x / 700, z / 700, 4));
        h += N.fbm(x / 60, z / 60, 3) * 3 * smooth(40, 120, d);
        h += 24 * gauss(x, z, 0, 30, 220, 160);
      }
      h = isle(h, gauss(x, z, 1000, -1500, 330, 420), 95 * gauss(x, z, 1000, -1500, 330, 420) * (0.8 + 0.4 * N.fbm(x / 150, z / 150, 3)), 8);
      h = isle(h, gauss(x, z, -1100, -1750, 360, 400), 80 * gauss(x, z, -1100, -1750, 360, 400) * (0.8 + 0.4 * N.fbm(x / 150, z / 150, 3)), 8);
      h = isle(h, gauss(x, z, 2200, -4300, 380, 230), 62 * gauss(x, z, 2200, -4300, 380, 230) * (0.85 + 0.3 * N(x / 60, z / 60)), 6);
      return h;
    };
    return { coast, h: f, N };
  }
  // hebrides
  const coast = (x) => -380 + 0.00028 * x * x + 50 * N(x / 300, 6.1) + 20 * N(x / 90, 3.2) - 260 * gauss(x, 0, 900, 0, 220, 1);
  const f = (x, z) => {
    const d = z - coast(x);
    let h;
    if (d < 0) {
      h = Math.max(-3.5, d * 0.012) + Math.min(0, (d + 450) * 0.08) + N(x / 120, z / 120) * 0.6;
      h = Math.max(h, -40);
    } else {
      h = d * 0.03 + 7 * smooth(50, 130, d) * (0.6 + 0.6 * N(x / 90, z / 90));
      h += 110 * smooth(200, 1200, d) * (0.5 + 0.7 * N.fbm(x / 600, z / 600, 4));
      h += N.ridge(x / 220, z / 220, 4) * 22 * smooth(60, 300, d);
    }
    h = isle(h, gauss(x, z, 520, -160, 110, 90), 26 * gauss(x, z, 520, -160, 110, 90), 0);
    h = isle(h, gauss(x, z, 2500, -4600, 1300, 800), 270 * gauss(x, z, 2500, -4600, 1300, 800) * (0.7 + 0.5 * N.fbm(x / 400, z / 400, 4)), 20);
    for (const [sx, sz] of [[-420, -820], [300, -1000], [-900, -1500]]) h = isle(h, gauss(x, z, sx, sz, 30, 22), 7 * gauss(x, z, sx, sz, 30, 22) * (0.7 + 0.5 * N(x / 10, z / 10)), 2);
    return h;
  };
  return { coast, h: f, N };
}

// ---------------------------------------------------------------- terrain palettes
function colorFn(id, F) {
  const N = F.N;
  if (id === 'amalfi') {
    const rock = C(0xa49580), rock2 = C(0x7a6e5c), mac = C(0x3a4723), mac2 = C(0x27331a), lemon = C(0x66752c), sand = C(0x9d9384), sea = C(0x6d6a5e);
    return (x, z, h, s, n) => {
      if (h < 0.3) return mixC(sand, sea, -h / 6);
      if (h < 2.5) return sand.clone();
      let c = mixC(mac, mac2, n * 0.5 + 0.5);
      c = mixC(c, C(0x6b6a3a), smooth(0.15, 0.6, N.fbm(x / 45, z / 45, 3)) * 0.5);
      c = mixC(c, lemon, smooth(0.35, 0.1, s) * smooth(400, 40, h) * (N(x / 50, z / 50) * 0.5 + 0.5));
      c = mixC(c, mixC(rock, rock2, N(x / 30, z / 30) * 0.5 + 0.5), smooth(0.8, 1.6, s) * (0.55 + 0.45 * smooth(-0.2, 0.4, N.fbm(x / 70, z / 70, 3))) + smooth(1.8, 2.6, s) * 0.4);
      return c;
    };
  }
  if (id === 'santorini') {
    const bands = [C(0x3a2e2a), C(0x8a4a33), C(0x6f625a), C(0xa48b6c), C(0x4c3c36), C(0xd8cbb4)];
    const top = C(0x9e8a6a), scrub = C(0x6f6a45), lava = C(0x2a2624), lava2 = C(0x4a3c34);
    return (x, z, h, s, n) => {
      const kam = gauss(x, z, 350, -4400, 1100, 850) + gauss(x, z, -1100, -5200, 520, 420);
      if (kam > 0.2) return mixC(lava, lava2, n * 0.5 + 0.5);
      if (h < 1.5) return C(0x2b2522);
      const b = (h * 0.06 + N(x / 200, z / 200) * 1.4 + 6) % bands.length;
      const i = Math.floor(b), t = b - i;
      let cliff = mixC(bands[i], bands[(i + 1) % bands.length], smooth(0.6, 1, t));
      cliff = mixC(cliff, bands[5], smooth(200, 260, h) * 0.8);
      const flat = mixC(top, scrub, smooth(0.2, 0.8, N(x / 90, z / 90) * 0.5 + 0.5) * 0.6);
      return mixC(flat, cliff, smooth(0.35, 0.7, s));
    };
  }
  if (id === 'bigsur') {
    const gold = C(0x9a7e3c), gold2 = C(0x7a6432), green = C(0x4a5428), chap = C(0x2e3a22), rock = C(0x5c544b), rock2 = C(0x3e3832), sand = C(0x9c9078), road = C(0x3b3b3d);
    return (x, z, h, s, n) => {
      if (h < 1.0) return C(0x3a3631);
      if (h < 3 && s < 0.4) return sand.clone();
      let c = mixC(gold, gold2, N(x / 120, z / 120) * 0.5 + 0.5);
      c = mixC(c, green, smooth(0.0, 0.5, N.fbm(x / 400, z / 400, 3)));
      c = mixC(c, chap, smooth(0.1, 0.45, N.fbm(x / 160 + 9, z / 160, 3)) * 0.85);
      c = mixC(c, mixC(rock, rock2, n * 0.5 + 0.5), smooth(0.6, 1.1, s));
      const rd = Math.abs(z - F.road(x));
      if (rd < 5 && h > 20) c = mixC(c, road, 1 - smooth(3.5, 5, rd));
      return c;
    };
  }
  if (id === 'kamakura') {
    const sand = C(0xa39880), wetsand = C(0x6f6655), town = C(0x5d5a4c), forest = C(0x24361e), forest2 = C(0x34482a), rock = C(0x6a6458);
    return (x, z, h, s, n) => {
      const d = z - F.coast(x);
      if (h < 0.4) return wetsand.clone();
      if (d < 50 && h < 4) return sand.clone();
      let c = mixC(forest, forest2, n * 0.5 + 0.5);
      c = mixC(c, C(0x4a5a2e), smooth(0.2, 0.7, N.fbm(x / 30, z / 30, 3)) * 0.45);
      if (h < 14 && s < 0.25) c = mixC(mixC(town, C(0x4c5a34), smooth(-0.3, 0.5, N(x / 40, z / 40))), forest2, smooth(0.3, 0.8, N(x / 90, z / 90) * 0.5 + 0.5) * 0.6);
      return mixC(c, rock, smooth(0.8, 1.2, s));
    };
  }
  const sand = C(0xe4dccb), machair = C(0x6b8a3c), grass = C(0x4f6a33), peat = C(0x5a4a38), heather = C(0x5c4652), gneiss = C(0x8d8a86);
  return (x, z, h, s, n) => {
    const d = z - F.coast(x);
    if (h < 0.5) return mixC(sand, C(0xb7ad97), clamp(-h / 3, 0, 1));
    if (d < 70 && h < 9) return mixC(sand, C(0x9aa66b), smooth(30, 70, d) * 0.8);
    let c = mixC(machair, grass, smooth(20, 60, h));
    c = mixC(c, C(0x8a8f4a), smooth(0.1, 0.6, N.fbm(x / 40, z / 40, 3)) * 0.45);
    c = mixC(c, C(0x4d6a30), smooth(0.2, 0.7, N.fbm(x / 13 + 5, z / 13, 2)) * 0.35);
    c = mixC(c, mixC(peat, heather, N(x / 80, z / 80) * 0.5 + 0.5), smooth(40, 120, h) * 0.85);
    return mixC(c, gneiss, smooth(0.4, 0.8, s) * (0.6 + 0.4 * n));
  };
}

// ---------------------------------------------------------------- terrain material (detail + curvature)
function terrainMaterial(envMap) {
  const u = { uCurv: { value: 1 } };
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0, envMapIntensity: 0.55 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vWP;\n' + sh.vertexShader.replace('#include <project_vertex>', `
      vec4 wpos = modelMatrix * vec4(transformed, 1.0);
      float dd = length(wpos.xz - cameraPosition.xz);
      wpos.y -= dd * dd / (2.0 * 6371000.0);
      vWP = wpos.xyz;
      vec4 mvPosition = viewMatrix * wpos;
      gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = 'varying vec3 vWP;\n' + GLSL_NOISE + sh.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float dn = length(vWP - cameraPosition);
      float det = (vnoise(vWP.xz * 0.35) - 0.5) * 0.25 + (vnoise(vWP.xz * 2.1) - 0.5) * 0.18 * (1.0 - smoothstep(30.0, 300.0, dn)) + (fbm2(vWP.xz * 0.012) - 0.5) * 0.35 + (vnoise(vWP.xz * 0.06) - 0.5) * 0.2;
      diffuseColor.rgb *= 1.0 + det;`);
  };
  return m;
}

// ---------------------------------------------------------------- building & tree instancing
function townMaterial(kind, nightU) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, envMapIntensity: 0.6 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightU;
    sh.vertexShader = 'varying vec3 vLoc; varying vec3 vScale; varying vec3 vNrm; varying float vSeed;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vLoc = position; vNrm = normal;
      #ifdef USE_INSTANCING
      vScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
      #else
      vScale = vec3(1.0); vSeed = 0.0;
      #endif`);
    sh.fragmentShader = 'uniform float uNight; varying vec3 vLoc; varying vec3 vScale; varying vec3 vNrm; varying float vSeed;\n' + GLSL_NOISE +
      sh.fragmentShader.replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      if (abs(vNrm.y) < 0.5) {
        vec2 wc = (abs(vNrm.x) > 0.5) ? vec2(vLoc.z * vScale.z, vLoc.y * vScale.y) : vec2(vLoc.x * vScale.x, vLoc.y * vScale.y);
        vec2 cell = vec2(2.6, 3.1);
        vec2 id = floor(wc / cell); vec2 f = fract(wc / cell);
        float win = step(abs(f.x - 0.5), 0.17) * step(0.28, f.y) * step(f.y, 0.72) * step(0.6, wc.y);
        float wallEdge = step(0.9, abs(vLoc.x * 2.0)) + step(0.9, abs(vLoc.z * 2.0));
        win *= 1.0 - clamp(wallEdge, 0.0, 1.0);
        if (win > 0.5) {
          float h = hash12(id + vSeed * 91.7 + vNrm.xz * 3.0);
          diffuseColor.rgb = mix(diffuseColor.rgb * 0.12, vec3(0.05, 0.07, 0.08), 0.6);
          float lit = step(h, 0.55) * uNight;
          totalEmissiveRadiance += vec3(1.0, 0.62, 0.28) * lit * (1.4 + 0.6 * h);
        }
      }`);
  };
  return m;
}

function prismGeo() {
  // unit gable roof: ridge along z, base y=0..1, width x ∈ [-0.5,0.5]
  const g = new THREE.BufferGeometry();
  const v = [
    -0.5, 0, -0.5, 0.5, 0, -0.5, 0, 1, -0.5,
    -0.5, 0, 0.5, 0, 1, 0.5, 0.5, 0, 0.5,
    -0.5, 0, -0.5, 0, 1, -0.5, 0, 1, 0.5, -0.5, 0, -0.5, 0, 1, 0.5, -0.5, 0, 0.5,
    0.5, 0, -0.5, 0.5, 0, 0.5, 0, 1, 0.5, 0.5, 0, -0.5, 0, 1, 0.5, 0, 1, -0.5,
  ];
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

function instanced(geo, mat, items, fn) {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
  const o = new THREE.Object3D();
  const col = new THREE.Color();
  items.forEach((it, i) => { fn(it, o, col); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); mesh.setColorAt(i, col); });
  mesh.count = items.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  return mesh;
}

function treeGeometries() {
  const blob = (sx, sy, sz, y, seed, detail = 1) => {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const p = g.attributes.position; const R = rng(seed);
    for (let i = 0; i < p.count; i++) { const k = 0.85 + R() * 0.3; p.setXYZ(i, p.getX(i) * sx * k, p.getY(i) * sy * k + y, p.getZ(i) * sz * k); }
    g.deleteAttribute('uv');
    return g;
  };
  const trunk = (h, r) => { const g = new THREE.CylinderGeometry(r * 0.7, r, h, 6); g.translate(0, h / 2, 0); g.deleteAttribute('uv'); return g; };
  const paint = (g, c) => { const n = g.attributes.position.count; const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c[0]; a[i * 3 + 1] = c[1]; a[i * 3 + 2] = c[2]; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const wood = [0.32, 0.24, 0.18], leaf = [1, 1, 1];
  const mk = (parts) => { const gs = parts.map(([g, c]) => paint(g.index ? g.toNonIndexed() : g, c)); const m = mergeGeometries(gs); m.computeVertexNormals(); return m; };
  return {
    pine: mk([[trunk(0.75, 0.04), wood], [blob(0.55, 0.18, 0.55, 0.82, 1), leaf], [blob(0.35, 0.14, 0.4, 0.75, 2), leaf]]),       // umbrella pine (unit height ~1)
    cypress: mk([[trunk(0.15, 0.03), wood], [blob(0.12, 0.5, 0.12, 0.52, 3), leaf]]),
    broad: mk([[trunk(0.4, 0.05), wood], [blob(0.42, 0.36, 0.42, 0.62, 4), leaf], [blob(0.3, 0.26, 0.3, 0.8, 5), leaf]]),
    conifer: mk([[trunk(0.3, 0.04), wood], [blob(0.3, 0.16, 0.3, 0.45, 6), leaf], [blob(0.24, 0.14, 0.24, 0.66, 7), leaf], [blob(0.15, 0.12, 0.15, 0.86, 8), leaf]]),
    redwood: mk([[trunk(0.3, 0.035), wood], [(() => { const g = new THREE.ConeGeometry(0.16, 0.85, 7, 3); g.translate(0, 0.55, 0); g.deleteAttribute('uv'); return g; })(), leaf]]),
    shrub: mk([[blob(0.5, 0.32, 0.5, 0.25, 9, 0), leaf]]),
    cypressMonterey: mk([[trunk(0.5, 0.05), wood], [blob(0.6, 0.16, 0.5, 0.58, 10), leaf], [blob(0.4, 0.12, 0.45, 0.7, 11), leaf]]),
  };
}

// ---------------------------------------------------------------- landscape class
export class Landscape {
  constructor(envMapRef) {
    this.group = new THREE.Group();
    this.group.name = 'landscape';
    this.nightU = { value: 0 };
    this.timeU = { value: 0 };
    this.trees = treeGeometries();
    this.dynamic = [];
    this.id = null;
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.geometry && !Object.values(this.trees).includes(o.geometry)) o.geometry.dispose();
      if (o.material) [].concat(o.material).forEach((m) => m.dispose && m.dispose());
    });
    this.group.clear();
    this.dynamic = [];
    if (this.heightTex) this.heightTex.dispose();
  }

  build(id) {
    this.dispose();
    this.id = id;
    const loc = LOCATIONS[id];
    const F = makeField(id);
    this.F = F;
    const colorAt = colorFn(id, F);
    const R = rng(loc.seed * 7 + 1);
    // ground under the house sets the floor height (we are one storey up)
    let g0 = F.h(0, 0);
    const floorAbove = id === 'santorini' ? 3.2 : 4.2;
    this.elev = g0 + floorAbove;
    this.group.position.y = -this.elev;
    const H = (x, z) => {
      let h = F.h(x, z);
      const r = Math.hypot(x, z);
      if (r < 40) h = lerp(g0, h, smooth(14, 40, r));
      // keep a clear sightline: the ground in front of the window falls away from the house
      if (z < -12 && z > -450) { const wedge = 1 - smooth(60 + 0.22 * -z, 140 + 0.3 * -z, Math.abs(x)); h = lerp(h, Math.min(h, g0 + 1 - 0.17 * (-z - 12)), wedge * (1 - smooth(300, 450, -z))); }
      return h;
    };
    this.H = H;

    // ----- terrain mesh (warped grid: dense near the house)
    const NX = 380, NZ = 400, X = 8000, Zs = 12000, Zb = 3200;
    const w = (t) => 0.1 * t + 0.9 * t * t * t;
    const pos = new Float32Array((NX + 1) * (NZ + 1) * 3);
    const col = new Float32Array((NX + 1) * (NZ + 1) * 3);
    const hs = new Float32Array((NX + 1) * (NZ + 1));
    for (let j = 0; j <= NZ; j++) {
      const t = j / NZ * 2 - 1;
      const z = t < 0 ? w(t) * Zs : w(t) * Zb;
      for (let i = 0; i <= NX; i++) {
        const x = w(i / NX * 2 - 1) * X;
        let h = H(x, z);
        // sink the far border under the sea so the edge never shows
        const edge = Math.max(Math.abs(x) / X, z < 0 ? -z / Zs : 0);
        h = lerp(h, -60, smooth(0.82, 1.0, edge) * (z < 400 ? 1 : 0));
        const k = j * (NX + 1) + i;
        pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
        hs[k] = h;
      }
    }
    const tgeo = new THREE.BufferGeometry();
    tgeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const idx = [];
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    tgeo.setIndex(idx);
    tgeo.computeVertexNormals();
    const nrm = tgeo.attributes.normal;
    for (let k = 0; k < hs.length; k++) {
      const x = pos[k * 3], z = pos[k * 3 + 2], h = hs[k];
      const slope = Math.sqrt(1 - Math.min(1, nrm.getY(k) ** 2)) / Math.max(0.05, nrm.getY(k));
      const n = F.N(x / 25, z / 25);
      const c = colorAt(x, z, h, slope, n);
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    tgeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.terrainMat = terrainMaterial();
    const terrain = new THREE.Mesh(tgeo, this.terrainMat);
    terrain.name = 'terrain';
    terrain.frustumCulled = false;
    terrain.receiveShadow = false;
    this.group.add(terrain);

    // ----- sea-floor height texture for the ocean shader
    const TN = 512, rect = new THREE.Vector4(-3000, -5200, 6000, 6000);
    const hdata = new Uint16Array(TN * TN);
    for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) {
      const x = rect.x + (i + 0.5) / TN * rect.z, z = rect.y + (j + 0.5) / TN * rect.w;
      hdata[j * TN + i] = THREE.DataUtils.toHalfFloat(clamp(H(x, z), -200, 300));
    }
    this.heightTex = new THREE.DataTexture(hdata, TN, TN, THREE.RedFormat, THREE.HalfFloatType);
    this.heightTex.magFilter = this.heightTex.minFilter = THREE.LinearFilter;
    this.heightTex.needsUpdate = true;
    this.heightRect = rect;

    // ----- scatter helpers
    const slopeAt = (x, z) => { const e = 3; return Math.hypot(H(x + e, z) - H(x - e, z), H(x, z + e) - H(x, z - e)) / (2 * e); };
    const inView = (x, z, maxA = 70) => { const a = Math.atan2(x, -z) / DEG; return Math.abs(a) < maxA && z < 30; };
    const scatter = (n, region, test, tries = 40, clear = 170, topPad = 1e9) => {
      const out = [];
      for (let k = 0; k < n * tries && out.length < n; k++) {
        const x = lerp(region[0], region[1], R()), z = lerp(region[2], region[3], R());
        const dd = Math.hypot(x, z), aa = Math.abs(Math.atan2(x, -z)) / DEG;
        if (dd < 45 || !inView(x, z) || (dd < clear && aa < 38 && H(x, z) + topPad > this.elev - 0.14 * dd)) continue;
        const h = H(x, z), s = slopeAt(x, z);
        if (test(x, z, h, s)) out.push({ x, z, h, s, r: R() });
      }
      return out;
    };

    const houses = [], trees = { pine: [], cypress: [], broad: [], conifer: [], redwood: [], shrub: [], cypressMonterey: [] };
    const pal = (arr) => C(arr[Math.floor(R() * arr.length)]);
    const addHouse = (p, opt) => {
      const wdt = opt.w[0] + R() * (opt.w[1] - opt.w[0]), dpt = opt.d[0] + R() * (opt.d[1] - opt.d[0]);
      const hgt = opt.h[0] + R() * (opt.h[1] - opt.h[0]);
      // orient along the contour
      const e = 4, gx = H(p.x + e, p.z) - H(p.x - e, p.z), gz = H(p.x, p.z + e) - H(p.x, p.z - e);
      const rot = Math.atan2(gx, gz) + (R() - 0.5) * 0.3;
      const base = Math.min(H(p.x - wdt / 2, p.z - dpt / 2), H(p.x + wdt / 2, p.z + dpt / 2), H(p.x + wdt / 2, p.z - dpt / 2), H(p.x - wdt / 2, p.z + dpt / 2), p.h) - 1.5;
      const top = Math.max(p.h, base + 3) + hgt;
      houses.push({ x: p.x, z: p.z, y: base, w: wdt, d: dpt, hh: top - base, rot, color: pal(opt.colors), roof: typeof opt.roof === 'function' ? opt.roof() : opt.roof, roofColor: opt.roofColor ? pal(opt.roofColor) : null });
    };

    // ----- per-location content
    const specials = new THREE.Group();
    this.group.add(specials);
    if (id === 'amalfi') {
      const pastel = [0xf2d9a2, 0xefc58c, 0xf0b9a0, 0xf4ead8, 0xe8a87c, 0xf6e3b4, 0xdfc6a8, 0xf9f1e2, 0xd98f6b];
      scatter(520, [-2200, 1200, -3200, 50], (x, z, h, s) => h > 6 && h < 320 && s < 1.5 && F.N(x / 260, z / 260) > -0.2).forEach((p) => addHouse(p, { w: [6, 11], d: [6, 10], h: [5, 12], colors: pastel, roof: () => (R() < 0.35 ? 'vault' : 'flat') }));
      scatter(1400, [-3500, 2000, -4500, 100], (x, z, h, s) => h > 4 && h < 700 && s < 1.2).forEach((p) => trees[p.r < 0.25 ? 'pine' : p.r < 0.4 ? 'cypress' : 'broad'].push({ ...p, scale: p.r < 0.25 ? 14 + p.r * 20 : 7 + p.r * 9, color: C(p.r < 0.25 ? 0x3e5226 : 0x485d2a) }));
      // church dome (majolica) + campanile in the village
      const cx = -560, cz = -1350, ch = H(cx, cz);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(7, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3f7a5a, roughness: 0.35, metalness: 0.1 }));
      dome.position.set(cx, ch + 16, cz); specials.add(dome);
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.2, 5, 24), new THREE.MeshStandardMaterial({ color: 0xf3e6c8, roughness: 0.8 })); drum.position.set(cx, ch + 13.5, cz); specials.add(drum);
      const nave = new THREE.Mesh(new THREE.BoxGeometry(14, 14, 26), new THREE.MeshStandardMaterial({ color: 0xf1dcae, roughness: 0.8 })); nave.position.set(cx, ch + 4, cz + 12); specials.add(nave);
      const tower = new THREE.Mesh(new THREE.BoxGeometry(5, 30, 5), new THREE.MeshStandardMaterial({ color: 0xe9d8b0, roughness: 0.8 })); tower.position.set(cx + 12, ch + 12, cz + 4); specials.add(tower);
      const tcap = new THREE.Mesh(new THREE.ConeGeometry(3.6, 6, 4), new THREE.MeshStandardMaterial({ color: 0x5c8a5c, roughness: 0.4 })); tcap.position.set(cx + 12, ch + 30, cz + 4); tcap.rotation.y = Math.PI / 4; specials.add(tcap);
      // saracen tower on the right headland
      const sx = 520, sz = F.coast(520) + 22, sh = H(sx, sz);
      const st = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 7, 16, 20), new THREE.MeshStandardMaterial({ color: 0xbfae8e, roughness: 0.95 })); st.position.set(sx, sh + 6, sz); specials.add(st);
      // beach umbrellas + boats in the cove
      const umb = [];
      for (let k = 0; k < 70; k++) { const x = -330 + (R() - 0.5) * 160; const z = F.coast(x) + 3 + R() * 8; if (H(x, z) > 0.2 && H(x, z) < 3) umb.push({ x, z, y: H(x, z), c: R() < 0.5 ? 0xe0603a : R() < 0.5 ? 0x2c6fb0 : 0xf3e2b0 }); }
      specials.add(instanced(new THREE.ConeGeometry(1.3, 0.5, 8).translate(0, 2.2, 0), new THREE.MeshStandardMaterial({ roughness: 0.8 }), umb, (u, o, c) => { o.position.set(u.x, u.y, u.z); c.setHex(u.c); }));
      this._boats(specials, R, 22, [-2500, 1800, -3500, -350], 'mixed');
      this._farIsland(specials, -9800, -23000, 6000, 2600, 590, C(0x6d7e6e), 5); // Capri
      this._farIsland(specials, -16000, -30000, 9000, 4000, 1100, C(0x6f7f86), 6); // Punta Campanella / Ischia haze
    } else if (id === 'santorini') {
      const whites = [0xf7f5ef, 0xf3f1ea, 0xfaf8f2, 0xefe6d6, 0xf2e3c9, 0xe9d2b4];
      const cz = F.cz;
      const rimPts = scatter(650, [-3800, 3800, -3500, 60], (x, z, h, s) => {
        const rr = Math.hypot(x, z - cz), th = Math.atan2(x, z - cz), t = rr - F.rim(th);
        return h > 120 && t > -10 && t < 260 && Math.abs(th) < 1.35;
      });
      rimPts.forEach((p) => addHouse(p, { w: [4, 9], d: [4, 8], h: [3, 7], colors: whites, roof: () => (R() < 0.08 ? 'dome' : R() < 0.25 ? 'vault' : 'flat'), roofColor: [0x1f4fa8, 0x2a5cbf, 0xf7f5ef] }));
      scatter(700, [-5000, 5000, -9200, -5600], (x, z, h, s) => { const rr = Math.hypot(x, z - cz), th = Math.atan2(x, z - cz), t = rr - F.rim(th); return h > 150 && t > -5 && t < 380; }).forEach((p) => addHouse(p, { w: [7, 14], d: [7, 12], h: [4, 8], colors: whites, roof: () => (R() < 0.06 ? 'dome' : 'flat'), roofColor: [0x1f4fa8] }));
      scatter(160, [-3500, 3500, -3000, 60], (x, z, h, s) => h > 100 && s < 0.6).forEach((p) => trees.shrub.push({ ...p, scale: 3 + p.r * 3, color: C(0x5d6b3c) }));
      // windmills on the rim
      for (const [x, z] of [[-620, -170], [-900, -240], [700, -150]]) {
        const h = H(x, z); const mill = new THREE.Group();
        const body = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.8, 9, 16), new THREE.MeshStandardMaterial({ color: 0xf7f5ef, roughness: 0.8 })); body.position.y = 4.5;
        const cap = new THREE.Mesh(new THREE.ConeGeometry(3.6, 3.5, 16), new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 0.8 })); cap.position.y = 10.5;
        const sails = new THREE.Group(); sails.position.set(0, 9.5, 3.8);
        for (let k = 0; k < 8; k++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.25, 7, 0.1), new THREE.MeshStandardMaterial({ color: 0x5a4632 })); sp.position.y = 3.5; const arm = new THREE.Group(); arm.rotation.z = k / 8 * Math.PI * 2; arm.add(sp); const sail = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 5), new THREE.MeshStandardMaterial({ color: 0xf2ecdc, side: THREE.DoubleSide })); sail.position.set(0.9, 4, 0); arm.add(sail); sails.add(arm); }
        mill.add(body, cap, sails); mill.position.set(x, h - 0.5, z); mill.lookAt(x * 2, h, z - 300); specials.add(mill);
        this.dynamic.push((dt) => { sails.rotation.z += dt * 0.25; });
      }
      this._boats(specials, R, 18, [-3000, 3000, -6500, -800], 'sail');
      this._farIsland(specials, 9000, -30000, 7000, 3000, 300, C(0x7a8590), 7); // Ios on the horizon
    } else if (id === 'bigsur') {
      scatter(16, [-1800, 900, -2400, 40], (x, z, h, s) => h > 40 && h < 220 && s < 0.4).forEach((p) => addHouse(p, { w: [9, 14], d: [7, 10], h: [4, 6], colors: [0x6b5a48, 0x7c6a54, 0x5e5144], roof: 'pitch', roofColor: [0x3a3633, 0x4a3f35] }));
      scatter(500, [-2200, 1500, -2600, 60], (x, z, h, s) => h > 10 && h < 700 && (Math.exp(-(((x + 430) / 70) ** 2)) > 0.3 || Math.exp(-(((x - 900) / 80) ** 2)) > 0.3)).forEach((p) => trees.redwood.push({ ...p, scale: 30 + p.r * 30, color: C(0x2c3d23) }));
      scatter(320, [-2500, 1500, -3500, 60], (x, z, h, s) => h > 30 && h < 400 && s < 0.6 && F.N(x / 300, z / 300) > 0.05).forEach((p) => trees[p.r < 0.5 ? 'cypressMonterey' : 'broad'].push({ ...p, scale: 9 + p.r * 9, color: C(p.r < 0.5 ? 0x2f3f25 : 0x4a5530) }));
      scatter(900, [-3500, 2000, -4500, 60], (x, z, h, s) => h > 20 && s < 0.9 && F.N.fbm(x / 160 + 9, z / 160, 3) > 0.15).forEach((p) => trees.shrub.push({ ...p, scale: 4 + p.r * 4, color: C(0x334126) }));
      // open-spandrel arch bridge over the canyon
      const bx = -430, bz = F.road(bx), deckY = Math.max(H(bx - 120, bz), H(bx + 120, bz)) + 1;
      const conc = new THREE.MeshStandardMaterial({ color: 0xc9c3b6, roughness: 0.9 });
      const bridge = new THREE.Group();
      const deck = new THREE.Mesh(new THREE.BoxGeometry(230, 2.2, 8), conc); deck.position.set(0, deckY, 0); bridge.add(deck);
      const archPts = []; const span = 110, rise = deckY - H(bx, bz) - 8;
      for (let k = 0; k <= 30; k++) { const t = k / 30 * 2 - 1; archPts.push(new THREE.Vector3(t * span, deckY - 6 - rise * t * t, 0)); }
      const arch = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(archPts), 60, 2.2, 8), conc); bridge.add(arch);
      for (let k = -8; k <= 8; k++) { const x = k * 13; const t = x / span; const yb = deckY - 6 - rise * t * t; const hgt = deckY - yb; if (hgt < 1) continue; const col = new THREE.Mesh(new THREE.BoxGeometry(1.4, hgt, 6), conc); col.position.set(x, yb + hgt / 2, 0); bridge.add(col); }
      for (const sx of [-1, 1]) { const pier = new THREE.Mesh(new THREE.BoxGeometry(6, 40, 9), conc); pier.position.set(sx * span, deckY - 24, 0); bridge.add(pier); }
      bridge.position.set(bx, 0, bz); bridge.rotation.y = Math.atan2(F.road(bx + 10) - F.road(bx - 10), 20) * -1;
      specials.add(bridge);
      // Point Sur lighthouse
      const lx = 1150, lz = -2600, lh = H(lx, lz);
      const lt = new THREE.Group();
      lt.add(at(new THREE.Mesh(new THREE.CylinderGeometry(2, 2.6, 14, 16), new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.7 })), 0, 7, 0));
      const lampMat = new THREE.MeshStandardMaterial({ color: 0x222, emissive: 0xffe2a0, emissiveIntensity: 0 });
      lt.add(at(new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 2.2, 12), lampMat), 0, 15, 0));
      lt.add(at(new THREE.Mesh(new THREE.ConeGeometry(2, 2, 12), new THREE.MeshStandardMaterial({ color: 0x9a3a2a })), 0, 17, 0));
      const beamMat = new THREE.ShaderMaterial({
        uniforms: { uOn: this.nightU }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'varying vec2 vUv; uniform float uOn; void main(){ float a = (1.0 - vUv.y) * (1.0 - vUv.y) * smoothstep(0.0, 0.5, 1.0 - abs(vUv.x - 0.5) * 2.0); gl_FragColor = vec4(vec3(1.0, 0.92, 0.7) * a * 0.35 * uOn, 1.0); }',
      });
      const beam = new THREE.Mesh(new THREE.ConeGeometry(30, 900, 16, 1, true), beamMat);
      beam.rotation.z = Math.PI / 2; beam.position.x = 450;
      const beamPivot = new THREE.Group(); beamPivot.position.y = 15; beamPivot.add(beam); lt.add(beamPivot);
      lt.position.set(lx, lh - 0.5, lz); specials.add(lt);
      this.dynamic.push((dt, t) => { beamPivot.rotation.y = t * 0.6; lampMat.emissiveIntensity = this.nightU.value * 8; beam.visible = this.nightU.value > 0.05; });
      this._boats(specials, R, 6, [-2500, 1500, -6000, -1500], 'fishing');
      for (let k = 0; k < 5; k++) this._farIsland(specials, -4800 - k * 3800, -10500 - k * 7600, 4200, 3500, 750 + k * 120, C(0x51605a), 20 + k); // headlands receding south
    } else if (id === 'kamakura') {
      const greys = [0x8a7a66, 0xb8ad98, 0x6e5e4c, 0xcfc4ae, 0x9a8d78, 0x5a4c3e];
      scatter(1300, [-1700, 1700, -1900, 40], (x, z, h, s) => { const d = z - F.coast(x); return d > 55 && h < 26 && h > 1 && s < 0.3; }, 40, 110).forEach((p) => addHouse(p, { w: [7, 11], d: [6, 10], h: [3, 7], colors: greys, roof: 'pitch', roofColor: [0x33373d, 0x2a2e33, 0x40444b, 0x4a4036] }));
      scatter(1800, [-2500, 2500, -2400, 60], (x, z, h, s) => { const d = z - F.coast(x); return h > 16 && d > 120; }, 40, 260, 16).forEach((p) => trees[p.r < 0.6 ? 'broad' : 'conifer'].push({ ...p, scale: 9 + p.r * 9, color: C(p.r < 0.6 ? 0x2c4424 : 0x2a3a22) }));
      scatter(400, [-2600, 2600, -1600, 60], (x, z, h, s) => h > 10 && (gauss(x, z, 1000, -1500, 330, 420) > 0.3 || gauss(x, z, -1100, -1750, 360, 400) > 0.3 || gauss(x, z, 2200, -4300, 380, 230) > 0.3)).forEach((p) => trees.broad.push({ ...p, scale: 10 + p.r * 8, color: C(0x2d4626) }));
      for (let k = 0; k < 80; k++) { const x = -1000 + k * 25 + R() * 10; const z = F.coast(x) + 48 + R() * 6; if (inView(x, z)) trees.conifer.push({ x, z, h: H(x, z), scale: 10 + R() * 6, color: C(0x33472a), r: R() }); }
      // torii on the beach road
      const tx = -60, tz = F.coast(-60) + 50, th = H(tx, tz);
      const red = new THREE.MeshStandardMaterial({ color: 0xc0391f, roughness: 0.6 });
      const torii = new THREE.Group();
      for (const sx of [-3, 3]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.45, 9, 10), red); p.position.set(sx, 4.5, 0); torii.add(p); }
      const kasagi = new THREE.Mesh(new THREE.BoxGeometry(10, 0.8, 1), new THREE.MeshStandardMaterial({ color: 0x1b1b1b })); kasagi.position.y = 9.2; torii.add(kasagi);
      const nuki = new THREE.Mesh(new THREE.BoxGeometry(8, 0.5, 0.5), red); nuki.position.y = 7.4; torii.add(nuki);
      torii.position.set(tx, th, tz); specials.add(torii);
      // pagoda in the hills
      const px = -700, pz = -900, ph = H(px, pz);
      const pag = new THREE.Group();
      for (let k = 0; k < 5; k++) {
        const s = 1 - k * 0.13;
        const body = new THREE.Mesh(new THREE.BoxGeometry(8 * s, 4, 8 * s), new THREE.MeshStandardMaterial({ color: 0x8a3a24, roughness: 0.8 })); body.position.y = k * 5 + 2; pag.add(body);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(9 * s, 2, 4, 1, true), new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.7, side: THREE.DoubleSide })); roof.position.y = k * 5 + 4.8; roof.rotation.y = Math.PI / 4; pag.add(roof);
      }
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 7, 8), new THREE.MeshStandardMaterial({ color: 0x8a6a3a, metalness: 0.6, roughness: 0.4 })); spire.position.y = 27; pag.add(spire);
      pag.position.set(px, ph, pz); specials.add(pag);
      // windsurfers / small boats
      this._boats(specials, R, 16, [-1500, 1500, -1500, -500], 'surf');
      this._boats(specials, R, 8, [-3000, 3000, -6000, -1500], 'fishing');
      // Mt Fuji, Hakone & Izu ranges, Oshima
      this._fuji(specials);
      for (let k = 0; k < 4; k++) this._farIsland(specials, 14000 + k * 6000, -34000 - k * 9000, 7000, 5000, 900 + k * 180, C(0x58677a), 40 + k);
      this._farIsland(specials, -9000, -62000, 9000, 6000, 760, C(0x6c7a8a), 50);
    } else {
      // hebrides
      scatter(16, [-1200, 1300, -700, 40], (x, z, h, s) => h > 6 && h < 40 && s < 0.25).forEach((p) => addHouse(p, { w: [8, 12], d: [5, 6], h: [2.4, 3.2], colors: [0xe9e5dc, 0x8c8780, 0x9a948a], roof: 'pitch', roofColor: [0x8a7a4a, 0x55595e, 0x7a6a3e] }));
      // standing stones on the knoll
      const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8e8b84, roughness: 1 });
      const sg = new THREE.Group();
      for (let k = 0; k < 13; k++) {
        const a = k / 13 * Math.PI * 2, rr = 13;
        const hgt = 2.5 + R() * 2;
        const s = new THREE.Mesh(new THREE.BoxGeometry(0.9 + R() * 0.4, hgt, 0.35 + R() * 0.2), stoneMat);
        const x = 520 + Math.cos(a) * rr, z = -160 + Math.sin(a) * rr;
        s.position.set(x, H(x, z) + hgt / 2 - 0.3, z); s.rotation.y = a; s.rotation.z = (R() - 0.5) * 0.1;
        sg.add(s);
      }
      const big = new THREE.Mesh(new THREE.BoxGeometry(1.3, 4.8, 0.5), stoneMat); big.position.set(520, H(520, -160) + 2.2, -160); sg.add(big);
      specials.add(sg);
      // sheep
      const sheep = scatter(90, [-1200, 1500, -600, 40], (x, z, h, s) => h > 4 && h < 50 && s < 0.3);
      specials.add(instanced(new THREE.SphereGeometry(0.55, 8, 6).scale(1.3, 0.8, 0.8).translate(0, 0.6, 0), new THREE.MeshStandardMaterial({ color: 0xeeeae0, roughness: 1 }), sheep, (p, o, c) => { o.position.set(p.x, p.h, p.z); o.rotation.y = p.r * 6; c.setRGB(1, 1, 1); }));
      scatter(200, [-2500, 2500, -1500, 60], (x, z, h, s) => h > 30 && s > 0.4).forEach((p) => trees.shrub.push({ ...p, scale: 2 + p.r * 3, color: C(0x5a5048) }));
      // chimney smoke from the crofts
      this._boats(specials, R, 5, [-2000, 2000, -4000, -900], 'fishing');
      this._farIsland(specials, -3800, -6500, 3000, 2500, 620, C(0x4f5a5c), 60); // Harris hills
      this._farIsland(specials, -7000, -13000, 5000, 3500, 780, C(0x5f6a72), 61);
      this._farIsland(specials, 9000, -36000, 7000, 2500, 300, C(0x6f7a86), 62); // St Kilda-ish on the horizon
    }

    // ----- houses
    if (houses.length) {
      const bodyMat = townMaterial('body', this.nightU);
      const unit = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
      specials.add(instanced(unit, bodyMat, houses, (hh, o, c) => { o.position.set(hh.x, hh.y, hh.z); o.rotation.set(0, hh.rot, 0); o.scale.set(hh.w, hh.hh, hh.d); c.copy(hh.color); }));
      const pitched = houses.filter((h) => h.roof === 'pitch');
      if (pitched.length) specials.add(instanced(prismGeo(), new THREE.MeshStandardMaterial({ roughness: 0.8, envMapIntensity: 0.5 }), pitched, (hh, o, c) => { o.position.set(hh.x, hh.y + hh.hh, hh.z); o.rotation.set(0, hh.rot, 0); o.scale.set(hh.w + 1.2, Math.min(hh.w, hh.d) * 0.45, hh.d + 1.0); c.copy(hh.roofColor || C(0x444444)); }));
      const vault = houses.filter((h) => h.roof === 'vault');
      if (vault.length) specials.add(instanced(new THREE.CylinderGeometry(0.5, 0.5, 1, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ roughness: 0.85 }), vault, (hh, o, c) => { o.position.set(hh.x, hh.y + hh.hh, hh.z); o.rotation.set(0, hh.rot, 0); o.scale.set(hh.w, Math.min(hh.w, 6) * 0.6, hh.d); c.copy(hh.color); }));
      const domes = houses.filter((h) => h.roof === 'dome');
      if (domes.length) specials.add(instanced(new THREE.SphereGeometry(0.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.1 }), domes, (hh, o, c) => { const s = Math.min(hh.w, hh.d) * 0.9; o.position.set(hh.x, hh.y + hh.hh, hh.z); o.scale.set(s, s * 1.1, s); c.copy(hh.roofColor || C(0x1f4fa8)); }));
      this.houseCount = houses.length;
    }
    // ----- trees
    const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, envMapIntensity: 0.4, flatShading: false });
    for (const [k, list] of Object.entries(trees)) {
      if (!list.length) continue;
      specials.add(instanced(this.trees[k], treeMat, list, (p, o, c) => { o.position.set(p.x, p.h - 0.3, p.z); o.rotation.set(0, p.r * 40, 0); const s = p.scale; o.scale.set(s * (0.85 + p.r * 0.3), s, s * (0.85 + (1 - p.r) * 0.3)); c.copy(p.color).multiplyScalar(0.9 + p.r * 0.2); }));
    }
    // ----- balcony / terrace just outside the window
    this._terrace(id, specials);
    return { elev: this.elev };
  }

  _farIsland(parent, x, z, rx, rz, h, color, seed) {
    const N = makeNoise2(seed);
    const geo = new THREE.PlaneGeometry(rx * 2.6, rz * 2.6, 96, 64);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i), pz = p.getZ(i);
      const r = Math.hypot(px / rx, pz / rz);
      let y = h * Math.max(0, 1 - r * r) * (0.75 + 0.45 * N.fbm(px / rx * 3, pz / rz * 3, 4)) - 25 * (r > 1 ? 1 : 0);
      y += h * 0.25 * N.ridge(px / rx * 2, pz / rz * 2, 3) * Math.max(0, 1 - r);
      p.setY(i, y - 15);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: color.clone(), roughness: 1 }));
    m.position.set(x, 0, z);
    m.frustumCulled = false;
    parent.add(m);
    return m;
  }

  _fuji(parent) {
    const pts = [];
    for (let i = 0; i <= 40; i++) { const t = i / 40; pts.push(new THREE.Vector2(Math.max(1, 22000 * Math.pow(1 - t, 1.9) + 600 * (1 - t)), t * 3776)); }
    const geo = new THREE.LatheGeometry(pts.reverse(), 96);
    const cols = new Float32Array(geo.attributes.position.count * 3);
    const N = makeNoise2(99);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i));
      const snowLine = 2600 + 500 * N(a * 3, 1) + 250 * N(a * 11, 2);
      const snow = y > snowLine ? 1 : y > snowLine - 200 && N(a * 40, y / 60) > 0.2 ? 1 : 0;
      const c = snow ? [0.95, 0.96, 1.0] : [0.16, 0.2, 0.26];
      cols.set(c, i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const fuji = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
    fuji.position.set(30000, -320, -64000);
    fuji.frustumCulled = false;
    parent.add(fuji);
  }

  _boats(parent, R, n, rect, kind) {
    const hullGeo = (() => { const g = new THREE.BoxGeometry(1, 0.5, 3, 1, 1, 2); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i), y = p.getY(i); if (z > 0.6) p.setX(i, p.getX(i) * 0.2); if (y < 0) p.setX(i, p.getX(i) * 0.6); } g.computeVertexNormals(); return g; })();
    const sailGeo = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.3, -0.9, 0, 4.5, 0.2, 0, 0.3, 1.0], 3)); g.computeVertexNormals(); return g; })();
    const boats = [];
    for (let i = 0; i < n; i++) {
      const x = lerp(rect[0], rect[1], R()), z = lerp(rect[2], rect[3], R());
      if (this.H(x, z) > -3) continue;
      const sail = kind === 'sail' ? R() < 0.8 : kind === 'surf' ? true : kind === 'mixed' ? R() < 0.4 : false;
      const scale = kind === 'surf' ? 0.9 : kind === 'sail' ? 3.2 + R() * 2 : 2.2 + R() * 2.5;
      boats.push({ x, z, rot: R() * 6.28, scale, sail, speed: (R() * 0.5 + 0.2) * (kind === 'surf' ? 3 : 1), ph: R() * 10, col: kind === 'surf' ? [0xe8483a, 0xf2c230, 0x3aa0e8, 0x3ae88a][i % 4] : 0xf5f2ea });
    }
    if (!boats.length) return;
    const hullMat = new THREE.MeshStandardMaterial({ roughness: 0.6 });
    const hulls = instanced(hullGeo, hullMat, boats, (b, o, c) => { o.position.set(b.x, 0.1, b.z); o.rotation.y = b.rot; o.scale.setScalar(b.scale); c.setHex(kind === 'fishing' ? [0x2c5d8a, 0xe8e2d0, 0x9a3a2a][Math.floor(b.ph) % 3] : 0xf2efe8); });
    const sb = boats.filter((b) => b.sail);
    const sails = sb.length ? instanced(sailGeo, new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide }), sb, (b, o, c) => { o.position.set(b.x, 0.1, b.z); o.rotation.y = b.rot; o.scale.setScalar(b.scale); c.setHex(b.col); }) : null;
    parent.add(hulls); if (sails) parent.add(sails);
    const o = new THREE.Object3D();
    this.dynamic.push((dt, t) => {
      boats.forEach((b, i) => {
        b.x += Math.sin(b.rot) * b.speed * dt * 0.6; b.z += Math.cos(b.rot) * b.speed * dt * 0.6;
        o.position.set(b.x, Math.sin(t * 0.9 + b.ph) * 0.25 * b.scale * 0.3, b.z);
        o.rotation.set(Math.sin(t * 0.7 + b.ph) * 0.05, b.rot, Math.sin(t * 0.8 + b.ph * 2) * 0.07);
        o.scale.setScalar(b.scale); o.updateMatrix();
        hulls.setMatrixAt(i, o.matrix);
      });
      hulls.instanceMatrix.needsUpdate = true;
      if (sails) { sb.forEach((b, i) => { o.position.set(b.x, Math.sin(t * 0.9 + b.ph) * 0.25 * b.scale * 0.3, b.z); o.rotation.set(Math.sin(t * 0.7 + b.ph) * 0.05, b.rot, Math.sin(t * 0.8 + b.ph * 2) * 0.07 - 0.1); o.scale.setScalar(b.scale); o.updateMatrix(); sails.setMatrixAt(i, o.matrix); }); sails.instanceMatrix.needsUpdate = true; }
    });
  }

  // Low balcony right outside the window; its rail frames the bottom of the view.
  _terrace(id, parent) {
    const g = new THREE.Group();
    const y0 = this.elev - 0.45; // terrace is a step below the room floor
    const zN = -1.42, depth = 2.2, wdt = 5.0;
    const mat = (c, r = 0.85) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
    const floorC = { amalfi: 0xb5603c, santorini: 0xf4f1ea, bigsur: 0x6b5340, kamakura: 0x6a5642, hebrides: 0x77736a }[id];
    const slab = new THREE.Mesh(new THREE.BoxGeometry(wdt, 0.25, depth), mat(floorC));
    slab.position.set(0, y0 - 0.14, zN - depth / 2); g.add(slab);
    const under = new THREE.Mesh(new THREE.BoxGeometry(wdt + 0.6, 8, 1.2), mat(id === 'santorini' ? 0xf4f1ea : id === 'amalfi' ? 0xefdcb4 : id === 'hebrides' ? 0x8d8880 : 0x7a6a58));
    under.position.set(0, y0 - 4.3, zN + 0.2); g.add(under);
    const zr = zN - depth + 0.06;
    if (id === 'amalfi' || id === 'santorini') {
      const wall = id === 'santorini';
      const wc = wall ? 0xf7f5ef : 0xf1ece0;
      const railH = wall ? 0.62 : 0.92;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(wdt, 0.12, 0.3), mat(wc, 0.7)); rail.position.set(0, y0 + railH, zr); g.add(rail);
      if (wall) { const w = new THREE.Mesh(new THREE.BoxGeometry(wdt, railH, 0.24), mat(wc, 0.9)); w.position.set(0, y0 + railH / 2, zr); g.add(w); }
      else {
        const balGeo = new THREE.LatheGeometry([[0.06, 0], [0.09, 0.08], [0.05, 0.2], [0.1, 0.45], [0.06, 0.68], [0.08, 0.78], [0.06, 0.8]].map(([a, b]) => new THREE.Vector2(a, b)), 12);
        const bal = new THREE.InstancedMesh(balGeo, mat(wc, 0.75), 18);
        const o = new THREE.Object3D();
        for (let i = 0; i < 18; i++) { o.position.set(-wdt / 2 + 0.15 + i * (wdt - 0.3) / 17, y0 + 0.06, zr); o.updateMatrix(); bal.setMatrixAt(i, o.matrix); }
        g.add(bal);
        // lemon trees in terracotta pots
        for (const x of [-2.3, 2.25]) {
          const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.2, 0.45, 16), mat(0xa65a35)); pot.position.set(x, y0 + 0.22, zr + 0.5); g.add(pot);
          const R2 = rng(x > 0 ? 3 : 4);
          const leaves = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.05, 0), mat(0x3e6a2a, 0.8), 120);
          const blooms = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.035, 0), mat(0xd8324a, 0.6), 40);
          const o = new THREE.Object3D();
          for (let k = 0; k < 120; k++) { o.position.set(x + (R2() - 0.5) * 0.5, y0 + 0.48 + R2() * 0.22, zr + 0.5 + (R2() - 0.5) * 0.5); o.scale.setScalar(0.7 + R2()); o.rotation.set(R2() * 3, R2() * 3, 0); o.updateMatrix(); leaves.setMatrixAt(k, o.matrix); }
          for (let k = 0; k < 40; k++) { o.position.set(x + (R2() - 0.5) * 0.45, y0 + 0.62 + R2() * 0.16, zr + 0.5 + (R2() - 0.5) * 0.45); o.scale.setScalar(0.8 + R2() * 0.6); o.updateMatrix(); blooms.setMatrixAt(k, o.matrix); }
          g.add(leaves, blooms);
        }
      }
      if (wall) {
        // bougainvillea spilling over the wall
        const bg = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.05, 0), mat(0xb3205e, 0.8), 420);
        const o = new THREE.Object3D(); const R = rng(5);
        for (let i = 0; i < 420; i++) { o.position.set(2.15 + R() * 0.5, y0 + 0.5 + R() * 0.9 - (R() < 0.3 ? 0.4 : 0), zr + (R() - 0.5) * 0.4); o.scale.setScalar(0.6 + R()); o.updateMatrix(); bg.setMatrixAt(i, o.matrix); }
        g.add(bg);
      }
    } else if (id === 'bigsur' || id === 'kamakura') {
      const wood = id === 'bigsur' ? 0x5b3a26 : 0x4a3426;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(wdt, 0.08, 0.12), mat(wood, 0.7)); rail.position.set(0, y0 + 0.95, zr); g.add(rail);
      const rail2 = new THREE.Mesh(new THREE.BoxGeometry(wdt, 0.06, 0.06), mat(wood, 0.7)); rail2.position.set(0, y0 + 0.5, zr); g.add(rail2);
      for (let i = 0; i < 6; i++) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.0, 0.1), mat(wood)); p.position.set(-wdt / 2 + 0.05 + i * (wdt - 0.1) / 5, y0 + 0.5, zr); g.add(p); }
      if (id === 'kamakura') {
        // potted black pine (bonsai-ish)
        const pot = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.3), mat(0x2b3a4a, 0.4)); pot.position.set(1.4, y0 + 0.1, zr + 0.6); g.add(pot);
        const tr = new THREE.Mesh(this.trees.conifer, new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x355a2a, roughness: 0.9 })); tr.scale.setScalar(0.9); tr.position.set(1.4, y0 + 0.15, zr + 0.6); g.add(tr);
      }
    } else {
      // dry-stone wall
      const R = rng(3);
      const st = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.16, 0), mat(0x7e7a72, 1), 200);
      const o = new THREE.Object3D();
      for (let i = 0; i < 200; i++) { o.position.set(-wdt / 2 + (i % 25) / 24 * wdt + (R() - 0.5) * 0.08, y0 + 0.12 + Math.floor(i / 25) * 0.11, zr + (R() - 0.5) * 0.1); o.rotation.set(R() * 3, R() * 3, R() * 3); o.scale.set(1 + R() * 0.6, 0.7, 1); o.updateMatrix(); st.setMatrixAt(i, o.matrix); }
      g.add(st);
      slab.material = mat(0x5e7a3a, 1);
    }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    parent.add(g);
  }

  update(dt, t, night) {
    this.nightU.value = night;
    this.timeU.value = t;
    for (const f of this.dynamic) f(dt, t);
  }
}
