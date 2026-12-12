// Birds: instanced, wing-flapping in the vertex shader; flight paths are cheap parametric loops
// (soaring circles, coastal fly-bys, formation lines). Species per location.
import * as THREE from 'three';
import { rng, lerp, clamp } from './util.js';

const SPECIES = {
  gulls: { n: 26, span: 1.3, body: 0xf2f2ee, wing: 0xd6d8dc, tip: 0x2a2a2a, flap: 3.2, glide: 0.55, alt: [8, 140], rad: [40, 400], dist: [60, 900] },
  pelicans: { n: 14, span: 2.2, body: 0x6f6a62, wing: 0x5e5a54, tip: 0x2a2826, flap: 1.6, glide: 0.7, alt: [4, 10], rad: [0, 0], dist: [200, 900], line: true },
  kites: { n: 9, span: 1.6, body: 0x5a4636, wing: 0x4d3b2c, tip: 0x2a2018, flap: 2.0, glide: 0.92, alt: [40, 220], rad: [60, 260], dist: [120, 900] },
  oystercatchers: { n: 18, span: 0.8, body: 0x151515, wing: 0x1a1a1a, tip: 0xf0f0f0, flap: 6.5, glide: 0.15, alt: [2, 6], rad: [0, 0], dist: [150, 700], line: true },
};

function birdGeometry() {
  // body + two wings; aWing marks wing vertices (signed distance from body)
  const pos = [], wing = [], col = [];
  const tri = (a, b, c, w, cc) => { pos.push(...a, ...b, ...c); wing.push(...w); for (let i = 0; i < 3; i++) col.push(cc); };
  // body (diamond)
  const nose = [0, 0, 0.32], tail = [0, 0, -0.32], top = [0, 0.05, 0], bot = [0, -0.05, 0], l = [-0.06, 0, 0], r = [0.06, 0, 0];
  for (const [a, b] of [[l, top], [top, r], [r, bot], [bot, l]]) { tri(nose, a, b, [0, 0, 0], 0); tri(tail, b, a, [0, 0, 0], 0); }
  // tail fan
  tri([0, 0, -0.25], [-0.09, 0, -0.42], [0.09, 0, -0.42], [0, 0, 0], 0);
  // wings: inner + outer (tip) panels per side
  for (const s of [-1, 1]) {
    const root0 = [0.05 * s, 0, 0.1], root1 = [0.05 * s, 0, -0.08];
    const mid0 = [0.28 * s, 0, 0.06], mid1 = [0.28 * s, 0, -0.1];
    const tip = [0.5 * s, 0, -0.06];
    tri(root0, mid0, root1, [0, 0.28, 0], 1); tri(mid0, mid1, root1, [0.28, 0.28, 0], 1);
    tri(mid0, tip, mid1, [0.28, 0.5, 0.28], 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(col, 1));
  g.computeVertexNormals();
  return g;
}

export class Birds {
  constructor() {
    this.group = new THREE.Group();
    this.geo = birdGeometry();
    this.mesh = null;
    this.list = [];
    this.timeU = { value: 0 };
  }

  setSpecies(kind, F, seed = 1) {
    if (this.mesh) { this.group.remove(this.mesh); this.mesh.material.dispose(); }
    const S = SPECIES[kind] || SPECIES.gulls;
    this.S = S;
    const R = rng(seed);
    const n = S.n;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide });
    const phase = new Float32Array(n * 2);
    const U = this.timeU;
    const cBody = new THREE.Color(S.body), cWing = new THREE.Color(S.wing), cTip = new THREE.Color(S.tip);
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = U;
      sh.uniforms.uBody = { value: cBody }; sh.uniforms.uWingC = { value: cWing }; sh.uniforms.uTip = { value: cTip };
      sh.vertexShader = 'uniform float uTime; attribute float aWing; attribute float aPart; attribute vec2 aPhase; varying float vPart;\n' +
        sh.vertexShader.replace('#include <begin_vertex>', `
        vec3 transformed = position;
        vPart = aPart;
        float flapOn = aPhase.y;
        float a = sin(uTime * ${S.flap.toFixed(2)} * 6.2831 + aPhase.x) * 0.75 * flapOn + (1.0 - flapOn) * 0.12;
        float s = sign(position.x);
        float ang = a * (aWing > 0.3 ? 1.35 : 1.0);
        transformed.y += sin(ang) * aWing;
        transformed.x = s * (abs(position.x) - aWing * (1.0 - cos(ang)) * 0.6);
        `).replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>');
      sh.fragmentShader = 'uniform vec3 uBody; uniform vec3 uWingC; uniform vec3 uTip; varying float vPart;\n' + sh.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        diffuseColor.rgb = vPart < 0.5 ? uBody : (vPart < 1.5 ? uWingC : uTip);`);
    };
    const mesh = new THREE.InstancedMesh(this.geo, mat, n);
    this.geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 2));
    mesh.frustumCulled = false;
    this.mesh = mesh;
    this.group.add(mesh);
    this.list = [];
    for (let i = 0; i < n; i++) {
      const d = lerp(S.dist[0], S.dist[1], R());
      const a = (R() - 0.5) * 1.6;
      const cx = Math.sin(a) * d, cz = -Math.cos(a) * d;
      const b = {
        cx, cz, alt: lerp(S.alt[0], S.alt[1], R()), rad: lerp(S.rad[0], S.rad[1], R()) || 0,
        w: (R() < 0.5 ? -1 : 1) * lerp(0.08, 0.2, R()) * (S.line ? 1 : 30 / Math.max(30, lerp(S.rad[0], S.rad[1], R()))),
        th: R() * 6.28, ph: R() * 6.28, flapT: R() * 5, flapping: R() < 0.5, scale: S.span * lerp(0.85, 1.1, R()),
        lineIdx: i, close: !S.line && i < 3,
      };
      if (b.close) { b.rad = 18 + R() * 16; b.cx = (R() - 0.5) * 30; b.cz = -30 - R() * 30; b.alt = -3 + R() * 10; b.w = 0.35 * (R() < 0.5 ? -1 : 1); }
      this.list.push(b);
    }
    // line formations
    if (S.line) {
      const groups = 2;
      this.list.forEach((b, i) => {
        const gI = i % groups;
        b.gI = gI; b.slot = Math.floor(i / groups);
        b.speed = kind === 'pelicans' ? 11 : 16;
        b.lineZ = -260 - gI * 380; b.lineAlt = S.alt[0] + gI * 4;
      });
    }
    this.kind = kind;
    this.F = F;
  }

  update(dt, t, elev, visible) {
    if (!this.mesh) return;
    this.timeU.value = t;
    this.mesh.visible = visible > 0.02;
    if (!this.mesh.visible) return;
    const o = new THREE.Object3D();
    const ph = this.geo.attributes.aPhase;
    const S = this.S;
    this.list.forEach((b, i) => {
      let x, y, z, hx, hz;
      if (S.line) {
        const L = 5200, travel = ((t * b.speed + b.gI * 1700) % L) - L / 2;
        const dir = b.gI ? -1 : 1;
        x = dir * travel - b.slot * 9 * dir;
        z = b.lineZ + b.slot * 4 + Math.sin(t * 0.1 + b.gI) * 40;
        y = b.lineAlt + Math.sin(t * 0.4 + b.slot) * 1.2 - elev;
        hx = dir; hz = 0;
        b.flapping = ((t * 0.5 + b.slot * 0.4) % 4) < (S.glide < 0.5 ? 3.6 : 1.6);
      } else {
        b.th += b.w * dt;
        x = b.cx + Math.cos(b.th) * b.rad;
        z = b.cz + Math.sin(b.th) * b.rad * 0.7;
        y = b.alt + Math.sin(b.th * 2 + b.ph) * 6 - elev * (b.close ? 0 : 1);
        if (b.close) y = b.alt;
        hx = -Math.sin(b.th) * Math.sign(b.w); hz = Math.cos(b.th) * 0.7 * Math.sign(b.w);
        b.flapT -= dt;
        if (b.flapT < 0) { b.flapping = !b.flapping && Math.random() > S.glide * 0.6; b.flapT = b.flapping ? 1 + Math.random() * 2.5 : 2 + Math.random() * 6 * S.glide; }
      }
      o.position.set(x, y, z);
      o.rotation.set(0, Math.atan2(hx, hz), 0);
      o.rotateZ(S.line ? 0 : -Math.sign(b.w) * 0.35);
      o.scale.setScalar(b.scale);
      o.updateMatrix();
      this.mesh.setMatrixAt(i, o.matrix);
      const cur = ph.getY(i);
      ph.setXY(i, b.ph, lerp(cur, b.flapping ? 1 : 0, clamp(dt * 3, 0, 1)));
    });
    ph.needsUpdate = true;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
