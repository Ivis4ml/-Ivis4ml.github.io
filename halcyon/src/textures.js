// Procedural canvas textures: walnut, parquet, plaster, leather, rug, brushed metal, paper base,
// key legends and gold decals. Everything is generated at load time — no image assets.
import * as THREE from 'three';
import { canvas, canvasTex, makeNoise2, normalFromHeight, rng, clamp, lerp } from './util.js';

const N = makeNoise2(11);
const N2 = makeNoise2(29);

function pixels(w, h, fn) {
  const c = canvas(w, h), ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h), d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const v = fn(x, y, d, i);
    if (v !== undefined) { d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// Tileable noise: sample on a torus-ish wrap by blending
const tile = (fn, x, y, w, h) => {
  const u = x / w, v = y / h;
  return fn(x, y) * (1 - u) * (1 - v) + fn(x - w, y) * u * (1 - v) + fn(x, y - h) * (1 - u) * v + fn(x - w, y - h) * u * v;
};

// ---------- Walnut ----------
export function walnut(size = 1024, { seed = 1, dark = 1 } = {}) {
  const r = rng(seed);
  const ox = r() * 100, oy = r() * 100;
  const height = canvas(size, size);
  const hctx = height.getContext('2d');
  const himg = hctx.createImageData(size, size);
  const rough = canvas(size, size);
  const rctx = rough.getContext('2d');
  const rimg = rctx.createImageData(size, size);
  const col = pixels(size, size, (x, y, d, i) => {
    const f = (X, Y) => {
      const u = X / size, v = Y / size;
      const warp = N.fbm(u * 3 + ox, v * 0.6 + oy, 4) * 1.3 + N2.fbm(u * 9, v * 1.5, 3) * 0.25;
      const g = Math.sin((u * 2.0 + warp) * 70);
      const g2 = Math.sin((u * 6.0 + warp * 1.6) * 90 + N.noise(u * 30, v * 4) * 2);
      return [g, g2, warp];
    };
    const [g, g2] = f(x, y);
    const ring = 0.5 + 0.5 * g;
    const fine = 0.5 + 0.5 * g2;
    const figure = 0.5 + 0.5 * N.fbm(x / size * 5 + 3, y / size * 18, 3);
    const pore = (N2.noise(x * 0.9, y * 0.06) > 0.55) ? 1 : 0;
    let t = clamp(ring * 0.55 + fine * 0.25 + figure * 0.35 - pore * 0.25, 0, 1);
    // walnut palette: deep chocolate to warm amber-brown
    const c0 = [34 * dark, 19 * dark, 11 * dark], c1 = [92, 56, 32], c2 = [128, 82, 46];
    const a = t < 0.6 ? lerp(0, 1, t / 0.6) : 1;
    const b = t < 0.6 ? 0 : (t - 0.6) / 0.4;
    for (let k = 0; k < 3; k++) d[i + k] = lerp(lerp(c0[k], c1[k], a), c2[k], b * 0.7);
    d[i + 3] = 255;
    const hv = 150 + ring * 40 - pore * 90 + fine * 20;
    himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = hv; himg.data[i + 3] = 255;
    const rv = 95 + pore * 90 + (1 - ring) * 30;
    rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = rv; rimg.data[i + 3] = 255;
  });
  hctx.putImageData(himg, 0, 0);
  rctx.putImageData(rimg, 0, 0);
  return {
    map: canvasTex(col, { repeat: true }),
    roughnessMap: canvasTex(rough, { srgb: false, repeat: true }),
    normalMap: canvasTex(normalFromHeight(height, 1.4), { srgb: false, repeat: true }),
  };
}

// ---------- Herringbone oak parquet ----------
export function parquet(size = 1024) {
  const c = canvas(size, size), ctx = c.getContext('2d');
  const h = canvas(size, size), hc = h.getContext('2d');
  const r = rng(5);
  ctx.fillStyle = '#3b2617'; ctx.fillRect(0, 0, size, size);
  hc.fillStyle = '#000'; hc.fillRect(0, 0, size, size);
  const L = size / 4, W = size / 16;
  const plank = (x, y, rot) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    const base = 70 + r() * 40;
    const grd = ctx.createLinearGradient(0, 0, L, 0);
    grd.addColorStop(0, `rgb(${base + 40},${base * 0.62 + 18},${base * 0.36})`);
    grd.addColorStop(1, `rgb(${base + 28},${base * 0.58 + 12},${base * 0.33})`);
    ctx.fillStyle = grd; ctx.fillRect(0, 0, L, W);
    for (let k = 0; k < 14; k++) {
      ctx.strokeStyle = `rgba(30,16,6,${0.08 + r() * 0.12})`; ctx.lineWidth = 0.6 + r();
      ctx.beginPath(); const yy = r() * W; ctx.moveTo(0, yy);
      for (let s = 0; s <= 8; s++) ctx.lineTo(s / 8 * L, yy + Math.sin(s * 0.9 + k) * 1.2);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(15,8,3,.85)'; ctx.lineWidth = 1.5; ctx.strokeRect(0, 0, L, W);
    ctx.restore();
    hc.save(); hc.translate(x, y); hc.rotate(rot); hc.fillStyle = '#c8c8c8'; hc.fillRect(1.5, 1.5, L - 3, W - 3); hc.restore();
  };
  ctx.fillStyle = '#3b2617'; ctx.fillRect(0, 0, size, size);
  hc.fillStyle = '#000'; hc.fillRect(0, 0, size, size);
  const s2 = Math.SQRT1_2;
  for (let row = -4; row < 12; row++) for (let i = -4; i < 24; i++) {
    const bx = i * W * 2 * s2 * 1.0, by = row * L * s2 * 2 + i * W * 2 * s2 * 0;
    plank(bx, by + (i % 2) * 0, Math.PI / 4);
  }
  for (let row = -4; row < 12; row++) for (let i = -4; i < 24; i++) {
    plank(i * W * 2 * s2 + L * s2, row * L * s2 * 2 + L * s2 + W * s2 * 0, Math.PI * 3 / 4);
  }
  return {
    map: canvasTex(c, { repeat: true }),
    normalMap: canvasTex(normalFromHeight(h, 3), { srgb: false, repeat: true }),
  };
}

// ---------- Lime plaster wall ----------
export function plaster(size = 512, tint = [222, 211, 190]) {
  const hc = canvas(size, size);
  const col = pixels(size, size, (x, y, d, i) => {
    const u = x / size, v = y / size;
    const n = tile((X, Y) => N.fbm(X / size * 6, Y / size * 6, 5), x, y, size, size);
    const m = tile((X, Y) => N2.fbm(X / size * 2, Y / size * 2, 3), x, y, size, size);
    const s = 0.92 + n * 0.08 + m * 0.07;
    d[i] = tint[0] * s; d[i + 1] = tint[1] * s; d[i + 2] = tint[2] * s; d[i + 3] = 255;
  });
  const h = pixels(size, size, (x, y) => 128 + tile((X, Y) => N.fbm(X / size * 14, Y / size * 14, 4), x, y, size, size) * 120);
  return {
    map: canvasTex(col, { repeat: true }),
    normalMap: canvasTex(normalFromHeight(h, 1.2), { srgb: false, repeat: true }),
  };
}

// ---------- Green leather blotter with tooled gold border ----------
export function leather(w = 1024, h = 640) {
  const c = pixels(w, h, (x, y, d, i) => {
    const n = N.fbm(x / 40, y / 40, 4) * 0.5 + N2.noise(x / 3, y / 3) * 0.15;
    const g = 0.8 + n * 0.25;
    d[i] = 26 * g; d[i + 1] = 52 * g; d[i + 2] = 38 * g; d[i + 3] = 255;
  });
  const ctx = c.getContext('2d');
  ctx.strokeStyle = 'rgba(196,160,84,.75)'; ctx.lineWidth = 3; ctx.strokeRect(28, 28, w - 56, h - 56);
  ctx.lineWidth = 1.2; ctx.strokeRect(38, 38, w - 76, h - 76);
  ctx.setLineDash([2, 6]); ctx.strokeRect(46, 46, w - 92, h - 92); ctx.setLineDash([]);
  const hgt = pixels(w, h, (x, y) => 128 + N2.noise(x / 2.5, y / 2.5) * 40 + N.fbm(x / 30, y / 30, 3) * 40);
  return {
    map: canvasTex(c),
    normalMap: canvasTex(normalFromHeight(hgt, 1.5, false), { srgb: false }),
  };
}

// ---------- Persian-style rug ----------
export function rug(w = 1024, h = 1536) {
  const c = canvas(w, h), ctx = c.getContext('2d');
  const r = rng(3);
  ctx.fillStyle = '#6d1f1a'; ctx.fillRect(0, 0, w, h);
  const border = (inset, col, lw) => { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2); };
  border(30, '#1f2a44', 50); border(70, '#d8b46a', 8); border(100, '#24365a', 26); border(128, '#cfa45e', 4);
  // border motif
  for (let i = 0; i < 60; i++) {
    const t = i / 60;
    for (const [x, y] of [[t * w, 30], [t * w, h - 30], [30, t * h], [w - 30, t * h]]) {
      ctx.fillStyle = i % 2 ? '#c99a52' : '#8e2a20';
      ctx.beginPath(); ctx.moveTo(x, y - 14); ctx.lineTo(x + 12, y); ctx.lineTo(x, y + 14); ctx.lineTo(x - 12, y); ctx.fill();
    }
  }
  // central medallion
  ctx.save(); ctx.translate(w / 2, h / 2);
  for (let k = 8; k > 0; k--) {
    ctx.fillStyle = k % 2 ? '#20304f' : '#c79a55';
    ctx.beginPath();
    for (let a = 0; a <= 64; a++) {
      const ang = a / 64 * Math.PI * 2;
      const rad = k * 34 * (1 + 0.18 * Math.cos(ang * 8)) ;
      ctx.lineTo(Math.cos(ang) * rad * 0.8, Math.sin(ang) * rad * 1.2);
    }
    ctx.fill();
  }
  ctx.restore();
  // field motifs
  for (let i = 0; i < 160; i++) {
    const x = 160 + r() * (w - 320), y = 160 + r() * (h - 320);
    ctx.fillStyle = r.pick(['#c99a52', '#1f2a44', '#3a5b4a', '#e1c99a']);
    ctx.globalAlpha = 0.85;
    ctx.beginPath(); ctx.arc(x, y, 4 + r() * 7, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // wool fibres / wear
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const n = 0.82 + N.noise(x / 1.7, y / 1.7) * 0.12 + N2.fbm(x / 200, y / 200, 3) * 0.2;
    d[i] *= n; d[i + 1] *= n; d[i + 2] *= n;
  }
  ctx.putImageData(img, 0, 0);
  return { map: canvasTex(c) };
}

// ---------- Brushed metal roughness (for brass, chrome) ----------
export function brushed(size = 512) {
  const c = pixels(size, size, (x, y) => {
    return 120 + N.noise(x * 0.02, y * 2.5) * 50 + N2.noise(x * 0.4, y * 0.6) * 15;
  });
  return canvasTex(c, { srgb: false, repeat: true });
}

// Patina / smudge roughness overlay for enamel
export function smudge(size = 512, base = 70, amp = 70) {
  const c = pixels(size, size, (x, y) => {
    const n = tile((X, Y) => N.fbm(X / size * 4, Y / size * 4, 5), x, y, size, size);
    const f = tile((X, Y) => N2.noise(X / 6, Y / 6), x, y, size, size);
    return clamp(base + n * amp + f * 12, 0, 255);
  });
  return canvasTex(c, { srgb: false, repeat: true });
}

// ---------- Paper fibre base (drawn under the typed text) ----------
let paperBaseCache = null;
export function paperBase(w, h) {
  if (paperBaseCache && paperBaseCache.width === w) return paperBaseCache;
  const c = canvas(w, h), ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h), d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const fib = N.noise(x / 2.2, y / 9) * 0.5 + N2.noise(x / 7, y / 1.8) * 0.5;
    const cloud = N.fbm(x / 260, y / 260, 3);
    const edge = Math.min(x, y, w - x, h - y) / w;
    const age = clamp(1 - edge * 14, 0, 1) * 0.035;
    const s = 1 + fib * 0.022 + cloud * 0.03 - age;
    d[i] = 247 * s; d[i + 1] = 241 * s; d[i + 2] = 226 * s; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  paperBaseCache = c;
  return c;
}

// Ribbon ink grain — reused as a mask for every struck glyph
let inkGrain = null;
export function inkGrainCanvas() {
  if (inkGrain) return inkGrain;
  const s = 256;
  inkGrain = pixels(s, s, (x, y, d, i) => {
    const n = N.noise(x / 1.3, y / 1.3) * 0.6 + N2.noise(x / 4, y / 4) * 0.4 + N.fbm(x / 22, y / 22, 2) * 0.6;
    const a = clamp(0.78 + n * 0.5, 0, 1);
    d[i] = d[i + 1] = d[i + 2] = 0; d[i + 3] = a * 255;
  });
  return inkGrain;
}

// ---------- Key legend atlas ----------
export function keyAtlas(labels, cell = 128) {
  const cols = 8, rows = Math.ceil(labels.length / cols);
  const c = canvas(cols * cell, rows * cell), ctx = c.getContext('2d');
  ctx.fillStyle = '#0c0c0d'; ctx.fillRect(0, 0, c.width, c.height);
  labels.forEach((lab, i) => {
    const x = (i % cols) * cell, y = Math.floor(i / cols) * cell;
    const g = ctx.createRadialGradient(x + cell * 0.42, y + cell * 0.38, 4, x + cell / 2, y + cell / 2, cell * 0.55);
    g.addColorStop(0, '#26262a'); g.addColorStop(1, '#09090a');
    ctx.fillStyle = g; ctx.fillRect(x, y, cell, cell);
    ctx.fillStyle = '#f2ecdc';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (Array.isArray(lab)) {
      ctx.font = `600 ${cell * 0.3}px "Cormorant Garamond", Georgia, serif`;
      ctx.fillText(lab[0], x + cell / 2, y + cell * 0.32);
      ctx.fillText(lab[1], x + cell / 2, y + cell * 0.68);
    } else if (lab.length > 2) {
      ctx.font = `600 ${cell * 0.17}px "Cormorant Garamond", Georgia, serif`;
      const parts = lab.split(' ');
      parts.forEach((p, k) => ctx.fillText(p, x + cell / 2, y + cell * (0.5 + (k - (parts.length - 1) / 2) * 0.2)));
    } else {
      ctx.font = `600 ${cell * 0.46}px "Cormorant Garamond", Georgia, serif`;
      ctx.fillText(lab, x + cell / 2, y + cell * 0.54);
    }
  });
  const t = canvasTex(c);
  return { tex: t, cols, rows };
}

// ---------- Gold decal lettering ----------
export function goldDecal(text, w = 1024, h = 192, { font = 'italic 500 120px "Cormorant Garamond", Georgia, serif', sub = '' } = {}) {
  const c = canvas(w, h), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#fbe7a6'); g.addColorStop(0.45, '#d6a64b'); g.addColorStop(0.55, '#a8772a'); g.addColorStop(1, '#f0cf7c');
  ctx.fillStyle = g; ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h * (sub ? 0.42 : 0.52));
  if (sub) { ctx.font = `500 ${h * 0.16}px "Cormorant Garamond", Georgia, serif`; ctx.fillText(sub, w / 2, h * 0.82); }
  ctx.strokeStyle = g; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(w * 0.08, h * 0.92); ctx.lineTo(w * 0.92, h * 0.92); ctx.stroke();
  return canvasTex(c);
}

// ---------- Book spines ----------
export function bookSpine(title, color, w = 128, h = 512) {
  const c = canvas(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) { const n = 0.88 + Math.random() * 0.14; img.data[i] *= n; img.data[i + 1] *= n; img.data[i + 2] *= n; }
  ctx.putImageData(img, 0, 0);
  ctx.fillStyle = '#d8b46a';
  for (const y of [36, 46, h - 46, h - 36]) ctx.fillRect(8, y, w - 16, 3);
  ctx.save(); ctx.translate(w / 2, h / 2); ctx.rotate(-Math.PI / 2);
  ctx.font = 'italic 600 34px "Cormorant Garamond", Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(title, 0, 0); ctx.restore();
  return canvasTex(c);
}

// ---------- Clock dial ----------
export function clockDial(size = 512) {
  const c = canvas(size, size), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
  g.addColorStop(0, '#f6efdc'); g.addColorStop(1, '#ddd0b0');
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  ctx.translate(size / 2, size / 2);
  ctx.strokeStyle = '#2a2420'; ctx.fillStyle = '#2a2420';
  for (let i = 0; i < 60; i++) {
    const a = i / 60 * Math.PI * 2;
    ctx.lineWidth = i % 5 ? 2 : 6;
    const r0 = i % 5 ? size * 0.43 : size * 0.4;
    ctx.beginPath(); ctx.moveTo(Math.sin(a) * r0, -Math.cos(a) * r0); ctx.lineTo(Math.sin(a) * size * 0.46, -Math.cos(a) * size * 0.46); ctx.stroke();
  }
  const roman = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  ctx.font = `600 ${size * 0.085}px "Cormorant Garamond", Georgia, serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  roman.forEach((t, i) => { const a = i / 12 * Math.PI * 2; ctx.fillText(t, Math.sin(a) * size * 0.32, -Math.cos(a) * size * 0.32); });
  ctx.font = `italic 500 ${size * 0.06}px "Cormorant Garamond", Georgia, serif`;
  ctx.fillText('Halcyon', 0, size * 0.14);
  return canvasTex(c);
}

// ---------- A sea chart for the wall ----------
export function seaChart(w = 1024, h = 768) {
  const c = canvas(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = '#e8dcbc'; ctx.fillRect(0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const land = N.fbm(x / 260 + 4, y / 260, 5) + (x / w) * 0.4 - 0.25;
    const s = 0.9 + N2.noise(x / 3, y / 3) * 0.04 + N.fbm(x / 120, y / 120, 2) * 0.1;
    if (land > 0.08) { img.data[i] = 214 * s; img.data[i + 1] = 192 * s; img.data[i + 2] = 146 * s; }
    else if (land > 0.03) { img.data[i] = 160 * s; img.data[i + 1] = 176 * s; img.data[i + 2] = 168 * s; }
    else { img.data[i] = 205 * s; img.data[i + 1] = 210 * s; img.data[i + 2] = 196 * s; }
  }
  ctx.putImageData(img, 0, 0);
  ctx.strokeStyle = 'rgba(90,70,50,.35)'; ctx.lineWidth = 1;
  for (let k = 0; k < 16; k++) { ctx.beginPath(); const a = k / 16 * Math.PI * 2; ctx.moveTo(w * 0.3, h * 0.6); ctx.lineTo(w * 0.3 + Math.cos(a) * w, h * 0.6 + Math.sin(a) * w); ctx.stroke(); }
  ctx.strokeStyle = '#5a4632'; ctx.lineWidth = 6; ctx.strokeRect(16, 16, w - 32, h - 32);
  ctx.fillStyle = '#4a3828'; ctx.font = 'italic 600 46px "Cormorant Garamond", Georgia, serif';
  ctx.fillText('Mare Nostrum', 60, 90);
  ctx.font = '500 22px "Cormorant Garamond", Georgia, serif';
  ctx.fillText('Carta nautica · MDCCCXCII', 62, 122);
  return canvasTex(c);
}
