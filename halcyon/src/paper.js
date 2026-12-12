// The sheet of paper: a document model (glyph strikes + wax seals), a 160-dpi canvas the strikes are
// stamped into, and a flexible mesh that wraps the platen and rises above the printing line.
import * as THREE from 'three';
import { canvas, rng, clamp, lerp } from './util.js';
import { paperBase, inkGrainCanvas } from './textures.js';

export const DPI = 160;
export const PAGE_W_IN = 8.5, PAGE_H_IN = 11;
export const PW = Math.round(PAGE_W_IN * DPI); // 1360
export const PH = Math.round(PAGE_H_IN * DPI); // 1760
export const PITCH_PX = 16;                     // pica: 10 characters per inch
export const LINE_PX = DPI / 6;                 // single spacing: 6 lines per inch
export const COLS = Math.floor(PW / PITCH_PX);  // 85
export const PAGE_W_M = PAGE_W_IN * 0.0254, PAGE_H_M = PAGE_H_IN * 0.0254;
export const PITCH_M = 0.00254;

export const FONTS = [
  { id: 'pica', name: 'Pica', family: '"Courier Prime"', size: 26, weight: 400, style: 'normal' },
  { id: 'elite', name: 'Elite', family: '"Cutive Mono"', size: 25.5, weight: 400, style: 'normal' },
  { id: 'royal', name: 'Royal', family: '"Special Elite"', size: 24.5, weight: 400, style: 'normal' },
  { id: 'script', name: 'Italic', family: '"Courier Prime"', size: 26, weight: 400, style: 'italic' },
];
export const INKS = {
  k: { name: 'Black', rgb: [20, 18, 22] },
  r: { name: 'Red', rgb: [168, 22, 26] },
};
export const WAX = {
  crimson: { name: 'Crimson', hi: '#c8333a', mid: '#8e1016', lo: '#4a0508' },
  forest: { name: 'Forest', hi: '#4f8a5a', mid: '#1f4a2c', lo: '#0c2114' },
  navy: { name: 'Navy', hi: '#4f6fa8', mid: '#1c2f5c', lo: '#0a1430' },
  gold: { name: 'Gold', hi: '#f4d37a', mid: '#b9862e', lo: '#6a4510' },
};
export const EMBLEMS = ['halcyon', 'monogram', 'rose'];

// ---------------------------------------------------------------- document model
export class Doc {
  constructor() {
    this.pages = [newPage()];
    this.cur = 0;
  }
  get page() { return this.pages[this.cur]; }
  static load() {
    try {
      const raw = localStorage.getItem('halcyon.doc.v1');
      if (!raw) return null;
      const o = JSON.parse(raw);
      const d = new Doc();
      d.pages = o.pages.map((p) => Object.assign(newPage(), p));
      d.cur = clamp(o.cur | 0, 0, d.pages.length - 1);
      return d;
    } catch (e) { return null; }
  }
  save() {
    try { localStorage.setItem('halcyon.doc.v1', JSON.stringify({ pages: this.pages, cur: this.cur })); } catch (e) { /* quota */ }
  }
  isEmpty() { return this.pages.every((p) => !p.g.length && !p.s.length); }
}
function newPage() { return { g: [], s: [], col: 10, line: DPI * 1.0 + LINE_PX }; }

// ---------------------------------------------------------------- rendering
const stamp = canvas(64, 64);
const sctx = stamp.getContext('2d', { willReadFrequently: false });

export function fontCss(fi, scale = 1) {
  const f = FONTS[fi] || FONTS[0];
  return `${f.style} ${f.weight} ${f.size * scale}px ${f.family}, "Courier New", monospace`;
}

// Strike one glyph into ctx. Deterministic in g.s so the 3D sheet and the PDF agree.
export function drawGlyph(ctx, g, scale = 1) {
  const r = rng(g.s);
  const grain = inkGrainCanvas();
  const S = 64 * scale;
  if (stamp.width !== S) { stamp.width = stamp.height = S; }
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.globalCompositeOperation = 'source-over';
  sctx.clearRect(0, 0, S, S);
  const ink = INKS[g.k] || INKS.k;
  const p = g.p ?? 0.7;
  const a = clamp(0.62 + p * 0.33 + r.gauss() * 0.04, 0.45, 1);
  sctx.fillStyle = `rgba(${ink.rgb[0]},${ink.rgb[1]},${ink.rgb[2]},${a})`;
  sctx.font = fontCss(g.f, scale);
  sctx.textAlign = 'center'; sctx.textBaseline = 'alphabetic';
  // slightly heavy strikes bleed: a faint second pass offset by a fraction of a pixel
  sctx.fillText(g.c, S / 2, S * 0.66);
  if (p > 0.75) { sctx.globalAlpha = 0.35; sctx.fillText(g.c, S / 2 + 0.4 * scale, S * 0.66 + 0.3 * scale); sctx.globalAlpha = 1; }
  // ribbon texture: grain mask at random offset
  sctx.globalCompositeOperation = 'destination-in';
  const gx = -r() * (256 - 64), gy = -r() * (256 - 64);
  sctx.drawImage(grain, gx * scale, gy * scale, 256 * scale, 256 * scale);
  // uneven typeface contact: one edge prints lighter
  sctx.globalCompositeOperation = 'destination-out';
  const ang = r() * Math.PI * 2, amt = 0.15 + r() * 0.35 * (1 - p);
  const grd = sctx.createLinearGradient(S / 2 - Math.cos(ang) * S * 0.25, S / 2 - Math.sin(ang) * S * 0.25, S / 2 + Math.cos(ang) * S * 0.25, S / 2 + Math.sin(ang) * S * 0.25);
  grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, `rgba(0,0,0,${amt})`);
  sctx.fillStyle = grd; sctx.fillRect(0, 0, S, S);
  // place on page
  const cx = (g.x + r.gauss() * 0.35) * scale, cy = (g.y + r.gauss() * 0.4) * scale;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(r.gauss() * 0.008);
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(stamp, -S / 2, -S * 0.66);
  ctx.restore();
}

// Wax seal with embossed emblem.
export function drawSeal(ctx, s, scale = 1) {
  const r = rng(s.seed);
  const W = WAX[s.wax] || WAX.crimson;
  const R = s.r * scale;
  ctx.save();
  ctx.translate(s.x * scale, s.y * scale);
  ctx.rotate(s.rot || 0);
  // irregular puddle outline
  const pts = [];
  const lobes = 7 + Math.floor(r() * 5);
  const ph = r() * 6.28;
  for (let i = 0; i < 72; i++) {
    const a = i / 72 * Math.PI * 2;
    const k = 1.18 + 0.07 * Math.sin(a * lobes + ph) + 0.05 * Math.sin(a * 3 + ph * 2) + r() * 0.02;
    pts.push([Math.cos(a) * R * k, Math.sin(a) * R * k]);
  }
  const path = () => { ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); };
  // cast shadow on paper
  ctx.shadowColor = 'rgba(40,20,10,.35)'; ctx.shadowBlur = 6 * scale; ctx.shadowOffsetX = 2 * scale; ctx.shadowOffsetY = 3 * scale;
  path(); ctx.fillStyle = W.mid; ctx.fill();
  ctx.shadowColor = 'transparent';
  // body shading
  let g = ctx.createRadialGradient(-R * 0.4, -R * 0.45, R * 0.1, 0, 0, R * 1.3);
  g.addColorStop(0, W.hi); g.addColorStop(0.55, W.mid); g.addColorStop(1, W.lo);
  path(); ctx.fillStyle = g; ctx.fill();
  // raised rim ring
  ctx.lineWidth = R * 0.09;
  ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.beginPath(); ctx.arc(-R * 0.01, -R * 0.01, R * 0.9, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.arc(R * 0.012, R * 0.012, R * 0.84, 0, Math.PI * 2); ctx.stroke();
  // recessed field
  g = ctx.createRadialGradient(R * 0.2, R * 0.2, R * 0.1, 0, 0, R * 0.85);
  g.addColorStop(0, W.mid); g.addColorStop(1, W.lo);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R * 0.8, 0, Math.PI * 2); ctx.fill();
  // emblem: dark offset (shadow), light offset (highlight), then body
  const emb = (col, dx, dy) => { ctx.save(); ctx.translate(dx * scale, dy * scale); ctx.fillStyle = col; ctx.strokeStyle = col; emblem(ctx, s.emblem, R, s.letter || 'H'); ctx.restore(); };
  emb('rgba(0,0,0,.55)', 1.4, 1.6);
  emb('rgba(255,235,220,.35)', -1.1, -1.2);
  emb(W.mid, 0, 0);
  // specular glints
  ctx.globalCompositeOperation = 'screen';
  g = ctx.createRadialGradient(-R * 0.45, -R * 0.55, 0, -R * 0.45, -R * 0.55, R * 0.5);
  g.addColorStop(0, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  path(); ctx.fillStyle = g; ctx.fill();
  ctx.restore();
}

function emblem(ctx, kind, R, letter) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (kind === 'monogram') {
    ctx.font = `italic 600 ${R * 1.15}px "Cormorant Garamond", Georgia, serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(letter, 0, R * 0.05);
    ctx.lineWidth = R * 0.035;
    ctx.beginPath(); ctx.arc(0, 0, R * 0.66, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; ctx.beginPath(); ctx.arc(Math.cos(a) * R * 0.72, Math.sin(a) * R * 0.72, R * 0.025, 0, 7); ctx.fill(); }
  } else if (kind === 'rose') {
    ctx.lineWidth = R * 0.03;
    ctx.beginPath(); ctx.arc(0, 0, R * 0.62, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2 - Math.PI / 2, L = i % 2 ? R * 0.42 : R * 0.68, w = R * 0.1;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * L, Math.sin(a) * L);
      ctx.lineTo(Math.cos(a + Math.PI / 2) * w, Math.sin(a + Math.PI / 2) * w);
      ctx.lineTo(Math.cos(a - Math.PI / 2) * w, Math.sin(a - Math.PI / 2) * w);
      ctx.closePath(); ctx.fill();
    }
    ctx.beginPath(); ctx.arc(0, 0, R * 0.08, 0, 7); ctx.fill();
  } else {
    // halcyon (kingfisher) over waves
    ctx.save(); ctx.scale(R / 100, R / 100);
    ctx.beginPath();
    ctx.moveTo(-58, 6); ctx.bezierCurveTo(-40, -6, -20, -22, 6, -24);
    ctx.bezierCurveTo(18, -36, 34, -34, 40, -24);
    ctx.lineTo(70, -20); ctx.lineTo(41, -14);
    ctx.bezierCurveTo(38, -2, 24, 10, 4, 12);
    ctx.bezierCurveTo(-14, 14, -34, 12, -58, 6);
    ctx.closePath(); ctx.fill();
    // wing
    ctx.beginPath(); ctx.moveTo(-8, -12); ctx.bezierCurveTo(-30, -48, -52, -50, -66, -44); ctx.bezierCurveTo(-48, -30, -32, -14, -14, -2); ctx.closePath(); ctx.fill();
    // waves
    ctx.lineWidth = 5;
    for (let k = 0; k < 2; k++) {
      ctx.beginPath();
      for (let x = -60; x <= 60; x += 4) ctx.lineTo(x, 34 + k * 14 + Math.sin(x / 9 + k) * 4);
      ctx.stroke();
    }
    ctx.restore();
    ctx.lineWidth = R * 0.03; ctx.beginPath(); ctx.arc(0, 0, R * 0.7, 0, Math.PI * 2); ctx.stroke();
  }
}

export function renderPage(ctx, page, scale = 1) {
  const base = paperBase(PW, PH);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(base, 0, 0, PW * scale, PH * scale);
  for (const g of page.g) drawGlyph(ctx, g, scale);
  for (const s of page.s) drawSeal(ctx, s, scale);
}

// ---------------------------------------------------------------- the 3D sheet
export class Sheet {
  // platen: {cy, cz, r} in carriage-local coordinates
  constructor(platen) {
    this.platen = platen;
    this.canvas = canvas(PW, PH);
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.flipY = false;
    this.tex.anisotropy = 16;
    this.tex.generateMipmaps = true;
    this.tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.rows = 220; this.colsSeg = 8;
    this._buildTable();
    const geo = new THREE.BufferGeometry();
    const nv = (this.rows) * (this.colsSeg + 1);
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    const uv = new Float32Array(nv * 2);
    for (let i = 0; i < this.rows; i++) for (let j = 0; j <= this.colsSeg; j++) {
      const k = i * (this.colsSeg + 1) + j;
      uv[k * 2] = j / this.colsSeg; uv[k * 2 + 1] = i / (this.rows - 1);
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const idx = [];
    for (let i = 0; i < this.rows - 1; i++) for (let j = 0; j < this.colsSeg; j++) {
      const a = i * (this.colsSeg + 1) + j, b = a + 1, c = a + this.colsSeg + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    geo.setIndex(idx);
    this.geo = geo;
    this.mat = new THREE.MeshPhysicalMaterial({
      map: this.tex, roughness: 0.82, metalness: 0, side: THREE.DoubleSide,
      sheen: 0.4, sheenRoughness: 0.7, sheenColor: new THREE.Color(0xfff6e6),
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.name = 'paper';
    this.vStrike = 0.1;
    this.offsetY = 0; // extra lift used by the eject animation
    this.update(0.1);
  }

  _buildTable() {
    const { cy, cz, r } = this.platen;
    const rp = r + 0.0007;
    const aS = -8 * Math.PI / 180, aE = 38 * Math.PI / 180, aB = -Math.PI;
    const step = 0.0008, dMax = 0.36;
    const n = Math.ceil(dMax / step);
    const up = [], dn = [];
    // upward (typed side): platen arc, then a rising leaf that relaxes back to ~14 degrees
    let y = 0, z = 0;
    for (let i = 0; i <= n; i++) {
      const d = i * step;
      const arcUp = rp * (aE - aS);
      if (d <= arcUp) {
        const a = aS + d / rp;
        y = cy + rp * Math.sin(a); z = cz + rp * Math.cos(a);
      } else {
        const s = d - arcUp;
        const tilt = (14 + (38 - 14) * Math.exp(-s / 0.035) - 4 * Math.min(1, s / 0.25)) * Math.PI / 180;
        y += Math.cos(tilt) * step; z -= Math.sin(tilt) * step;
      }
      up.push([y, z]);
    }
    for (let i = 0; i <= n; i++) {
      const d = i * step;
      const arcDn = rp * (aS - aB);
      if (d <= arcDn) {
        const a = aS - d / rp;
        y = cy + rp * Math.sin(a); z = cz + rp * Math.cos(a);
      } else {
        const s = d - arcDn;
        const tilt = Math.min(1, s / 0.05) * 24 * Math.PI / 180;
        y += Math.cos(tilt) * step; z -= Math.sin(tilt) * step;
      }
      dn.push([y, z]);
    }
    this.tUp = up; this.tDn = dn; this.tStep = step;
  }

  _at(d) {
    const tab = d >= 0 ? this.tUp : this.tDn;
    const f = Math.abs(d) / this.tStep;
    const i = Math.min(tab.length - 2, Math.floor(f)), t = Math.min(1, f - i);
    const a = tab[i], b = tab[i + 1];
    let y = lerp(a[0], b[0], t), z = lerp(a[1], b[1], t);
    if (f > tab.length - 1) { // extrapolate
      const ex = (f - (tab.length - 1)) * this.tStep;
      const dy = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dy, dz) || 1;
      y = b[0] + dy / L * ex; z = b[1] + dz / L * ex;
    }
    return [y, z];
  }

  // vStrike: fraction (0 = top of page) currently under the printing point
  update(vStrike) {
    this.vStrike = vStrike;
    const pos = this.geo.attributes.position.array;
    const C = this.colsSeg + 1;
    for (let i = 0; i < this.rows; i++) {
      const v = i / (this.rows - 1);
      const d = (vStrike - v) * PAGE_H_M + this.offsetY;
      const [y, z] = this._at(d);
      // gentle edge curl on the free leaf
      const leaf = clamp((d - 0.05) / 0.2, 0, 1);
      for (let j = 0; j < C; j++) {
        const u = j / this.colsSeg;
        const x = (u - 0.5) * PAGE_W_M;
        const e = Math.abs(u - 0.5) * 2;
        const k = (i * C + j) * 3;
        pos[k] = x; pos[k + 1] = y; pos[k + 2] = z + leaf * e * e * 0.006;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.computeVertexNormals();
    this.geo.computeBoundingSphere();
    this.geo.computeBoundingBox();
  }

  redraw(page) {
    renderPage(this.ctx, page, 1);
    this.tex.needsUpdate = true;
  }
  strike(g) {
    drawGlyph(this.ctx, g, 1);
    this.tex.needsUpdate = true;
  }
  seal(s) {
    drawSeal(this.ctx, s, 1);
    this.tex.needsUpdate = true;
  }
}
