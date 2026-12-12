// Halcyon No. 5 — a front-strike typebar typewriter, modelled part by part:
// enamel body, glass-topped keys on levers, a 43-bar segment basket, bichrome ribbon on two spools,
// a sliding carriage with rubber platen, knobs, paper table, bail and return lever.
// Units are metres; +z faces the typist.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { keyAtlas, goldDecal, smudge, brushed } from './textures.js';
import { Sheet, PW, PH, PITCH_PX, LINE_PX, COLS, PITCH_M, DPI } from './paper.js';
import { clamp, lerp, easeOut, easeInOut, rng, canvas, canvasTex } from './util.js';

const ROWS = [
  [['1', '!'], ['2', '@'], ['3', '#'], ['4', '$'], ['5', '%'], ['6', '¢'], ['7', '&'], ['8', '*'], ['9', '('], ['0', ')'], ['-', '_'], ['=', '+']],
  [['q', 'Q'], ['w', 'W'], ['e', 'E'], ['r', 'R'], ['t', 'T'], ['y', 'Y'], ['u', 'U'], ['i', 'I'], ['o', 'O'], ['p', 'P'], ['½', '¼']],
  [['a', 'A'], ['s', 'S'], ['d', 'D'], ['f', 'F'], ['g', 'G'], ['h', 'H'], ['j', 'J'], ['k', 'K'], ['l', 'L'], [';', ':'], ["'", '"']],
  [['z', 'Z'], ['x', 'X'], ['c', 'C'], ['v', 'V'], ['b', 'B'], ['n', 'N'], ['m', 'M'], [',', ','], ['.', '.'], ['/', '?']],
];
const ROW_OFF = [-0.006, 0.0, 0.0045, 0.0115];
const KEY_DX = 0.0205;
const rowZ = (r) => 0.040 + r * 0.0215;
const rowY = (r) => 0.113 - r * 0.0132;

// platen and printing geometry (carriage-local == machine-local except x)
export const PLATEN = { cy: 0.156, cz: -0.074, r: 0.0195, len: 0.31 };
const PRINT = new THREE.Vector3(0, PLATEN.cy - 0.0025, PLATEN.cz + PLATEN.r + 0.0004);
const SEG_R = 0.046, BAR_L = 0.089;
const SEG_H = Math.sqrt(BAR_L * BAR_L - SEG_R * SEG_R);
const SEG_C = new THREE.Vector3(0, PRINT.y - SEG_H, PRINT.z);
const REST_A = 13 * Math.PI / 180;
const STRIKE_A = -(Math.PI - Math.atan2(SEG_H, SEG_R));

export function makeMaterials(envMap) {
  const smudgeR = smudge(512, 55, 70);
  const brushR = brushed(512);
  const m = {
    enamel: new THREE.MeshPhysicalMaterial({ color: 0x0c0c0e, roughness: 0.3, roughnessMap: smudgeR, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.07, envMap }),
    enamelInner: new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.7, envMap, envMapIntensity: 0.4 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xdcdcde, metalness: 1, roughness: 0.2, roughnessMap: brushR, envMap, envMapIntensity: 0.7 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x9fa2a6, metalness: 1, roughness: 0.34, envMap }),
    brass: new THREE.MeshStandardMaterial({ color: 0xd3a85a, metalness: 1, roughness: 0.28, roughnessMap: brushR, envMap }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x101011, roughness: 0.62, envMap, envMapIntensity: 0.5 }),
    bakelite: new THREE.MeshPhysicalMaterial({ color: 0x120c09, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2, envMap }),
    felt: new THREE.MeshStandardMaterial({ color: 0x1b2a1f, roughness: 1, envMap, envMapIntensity: 0.2 }),
    ribbonK: new THREE.MeshStandardMaterial({ color: 0x111113, roughness: 0.8, side: THREE.DoubleSide, envMap, envMapIntensity: 0.3 }),
    ribbonR: new THREE.MeshStandardMaterial({ color: 0x8a1318, roughness: 0.8, side: THREE.DoubleSide, envMap, envMapIntensity: 0.3 }),
    keyGlass: null,
  };
  return m;
}

export class Typewriter {
  constructor({ envMap, doc }) {
    this.doc = doc;
    this.group = new THREE.Group();
    this.group.name = 'typewriter';
    this.m = makeMaterials(envMap);
    this.interactive = [];
    this.anims = [];
    this.keys = new Map(); // char -> key record
    this.keyList = [];
    this.bars = [];
    this.shift = 0; this.shiftTarget = 0; this.shiftLock = false;
    this.ink = 'k';
    this.font = 0;
    this.col = doc.page.col;
    this.colVis = this.col;
    this.platenAngle = 0;
    this.vStrikeVis = null;
    this.vibr = 0;
    this.listeners = {};
    this._buildBody();
    this._buildKeys();
    this._buildBasket();
    this._buildRibbon();
    this._buildCarriage();
    this._syncCarriage(true);
  }

  on(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  emit(ev, ...a) { (this.listeners[ev] || []).forEach((f) => f(...a)); }

  // ------------------------------------------------------------------ body
  _buildBody() {
    const g = this.group, m = this.m;
    // side panels from a profile (z,y) extruded along x
    const prof = [
      [0.156, 0.010], [0.159, 0.030], [0.150, 0.042], [0.100, 0.072], [0.036, 0.108], [-0.010, 0.120],
      [-0.070, 0.126], [-0.140, 0.126], [-0.156, 0.112], [-0.158, 0.010],
    ];
    const shape = new THREE.Shape();
    prof.forEach(([z, y], i) => i ? shape.lineTo(-z, y) : shape.moveTo(-z, y));
    const sideGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.0035, bevelSize: 0.0035, bevelSegments: 4, curveSegments: 8 });
    sideGeo.rotateY(Math.PI / 2);
    for (const sx of [-1, 1]) {
      const s = new THREE.Mesh(sideGeo, m.enamel);
      s.position.x = sx > 0 ? 0.152 : -0.168;
      s.castShadow = s.receiveShadow = true;
      g.add(s);
    }
    // inner block that hides the mechanism behind the deck
    const inner = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.11, 0.105), m.enamelInner);
    inner.position.set(0, 0.066, -0.104); g.add(inner);
    // base plate
    const base = new THREE.Mesh(new RoundedBoxGeometry(0.345, 0.012, 0.32, 3, 0.004), m.enamel);
    base.position.set(0, 0.012, 0.0); base.castShadow = base.receiveShadow = true; g.add(base);
    // keyboard well floor (dark, between key rows)
    const well = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.13), m.enamelInner);
    well.rotation.x = -Math.PI / 2 + 0.52; well.position.set(0, 0.07, 0.07); g.add(well);
    // basket floor
    const bfloor = new THREE.Mesh(new THREE.CircleGeometry(0.15, 40, 0, Math.PI), m.enamelInner);
    bfloor.rotation.x = -Math.PI / 2; bfloor.rotation.z = Math.PI; bfloor.position.set(0, 0.035, SEG_C.z); g.add(bfloor);
    // front apron (sloped) with gold lettering
    const apron = new THREE.Mesh(new RoundedBoxGeometry(0.306, 0.05, 0.008, 3, 0.003), m.enamel);
    apron.position.set(-0.008 + 0.008, 0.050, 0.140);
    apron.rotation.x = -0.72; apron.castShadow = apron.receiveShadow = true; g.add(apron);
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.0375),
      new THREE.MeshStandardMaterial({ map: goldDecal('Halcyon', 1024, 256, { sub: '·  No. 5  ·' }), transparent: true, metalness: 0.9, roughness: 0.3, envMap: this.m.chrome.envMap, polygonOffset: true, polygonOffsetFactor: -2 }));
    decal.position.set(0, 0.050 + Math.cos(0.72) * 0.0045, 0.140 + Math.sin(0.72) * 0.0045);
    decal.rotation.x = -0.72; g.add(decal);
    // pinstripe on side panels
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xd3a85a, metalness: 0.9, roughness: 0.35, envMap: this.m.chrome.envMap });
    for (const sx of [-1, 1]) {
      const pts = prof.slice(1, 8).map(([z, y]) => new THREE.Vector3(sx * 0.1717, y - 0.008, z - 0.004 * Math.sign(z)));
      const curve = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.0005, 4), stripeMat);
      g.add(tube);
    }
    // top deck with the basket opening
    const deck = new THREE.Shape();
    const zc = -0.040, rr = 0.088;
    deck.moveTo(-0.152, 0.02);
    deck.lineTo(-0.152, -0.155);
    deck.lineTo(0.152, -0.155);
    deck.lineTo(0.152, 0.02);
    deck.lineTo(rr, 0.02);
    for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI; deck.lineTo(rr * Math.cos(a), zc - rr * Math.sin(a) * 0.9); }
    deck.lineTo(-rr, 0.02);
    deck.closePath();
    const deckGeo = new THREE.ExtrudeGeometry(deck, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 3 });
    deckGeo.rotateX(Math.PI / 2);
    const deckM = new THREE.Mesh(deckGeo, m.enamel);
    deckM.position.y = 0.121; deckM.castShadow = deckM.receiveShadow = true;
    g.add(deckM);
    // ribbon-colour selector (small lever, right shoulder)
    const sel = new THREE.Group();
    const selArm = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.003, 0.022), m.chrome);
    selArm.position.z = 0.011;
    const selKnob = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 16, 12), m.bakelite);
    selKnob.position.z = 0.022;
    sel.add(selArm, selKnob);
    sel.position.set(0.132, 0.128, 0.0);
    const dot = (c, x) => { const d = new THREE.Mesh(new THREE.CircleGeometry(0.0028, 16), new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 })); d.rotation.x = -Math.PI / 2; d.position.set(x, 0.1255, 0.026); g.add(d); };
    dot(0x0c0c0c, 0.124); dot(0x9c1a1e, 0.140);
    g.add(sel);
    this.selector = sel;
    selKnob.userData = { act: 'ink', hint: 'Ribbon colour' };
    this.interactive.push(selKnob);
    // feet
    for (const [x, z] of [[-0.14, 0.13], [0.14, 0.13], [-0.14, -0.13], [0.14, -0.13]]) {
      const f = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.008, 20), m.rubber);
      f.position.set(x, 0.004, z); g.add(f);
    }
  }

  // ------------------------------------------------------------------ keys
  _buildKeys() {
    const labels = [];
    const specs = [];
    ROWS.forEach((row, r) => row.forEach((pair, i) => {
      const x = (i - (row.length - 1) / 2) * KEY_DX + ROW_OFF[r];
      const lab = /[a-z]/.test(pair[0]) ? pair[1] : [pair[1], pair[0]];
      specs.push({ r, x, chars: pair, label: lab, radius: 0.0074 });
      labels.push(lab);
    }));
    const fn = [
      { id: 'shiftL', label: 'SHIFT', r: 3, x: -0.128, radius: 0.0082 },
      { id: 'shiftR', label: 'SHIFT', r: 3, x: 0.134, radius: 0.0082 },
      { id: 'lock', label: 'SHIFT LOCK', r: 2, x: -0.121, radius: 0.0078 },
      { id: 'tab', label: 'TAB', r: 1, x: -0.117, radius: 0.0074 },
      { id: 'back', label: 'BACK SPACE', r: 0, x: 0.128, radius: 0.0074 },
      { id: 'mar', label: 'MAR REL', r: 1, x: 0.117, radius: 0.0074 },
    ];
    fn.forEach((f) => { specs.push(f); labels.push(f.label); });
    const atlas = keyAtlas(labels, 128);
    this.m.keyGlass = new THREE.MeshPhysicalMaterial({ map: atlas.tex, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.12, envMap: this.m.chrome.envMap, envMapIntensity: 0.45, specularIntensity: 0.35 });
    const ringGeo = new THREE.CylinderGeometry(1, 1, 1, 32, 1, true);
    const ringLip = new THREE.TorusGeometry(1, 0.08, 8, 32);
    ringLip.rotateX(Math.PI / 2);
    const stemGeo = new THREE.CylinderGeometry(0.0011, 0.0011, 1, 6);
    const leverGeo = new THREE.BoxGeometry(0.0016, 0.0024, 1);
    specs.forEach((s, idx) => {
      const key = new THREE.Group();
      const y = rowY(s.r), z = rowZ(s.r);
      key.position.set(s.x, y, z);
      // glass top with legend from atlas cell
      const cap = new THREE.CircleGeometry(s.radius, 32);
      const uv = cap.attributes.uv;
      const cx = idx % atlas.cols, cy = Math.floor(idx / atlas.cols);
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i), v = uv.getY(i);
        uv.setXY(i, (cx + 0.08 + u * 0.84) / atlas.cols, 1 - (cy + 0.08 + (1 - v) * 0.84) / atlas.rows);
      }
      const top = new THREE.Mesh(cap, this.m.keyGlass);
      top.rotation.x = -Math.PI / 2 + 0.08; top.position.y = 0.0022;
      const ring = new THREE.Mesh(ringGeo, this.m.chrome);
      ring.scale.set(s.radius + 0.0006, 0.0042, s.radius + 0.0006);
      const lip = new THREE.Mesh(ringLip, this.m.chrome);
      lip.scale.setScalar(s.radius + 0.0004); lip.position.y = 0.0021; lip.rotation.x = 0.08;
      const back = new THREE.Mesh(new THREE.CircleGeometry(s.radius + 0.0006, 24), this.m.enamelInner);
      back.rotation.x = Math.PI / 2; back.position.y = -0.0021;
      const stemLen = y - 0.045;
      const stem = new THREE.Mesh(stemGeo, this.m.steel);
      stem.scale.y = stemLen; stem.position.y = -stemLen / 2 - 0.002;
      key.add(top, ring, lip, back, stem);
      [top, ring, lip].forEach((o) => { o.castShadow = true; o.receiveShadow = true; });
      this.group.add(key);
      // lever to the comb (static, passes under deck)
      const lev = new THREE.Mesh(leverGeo, this.m.steel);
      const L = z + 0.02;
      lev.scale.z = L; lev.position.set(s.x, 0.046 + (3 - s.r) * 0.0015, z - L / 2);
      this.group.add(lev);
      const rec = { obj: key, base: y, chars: s.chars || null, id: s.id || null, depth: 0, t: 1, r: s.r };
      top.userData = { act: 'key', key: rec, hint: null };
      this.interactive.push(top);
      this.keyList.push(rec);
      if (s.chars) { this.keys.set(s.chars[0], { rec, shift: false }); this.keys.set(s.chars[1], { rec, shift: s.chars[0] !== s.chars[1] }); }
      if (s.id) this.keys.set('#' + s.id, { rec, shift: false });
    });
    // space bar
    const sb = new THREE.Group();
    const bar = new THREE.Mesh(new RoundedBoxGeometry(0.17, 0.006, 0.010, 3, 0.0025), this.m.bakelite);
    const armGeo = new THREE.BoxGeometry(0.003, 0.003, 0.05);
    for (const sx of [-1, 1]) { const a = new THREE.Mesh(armGeo, this.m.steel); a.position.set(sx * 0.07, -0.006, -0.024); a.rotation.x = 0.45; sb.add(a); }
    sb.add(bar);
    sb.position.set(0, 0.062, 0.136);
    bar.castShadow = true;
    this.group.add(sb);
    const sbRec = { obj: sb, base: 0.062, chars: [' ', ' '], id: 'space', depth: 0, t: 1 };
    bar.userData = { act: 'key', key: sbRec };
    this.interactive.push(bar);
    this.keys.set(' ', { rec: sbRec, shift: false });
    this.keyList.push(sbRec);
    // comb plate the levers vanish into
    const comb = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.012, 0.006), this.m.enamel);
    comb.position.set(0, 0.052, 0.018); comb.rotation.x = 0.3; this.group.add(comb);
  }

  // ------------------------------------------------------------------ typebar basket
  _buildBasket() {
    const basket = new THREE.Group();
    this.basket = basket;
    this.group.add(basket);
    const charKeys = this.keyList.filter((k) => k.chars && k.id !== 'space');
    // interleave like real linkages: sort by x, then assign around the arc
    const sorted = [...charKeys].sort((a, b) => a.obj.position.x - b.obj.position.x || a.r - b.r);
    const n = sorted.length, span = 78 * Math.PI / 180;
    const barGeo = new THREE.BoxGeometry(0.0017, 0.0032, BAR_L * 0.92);
    barGeo.translate(0, 0, BAR_L * 0.46);
    const neck = new THREE.BoxGeometry(0.0022, 0.0045, 0.012);
    neck.translate(0, 0.0012, BAR_L - 0.008);
    const slug = new THREE.BoxGeometry(0.0042, 0.0072, 0.0035);
    slug.translate(0, 0.0, BAR_L - 0.0005);
    const merged = mergeGeometries([barGeo, neck, slug]);
    sorted.forEach((rec, i) => {
      const th = -span + (i / (n - 1)) * span * 2;
      const pivot = new THREE.Group();
      pivot.position.set(SEG_C.x + Math.sin(th) * SEG_R, SEG_C.y, SEG_C.z + Math.cos(th) * SEG_R);
      pivot.rotation.y = th;
      const swing = new THREE.Group();
      swing.rotation.x = REST_A;
      const b = new THREE.Mesh(merged, this.m.steel);
      b.castShadow = true;
      swing.add(b); pivot.add(swing); basket.add(pivot);
      const bar = { swing, phase: 0, active: false, t: 0, rec, struck: false };
      rec.bar = bar;
      this.bars.push(bar);
    });
    // segment (slotted arc) and felt rest
    const seg = new THREE.Mesh(new THREE.TorusGeometry(SEG_R, 0.0045, 10, 64, span * 2 + 0.2), this.m.steel);
    seg.rotation.x = Math.PI / 2; seg.rotation.z = Math.PI / 2 - span - 0.1;
    seg.position.copy(SEG_C); seg.position.y -= 0.002; basket.add(seg);
    const restR = SEG_R + BAR_L * Math.cos(REST_A) - 0.004;
    const felt = new THREE.Mesh(new THREE.TorusGeometry(restR, 0.003, 6, 64, span * 2 + 0.25), this.m.felt);
    felt.rotation.x = Math.PI / 2; felt.rotation.z = Math.PI / 2 - span - 0.12;
    felt.position.set(SEG_C.x, SEG_C.y - BAR_L * Math.sin(REST_A) - 0.0045, SEG_C.z); this.group.add(felt);
    // type guide fork at the printing point
    const guide = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.004, 0.003), this.m.chrome);
    guide.position.set(0, PRINT.y - 0.0105, PRINT.z - 0.002); this.group.add(guide);
  }

  // ------------------------------------------------------------------ ribbon
  _buildRibbon() {
    const m = this.m;
    this.spools = [];
    for (const sx of [-1, 1]) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.026, 0.012, 40, 1, true), m.chrome);
      cup.position.set(sx * 0.103, 0.130, -0.03);
      const floor = new THREE.Mesh(new THREE.CircleGeometry(0.026, 40), m.chrome);
      floor.rotation.x = -Math.PI / 2; floor.position.set(sx * 0.103, 0.1245, -0.03);
      const spool = new THREE.Group();
      const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.0128, 40), new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.85 }));
      const redBand = new THREE.Mesh(new THREE.CylinderGeometry(0.01902, 0.01902, 0.006, 40, 1, true), m.ribbonR);
      redBand.position.y = -0.0032;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.0135, 16), m.steel);
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.0005, 0.002), m.steel);
      spoke.position.y = 0.0068;
      spool.add(reel, redBand, hub, spoke);
      spool.position.set(sx * 0.103, 0.1315, -0.03);
      this.group.add(cup, floor, spool);
      this.spools.push(spool);
    }
    // ribbon runs from each spool to the vibrator in front of the printing point
    const mkStrip = (x0, z0, x1, z1, mat, y0, h) => {
      const geo = new THREE.PlaneGeometry(1, h);
      const mesh = new THREE.Mesh(geo, mat);
      const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
      mesh.scale.x = L;
      mesh.position.set((x0 + x1) / 2, y0, (z0 + z1) / 2);
      mesh.rotation.y = -Math.atan2(dz, dx);
      return mesh;
    };
    const vz = PRINT.z + 0.0035;
    for (const sx of [-1, 1]) {
      this.group.add(mkStrip(sx * 0.084, -0.022, sx * 0.012, vz, m.ribbonK, 0.1395, 0.0065));
      this.group.add(mkStrip(sx * 0.084, -0.022, sx * 0.012, vz, m.ribbonR, 0.1335, 0.0058));
    }
    // vibrator: carries a short ribbon span up in front of the type slug at each strike
    const vib = new THREE.Group();
    const span = new THREE.Mesh(new THREE.PlaneGeometry(0.024, 0.0065), m.ribbonK);
    span.position.y = 0.0032;
    const spanR = new THREE.Mesh(new THREE.PlaneGeometry(0.024, 0.0058), m.ribbonR);
    spanR.position.y = -0.003;
    const fork = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.0016, 0.0012), m.chrome);
    fork.position.y = -0.0068;
    vib.add(span, spanR, fork);
    vib.position.set(0, PRINT.y - 0.0115, vz);
    this.vibBaseY = vib.position.y;
    this.vibrator = vib;
    this.group.add(vib);
  }

  // ------------------------------------------------------------------ carriage
  _buildCarriage() {
    const m = this.m;
    const car = new THREE.Group();
    this.carriage = car;
    this.group.add(car);
    const { cy, cz, r, len } = PLATEN;
    // platen + knobs rotate together
    const roll = new THREE.Group();
    roll.position.set(0, cy, cz);
    const platen = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 64), m.rubber);
    platen.rotation.z = Math.PI / 2; platen.castShadow = platen.receiveShadow = true;
    roll.add(platen);
    const knobGeo = (() => {
      const pts = [];
      for (let i = 0; i <= 16; i++) { const t = i / 16; pts.push(new THREE.Vector2(0.004 + 0.0145 * Math.sin(t * Math.PI) ** 0.35, t * 0.02 - 0.01)); }
      const lathe = new THREE.LatheGeometry(pts, 48);
      // knurling
      const p = lathe.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x);
        const k = 1 + 0.035 * Math.max(0, Math.cos(a * 24));
        p.setX(i, x * k); p.setZ(i, z * k);
      }
      lathe.computeVertexNormals();
      lathe.rotateZ(Math.PI / 2);
      return lathe;
    })();
    for (const sx of [-1, 1]) {
      const knob = new THREE.Mesh(knobGeo, m.bakelite);
      knob.position.x = sx * (len / 2 + 0.028); knob.castShadow = true;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.003, 24), m.chrome);
      cap.rotation.z = Math.PI / 2; cap.position.x = sx * (len / 2 + 0.0395);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.03, 12), m.chrome);
      shaft.rotation.z = Math.PI / 2; shaft.position.x = sx * (len / 2 + 0.01);
      roll.add(knob, cap, shaft);
      knob.userData = { act: 'knob', dir: sx, hint: 'Roll the platen' };
      this.interactive.push(knob);
    }
    car.add(roll);
    this.roll = roll;
    // end plates
    for (const sx of [-1, 1]) {
      const plate = new THREE.Mesh(new RoundedBoxGeometry(0.006, 0.05, 0.07, 2, 0.002), m.enamel);
      plate.position.set(sx * (len / 2 + 0.003), cy - 0.01, cz - 0.01); plate.castShadow = true;
      car.add(plate);
    }
    // carriage rails
    const rail = new THREE.Mesh(new RoundedBoxGeometry(len + 0.02, 0.01, 0.014, 2, 0.003), m.chrome);
    rail.position.set(0, cy - 0.028, cz - 0.03); car.add(rail);
    const rail2 = new THREE.Mesh(new RoundedBoxGeometry(len + 0.03, 0.006, 0.01, 2, 0.002), m.enamel);
    rail2.position.set(0, cy - 0.022, cz - 0.012); car.add(rail2);
    // margin stops
    for (const x of [-0.1, 0.12]) { const ms = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.009, 0.012), m.chrome); ms.position.set(x, cy - 0.019, cz - 0.03); car.add(ms); }
    // paper table (curved, leaning back) with brand plate
    const tableShape = [];
    for (let i = 0; i <= 12; i++) { const t = i / 12; tableShape.push(new THREE.Vector3(0, cy + 0.005 + t * 0.13, cz - r - 0.012 - t * 0.05 - t * t * 0.012)); }
    const tCurve = new THREE.CatmullRomCurve3(tableShape);
    const tPts = tCurve.getPoints(20);
    const tGeo = new THREE.BufferGeometry();
    const W = 0.27, posA = [], idx = [], uvA = [];
    tPts.forEach((p, i) => { posA.push(-W / 2, p.y, p.z, W / 2, p.y, p.z); uvA.push(0, i / 20, 1, i / 20); if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } });
    tGeo.setAttribute('position', new THREE.Float32BufferAttribute(posA, 3));
    tGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvA, 2));
    tGeo.setIndex(idx); tGeo.computeVertexNormals();
    const tableMat = m.enamel.clone(); tableMat.side = THREE.DoubleSide;
    const table = new THREE.Mesh(tGeo, tableMat);
    table.castShadow = table.receiveShadow = true;
    car.add(table);
    // paper sheet
    this.sheet = new Sheet(PLATEN);
    car.add(this.sheet.mesh);
    // paper bail with rollers sits on the leaf just above the printing line
    const bail = new THREE.Group();
    const bailRod = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0016, len - 0.02, 12), m.chrome);
    bailRod.rotation.z = Math.PI / 2;
    bail.add(bailRod);
    for (const x of [-0.06, 0.06]) { const rl = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.014, 20), m.rubber); rl.rotation.z = Math.PI / 2; rl.position.x = x; bail.add(rl); }
    for (const sx of [-1, 1]) { const arm = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.003, 0.05), m.chrome); arm.position.set(sx * (len / 2 - 0.012), -0.016, -0.022); arm.rotation.x = -0.9; bail.add(arm); }
    const [by, bz] = this.sheet._at(0.031);
    bail.position.set(0, by, bz + 0.0045);
    car.add(bail);
    // card holder / alignment scale in front of the printing point
    const scaleTex = (() => {
      const c = canvas(2048, 64), ctx = c.getContext('2d');
      ctx.fillStyle = '#e8e4da'; ctx.fillRect(0, 0, 2048, 64);
      ctx.fillStyle = '#222'; ctx.font = '600 22px Georgia';
      for (let i = 0; i <= 100; i++) { const x = i * 2048 / 100; ctx.fillRect(x, 0, 2, i % 5 ? 14 : 26); if (i % 10 === 0) ctx.fillText(String(i), x + 3, 52); }
      return canvasTex(c);
    })();
    const scale = new THREE.Mesh(new THREE.BoxGeometry(len - 0.02, 0.006, 0.0012), [m.chrome, m.chrome, m.chrome, m.chrome, new THREE.MeshStandardMaterial({ map: scaleTex, roughness: 0.5, metalness: 0.2 }), m.chrome]);
    scale.position.set(0, PRINT.y - 0.018, PRINT.z + 0.005);
    scale.rotation.x = -0.35;
    car.add(scale);
    // carriage return lever (left end)
    const lever = new THREE.Group();
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.002, 0.085, 10), m.chrome);
    arm.rotation.z = Math.PI / 2; arm.position.x = -0.04;
    const arm2 = new THREE.Mesh(new THREE.CylinderGeometry(0.002, 0.0028, 0.03, 10), m.chrome);
    arm2.position.set(-0.084, 0.008, 0.004); arm2.rotation.z = 0.6;
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.006, 16, 12), m.bakelite);
    tip.scale.set(1.2, 0.8, 1); tip.position.set(-0.092, 0.017, 0.006);
    lever.add(arm, arm2, tip);
    lever.position.set(-len / 2 - 0.008, cy + 0.022, cz + 0.012);
    lever.rotation.y = 0.65; lever.rotation.z = 0.15;
    lever.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData = { act: 'return', hint: 'Carriage return' }; this.interactive.push(o); } });
    car.add(lever);
    this.lever = lever; this.leverRest = lever.rotation.y;
  }

  // ------------------------------------------------------------------ behaviour
  get page() { return this.doc.page; }

  setInk(k) { this.ink = k; this.selector.rotation.y = k === 'r' ? -0.5 : 0.3; }

  _printLineV() { return (this.page.line - 9) / PH; }

  _syncCarriage(snap) {
    if (snap) { this.colVis = this.col; this.vStrikeVis = this._printLineV(); }
    this.carriage.position.x = -(this.colVis + 0.5 - COLS / 2) * PITCH_M;
    this.sheet.update(this.vStrikeVis);
  }

  // Animate a key + (optionally) its typebar. Returns the key record.
  pressKey(rec, { strike = true, shiftNeeded = false, onStrike } = {}) {
    rec.t = 0;
    rec.depth = 0.0055 + Math.random() * 0.0008;
    if (strike && rec.bar) {
      const b = rec.bar;
      // same typebar pressed again before it reached the platen (fast repeats / slow frames): land the pending strike first
      if (b.active && !b.struck && b.onStrike) { b.struck = true; b.onStrike(); }
      b.active = true; b.t = 0; b.struck = false; b.onStrike = onStrike;
    } else if (onStrike) {
      setTimeout(onStrike, 35);
    }
    return rec;
  }

  // Type one character. Returns false if the carriage is at its limit.
  type(ch, pressure = 0.7) {
    const k = this.keys.get(ch) || this.keys.get(ch.toLowerCase());
    const rec = k ? k.rec : this.keyList[Math.floor(Math.random() * 40)];
    const needShift = k ? k.shift || (ch !== ch.toLowerCase() && /[A-Z]/.test(ch)) : false;
    if (needShift && !this.shiftLock) { this.shiftTarget = 1; clearTimeout(this._shiftTO); this._shiftTO = setTimeout(() => { if (!this.shiftLock) this.shiftTarget = 0; }, 160); this.keys.get('#shiftL').rec.t = 0; this.keys.get('#shiftL').rec.depth = 0.005; }
    const col = this.col;
    const isSpace = ch === ' ';
    if (col >= COLS - 1) { this.emit('jam'); this.pressKey(rec, { strike: !isSpace }); return false; }
    this.col = col + 1;
    const page = this.page;
    const line = page.line;
    const glyph = isSpace ? null : {
      c: ch, x: col * PITCH_PX + PITCH_PX / 2, y: line, f: this.font, k: this.ink,
      s: (Math.random() * 1e9) | 0, p: clamp(pressure, 0, 1),
    };
    this.pressKey(rec, {
      strike: !isSpace,
      onStrike: () => {
        if (glyph) { page.g.push(glyph); this.sheet.strike(glyph); this.vibr = 1; }
        page.col = this.col;
        this.emit(isSpace ? 'space' : 'strike', { col: this.col, pressure, ch });
        this._escape();
        if (this.col === COLS - 8) this.emit('bell');
      },
    });
    this.emit('keydown', { ch, space: isSpace });
    return true;
  }

  _escape() {
    const from = this.colVis, to = this.col;
    this._tween('car', 0.045, (t) => { this.colVis = lerp(from, to, easeOut(t)); });
  }

  backspace() {
    const rec = this.keys.get('#back').rec;
    this.pressKey(rec, { strike: false });
    if (this.col > 0) { this.col -= 1; this.page.col = this.col; this._escape(); }
    this.emit('back');
  }

  tab() {
    const rec = this.keys.get('#tab').rec;
    this.pressKey(rec, { strike: false });
    const next = Math.min(COLS - 2, (Math.floor((this.col - 10) / 5) + 1) * 5 + 10);
    const from = this.colVis; this.col = Math.max(this.col, next); this.page.col = this.col;
    const to = this.col;
    this._tween('car', 0.18, (t) => { this.colVis = lerp(from, to, easeOut(t)); });
    this.emit('tab');
  }

  toggleShiftLock() {
    this.shiftLock = !this.shiftLock;
    this.shiftTarget = this.shiftLock ? 1 : 0;
    const rec = this.keys.get('#lock').rec; rec.t = 0; rec.depth = 0.004;
    this.emit('shift');
  }

  // carriage return + line feed
  carriageReturn(lines = 1, margin = 10) {
    const from = this.colVis;
    const dist = Math.max(0, this.col - margin);
    this.col = margin; this.page.col = margin;
    this.feed(LINE_PX * lines);
    const dur = 0.18 + Math.min(0.42, dist * 0.006);
    this._tween('car', dur, (t) => { this.colVis = lerp(from, margin, easeInOut(t)); });
    this._tween('lever', dur + 0.1, (t) => { const s = Math.sin(Math.min(1, t * 1.6) * Math.PI); this.lever.rotation.y = this.leverRest - s * 0.55; });
    this.emit('return', { dist, dur });
  }

  feed(px, dur = 0.14) {
    const page = this.page;
    page.line = clamp(page.line + px, -PH * 0.1, PH + 200);
    const fromV = this.vStrikeVis, toV = this._printLineV();
    const a0 = this.platenAngle, a1 = a0 + (px / DPI * 0.0254) / PLATEN.r;
    this._tween('feed', dur, (t) => { const e = easeOut(t); this.vStrikeVis = lerp(fromV, toV, e); this.platenAngle = lerp(a0, a1, e); });
    this.emit('feed', { px });
    if (page.line > PH - DPI * 0.4) this.emit('pageEnd');
  }

  // roll the finished page out and feed a fresh one
  async newSheet(onSwap) {
    const fromV = this.vStrikeVis, a0 = this.platenAngle;
    const outV = 1.12;
    this.emit('rollout');
    await new Promise((res) => this._tween('feed', 0.9, (t) => {
      const e = easeInOut(t); this.vStrikeVis = lerp(fromV, outV, e); this.platenAngle = a0 + (outV - fromV) * 0.2794 / PLATEN.r * e;
    }, res));
    this.sheet.mesh.visible = false;
    onSwap && onSwap();
    this.sheet.redraw(this.page);
    this.col = this.page.col; this.colVis = this.col;
    const toV = this._printLineV();
    this.vStrikeVis = -0.25;
    this.sheet.update(this.vStrikeVis);
    this.sheet.mesh.visible = true;
    this.emit('feedin');
    const a1 = this.platenAngle;
    await new Promise((res) => this._tween('feed', 1.0, (t) => {
      const e = easeInOut(t); this.vStrikeVis = lerp(-0.25, toV, e); this.platenAngle = a1 + (toV + 0.25) * 0.2794 / PLATEN.r * e;
    }, res));
  }

  loadPage() {
    this.sheet.redraw(this.page);
    this.col = this.page.col;
    this._syncCarriage(true);
  }

  _tween(name, dur, fn, done) {
    this.anims = this.anims.filter((a) => a.name !== name || a.keep);
    this.anims.push({ name, t: 0, dur, fn, done });
  }

  update(dt) {
    // tweens
    for (const a of this.anims) { a.t = Math.min(1, a.t + dt / a.dur); a.fn(a.t); }
    const fin = this.anims.filter((a) => a.t >= 1);
    this.anims = this.anims.filter((a) => a.t < 1);
    fin.forEach((a) => a.done && a.done());
    // keys spring back
    for (const k of this.keyList) {
      if (k.t >= 1) continue;
      k.t = Math.min(1, k.t + dt / 0.11);
      const d = k.t < 0.3 ? easeOut(k.t / 0.3) : 1 - easeOut((k.t - 0.3) / 0.7);
      let y = k.base - d * k.depth;
      if ((k.id === 'lock' && this.shiftLock)) y = k.base - 0.004;
      k.obj.position.y = y;
    }
    // typebars: up (40 ms) – strike – return (95 ms)
    for (const b of this.bars) {
      if (!b.active) continue;
      b.t += dt;
      const up = 0.042, back = 0.095;
      let a;
      if (b.t < up) { const u = b.t / up; a = lerp(REST_A, STRIKE_A, u * u); }
      else {
        if (!b.struck) { b.struck = true; b.onStrike && b.onStrike(); }
        const u = Math.min(1, (b.t - up) / back);
        a = lerp(STRIKE_A, REST_A, easeOut(u));
        if (u >= 1) b.active = false;
      }
      b.swing.rotation.x = a;
    }
    // segment shift
    this.shift = lerp(this.shift, this.shiftTarget, 1 - Math.exp(-dt * 40));
    this.basket.position.y = -this.shift * 0.0055;
    // ribbon vibrator
    this.vibr = Math.max(0, this.vibr - dt / 0.11);
    const lift = Math.sin(Math.min(1, this.vibr) * Math.PI) * (this.ink === 'r' ? 0.0125 : 0.0068);
    this.vibrator.position.y = this.vibBaseY + lift;
    // carriage + platen
    this.roll.rotation.x = this.platenAngle;
    this._syncCarriage(false);
    this.spools.forEach((s, i) => { s.rotation.y = this.col * 0.04 * (i ? -1 : 1); });
  }

  // world-space position of the printing point (for camera / audio panning)
  printPointWorld(out = new THREE.Vector3()) { return this.group.localToWorld(out.copy(PRINT)); }
  carriageOffset() { return this.carriage.position.x; }
}
