// The writing room: thick lime-plastered walls, a deep casement window over the sea, beamed ceiling,
// herringbone floor, rug, walnut desk, bookshelf with globe, sea chart, linen curtains.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { walnut, parquet, plaster, leather, rug, bookSpine, seaChart, smudge } from './textures.js';
import { rng, canvas, canvasTex, makeNoise2 } from './util.js';

export const ROOM = {
  x0: -2.1, x1: 2.1, zWall: -0.95, zBack: 2.9, h: 3.0, wallT: 0.42,
  win: { x0: -0.92, x1: 0.92, y0: 0.96, y1: 2.5 },
  deskTop: 0.765, deskZ0: -0.93, deskZ1: -0.21, deskW: 1.62,
};

export function buildRoom(envMap) {
  const g = new THREE.Group();
  g.name = 'room';
  const R = ROOM;
  const interactive = [];
  const pl = plaster(512);
  const wallMat = new THREE.MeshStandardMaterial({ map: pl.map, normalMap: pl.normalMap, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.92, envMap, envMapIntensity: 0.5 });
  pl.map.repeat.set(0.7, 0.7); pl.normalMap.repeat.set(0.7, 0.7);
  const W = walnut(1024, { seed: 3 });
  const woodMat = new THREE.MeshPhysicalMaterial({ ...W, roughness: 0.5, clearcoat: 0.55, clearcoatRoughness: 0.22, envMap, envMapIntensity: 0.8 });
  const W2 = walnut(512, { seed: 9, dark: 0.7 });
  const beamMat = new THREE.MeshStandardMaterial({ ...W2, roughness: 0.8, envMap, envMapIntensity: 0.4 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xe9e3d6, roughness: 0.38, envMap, envMapIntensity: 0.9 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0xeeeae0, roughness: 0.45, envMap, envMapIntensity: 0.7 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xcfa35a, metalness: 1, roughness: 0.3, envMap });

  // ---------------- front wall with window opening (extruded → real reveals)
  const fw = new THREE.Shape();
  fw.moveTo(R.x0 - 0.2, 0); fw.lineTo(R.x1 + 0.2, 0); fw.lineTo(R.x1 + 0.2, R.h); fw.lineTo(R.x0 - 0.2, R.h); fw.closePath();
  const hole = new THREE.Path();
  // slightly arched top for a Mediterranean feel
  hole.moveTo(R.win.x0, R.win.y0); hole.lineTo(R.win.x1, R.win.y0); hole.lineTo(R.win.x1, R.win.y1 - 0.06);
  hole.quadraticCurveTo(0, R.win.y1 + 0.1, R.win.x0, R.win.y1 - 0.06); hole.closePath();
  fw.holes.push(hole);
  const fwGeo = new THREE.ExtrudeGeometry(fw, { depth: R.wallT, bevelEnabled: false, curveSegments: 24 });
  const front = new THREE.Mesh(fwGeo, wallMat);
  front.position.z = R.zWall - R.wallT;
  front.castShadow = front.receiveShadow = true;
  g.add(front);
  // side, back walls, ceiling, floor
  const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  const depth = R.zBack - R.zWall;
  box(0.2, R.h, depth + 0.4, wallMat, R.x0 - 0.1, R.h / 2, (R.zWall + R.zBack) / 2);
  box(0.2, R.h, depth + 0.4, wallMat, R.x1 + 0.1, R.h / 2, (R.zWall + R.zBack) / 2);
  box(R.x1 - R.x0 + 0.4, R.h, 0.2, wallMat, 0, R.h / 2, R.zBack + 0.1);
  const ceil = box(R.x1 - R.x0 + 0.4, 0.2, depth + 0.8, wallMat, 0, R.h + 0.1, (R.zWall + R.zBack) / 2 - 0.2);
  ceil.castShadow = true;
  // beams
  for (let i = 0; i < 5; i++) {
    const b = box(R.x1 - R.x0, 0.18, 0.16, beamMat, 0, R.h - 0.09, R.zWall + 0.25 + i * 0.85);
    b.receiveShadow = true;
  }
  // floor
  const pq = parquet(1024);
  pq.map.repeat.set(2.2, 2.2); pq.normalMap.repeat.set(2.2, 2.2);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(R.x1 - R.x0, depth), new THREE.MeshStandardMaterial({ map: pq.map, normalMap: pq.normalMap, roughness: 0.55, envMap, envMapIntensity: 0.6 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, (R.zWall + R.zBack) / 2); floor.receiveShadow = true; g.add(floor);
  // baseboards
  const bbMat = new THREE.MeshStandardMaterial({ color: 0x3a281b, roughness: 0.6, envMap, envMapIntensity: 0.5 });
  box(R.x1 - R.x0, 0.12, 0.02, bbMat, 0, 0.06, R.zWall + 0.01);
  box(0.02, 0.12, depth, bbMat, R.x0 + 0.01, 0.06, (R.zWall + R.zBack) / 2);
  box(0.02, 0.12, depth, bbMat, R.x1 - 0.01, 0.06, (R.zWall + R.zBack) / 2);
  // rug
  const rg = rug(1024, 1536);
  const rugM = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.8), new THREE.MeshStandardMaterial({ map: rg.map, roughness: 0.98, envMap, envMapIntensity: 0.2 }));
  rugM.rotation.x = -Math.PI / 2; rugM.rotation.z = Math.PI / 2; rugM.position.set(0, 0.006, 0.9); rugM.receiveShadow = true; g.add(rugM);

  // ---------------- window: marble sills, frame, two casements
  const sillIn = new THREE.Mesh(new RoundedBoxGeometry(R.win.x1 - R.win.x0 + 0.16, 0.04, R.wallT + 0.06, 2, 0.008), stoneMat);
  sillIn.position.set(0, R.win.y0 - 0.02, R.zWall - R.wallT / 2 + 0.03); sillIn.castShadow = sillIn.receiveShadow = true; g.add(sillIn);
  const winGroup = new THREE.Group(); g.add(winGroup);
  const fz = R.zWall - R.wallT + 0.05;   // frame sits near the outer face: casements fold back against the façade
  const fw0 = R.win.x0, fw1 = R.win.x1, fy0 = R.win.y0, fy1 = R.win.y1 - 0.06;
  const ft = 0.06;
  const fbox = (w, h, d, x, y, z, mat = frameMat, parent = winGroup) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
  fbox(fw1 - fw0, ft, 0.07, 0, fy0 + ft / 2, fz);
  fbox(fw1 - fw0, ft, 0.07, 0, fy1 - ft / 2, fz);
  fbox(ft, fy1 - fy0, 0.07, fw0 + ft / 2, (fy0 + fy1) / 2, fz);
  fbox(ft, fy1 - fy0, 0.07, fw1 - ft / 2, (fy0 + fy1) / 2, fz);
  // transom (fixed) above the casements
  const ty = fy1 - 0.34;
  fbox(fw1 - fw0, 0.05, 0.07, 0, ty, fz);
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.07, envMap, envMapIntensity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  const transomGlass = new THREE.Mesh(new THREE.PlaneGeometry(fw1 - fw0 - ft * 2, fy1 - ty - ft), glassMat);
  transomGlass.position.set(0, (ty + fy1) / 2 - 0.005, fz); winGroup.add(transomGlass);
  fbox(0.03, fy1 - ty - ft, 0.04, 0, (ty + fy1) / 2, fz);
  // casements, hinged on the outer jambs, opening outward
  const cw = (fw1 - fw0 - ft * 2) / 2, ch = ty - fy0 - ft - 0.025;
  const casements = [];
  for (const side of [-1, 1]) {
    const hinge = new THREE.Group();
    hinge.position.set(side * (fw1 - ft), fy0 + ft + 0.0, fz);
    const sash = new THREE.Group();
    sash.position.x = -side * cw / 2;
    hinge.add(sash);
    const st = 0.045;
    fbox(cw, st, 0.05, 0, st / 2, 0, frameMat, sash);
    fbox(cw, st, 0.05, 0, ch - st / 2, 0, frameMat, sash);
    fbox(st, ch, 0.05, -cw / 2 + st / 2, ch / 2, 0, frameMat, sash);
    fbox(st, ch, 0.05, cw / 2 - st / 2, ch / 2, 0, frameMat, sash);
    // glazing bars: 2 x 3 panes
    fbox(0.022, ch - st * 2, 0.032, 0, ch / 2, 0, frameMat, sash);
    for (const k of [1, 2]) fbox(cw - st * 2, 0.022, 0.032, 0, st + (ch - st * 2) * k / 3, 0, frameMat, sash);
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(cw - st * 2, ch - st * 2), glassMat);
    gl.position.set(0, ch / 2, 0); sash.add(gl);
    // brass handle (on the meeting stile)
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.11, 12), brass);
    handle.position.set(side * (cw / 2 - 0.03), ch * 0.5, 0.045); sash.add(handle);
    const hk = new THREE.Mesh(new THREE.SphereGeometry(0.014, 16, 12), brass); hk.position.set(side * (cw / 2 - 0.03), ch * 0.5 - 0.06, 0.045); sash.add(hk);
    sash.traverse((o) => { if (o.isMesh) { o.userData = { act: 'window', hint: 'Open / close the window' }; interactive.push(o); } });
    winGroup.add(hinge);
    casements.push({ hinge, side });
  }
  // rain-on-glass overlay (driven by weather.js)
  const rainGlass = new THREE.Mesh(new THREE.PlaneGeometry(fw1 - fw0 - ft * 2, fy1 - fy0 - ft * 2), null);
  rainGlass.position.set(0, (fy0 + fy1) / 2, fz + 0.03);
  rainGlass.renderOrder = 5;
  g.add(rainGlass);

  // ---------------- curtains (pleated linen, sway with wind when the window is open)
  const curtainU = { uTime: { value: 0 }, uWind: { value: 0 } };
  const curtainMat = new THREE.MeshPhysicalMaterial({ color: 0xf1ebdf, roughness: 0.9, side: THREE.DoubleSide, transparent: true, opacity: 0.9, sheen: 1, sheenColor: new THREE.Color(0xfff4e0), sheenRoughness: 0.6, envMap, envMapIntensity: 0.4 });
  curtainMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, curtainU);
    sh.vertexShader = 'uniform float uTime; uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
      vec3 transformed = vec3(position);
      float hang = clamp((1.25 - position.y) / 2.5, 0.0, 1.0);
      float sway = (sin(uTime * 0.9 + position.y * 1.7 + position.x * 3.0) * 0.6 + sin(uTime * 2.1 + position.x * 7.0) * 0.25) * uWind * hang;
      transformed.z += sway * 0.12 + uWind * hang * 0.08;
      transformed.x += sway * 0.03;`);
  };
  for (const side of [-1, 1]) {
    const geo = new THREE.PlaneGeometry(0.62, 2.5, 48, 24);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      const gather = 0.6 + 0.4 * ((y + 1.25) / 2.5);
      p.setZ(i, Math.sin(x * 38) * 0.022 * (1.2 - gather * 0.5));
      p.setX(i, x * gather);
    }
    geo.computeVertexNormals();
    const c = new THREE.Mesh(geo, curtainMat);
    c.position.set(side * (R.win.x1 + 0.12), 1.55, R.zWall + 0.07);
    c.receiveShadow = true;
    g.add(c);
  }
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 2.6, 16), brass);
  rod.rotation.z = Math.PI / 2; rod.position.set(0, 2.82, R.zWall + 0.07); g.add(rod);
  for (const sx of [-1.32, 1.32]) { const f = new THREE.Mesh(new THREE.SphereGeometry(0.028, 16, 12), brass); f.position.set(sx, 2.82, R.zWall + 0.07); g.add(f); }

  // ---------------- walnut writing desk
  const desk = new THREE.Group(); g.add(desk);
  const dW = R.deskW, dD = R.deskZ1 - R.deskZ0, dCz = (R.deskZ0 + R.deskZ1) / 2;
  const top = new THREE.Mesh(new RoundedBoxGeometry(dW, 0.042, dD, 4, 0.012), woodMat);
  top.position.set(0, R.deskTop - 0.021, dCz); top.castShadow = top.receiveShadow = true; desk.add(top);
  // leather writing surface
  const lt = leather(1024, 560);
  const blotter = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.56), new THREE.MeshStandardMaterial({ map: lt.map, normalMap: lt.normalMap, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.62, envMap, envMapIntensity: 0.5 }));
  blotter.rotation.x = -Math.PI / 2; blotter.position.set(0, R.deskTop + 0.0008, dCz + 0.02); blotter.receiveShadow = true; desk.add(blotter);
  // apron + drawers
  const apronMat = woodMat;
  const apron = new THREE.Mesh(new THREE.BoxGeometry(dW - 0.06, 0.15, 0.02), apronMat);
  apron.position.set(0, R.deskTop - 0.042 - 0.075, R.deskZ1 - 0.03); apron.castShadow = true; desk.add(apron);
  const drawerMat = woodMat;
  for (const sx of [-1, 1]) {
    const dr = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.12, 0.02, 2, 0.004), drawerMat);
    dr.position.set(sx * 0.5, R.deskTop - 0.042 - 0.075, R.deskZ1 - 0.016); desk.add(dr);
    const pull = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.004, 8, 20, Math.PI), brass);
    pull.position.set(sx * 0.5, R.deskTop - 0.11, R.deskZ1 - 0.002); pull.rotation.z = Math.PI; desk.add(pull);
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.003, 24), brass);
    plate.rotation.x = Math.PI / 2; plate.position.set(sx * 0.5, R.deskTop - 0.105, R.deskZ1 - 0.005); desk.add(plate);
  }
  // tapered legs
  const legGeo = new THREE.CylinderGeometry(0.03, 0.02, R.deskTop - 0.04, 16);
  for (const [x, z] of [[-dW / 2 + 0.05, R.deskZ1 - 0.05], [dW / 2 - 0.05, R.deskZ1 - 0.05], [-dW / 2 + 0.05, R.deskZ0 + 0.05], [dW / 2 - 0.05, R.deskZ0 + 0.05]]) {
    const leg = new THREE.Mesh(legGeo, woodMat); leg.position.set(x, (R.deskTop - 0.04) / 2, z); leg.castShadow = true; desk.add(leg);
  }

  // ---------------- bookshelf on the right wall, with a globe
  const shelf = new THREE.Group(); g.add(shelf);
  shelf.position.set(R.x1 - 0.2, 0, 0.75);
  const sideGeo = new THREE.BoxGeometry(0.36, 2.2, 0.03);
  for (const z of [-0.6, 0.6]) { const s = new THREE.Mesh(sideGeo, beamMat); s.position.set(0, 1.1, z); s.castShadow = true; s.receiveShadow = true; shelf.add(s); }
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.02, 2.2, 1.2), beamMat); back.position.set(0.17, 1.1, 0); shelf.add(back);
  const r = rng(12);
  const spineCols = ['#5b1d1a', '#1d3a2f', '#20304f', '#6b4a22', '#3c2a3a', '#7a6a4a', '#2b2b2b', '#8a3a24'];
  const titles = ['Odyssey', 'Moby-Dick', 'The Waves', 'Leopardi', 'Ovid', 'Basho', 'Neruda', 'Calvino', 'Woolf', 'Conrad', 'Sappho', 'Rilke'];
  const spineMats = titles.map((t, i) => new THREE.MeshStandardMaterial({ map: bookSpine(t, spineCols[i % spineCols.length]), roughness: 0.7, envMap, envMapIntensity: 0.4 }));
  const plainMats = spineCols.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, envMap, envMapIntensity: 0.4 }));
  const pageMat = new THREE.MeshStandardMaterial({ color: 0xe8dfc8, roughness: 0.9 });
  for (let s = 0; s < 5; s++) {
    const y = 0.12 + s * 0.44;
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, 1.17), beamMat); board.position.set(0, y, 0); board.receiveShadow = true; board.castShadow = true; shelf.add(board);
    if (s === 4) continue;
    let z = -0.56;
    while (z < (s === 2 ? 0.05 : 0.55)) {
      const bw = 0.025 + r() * 0.035, bh = 0.24 + r() * 0.12, bd = 0.17 + r() * 0.08;
      if (r() < 0.08) { z += 0.06; continue; }
      const mi = Math.floor(r() * spineMats.length);
      const cover = plainMats[mi % plainMats.length];
      // BoxGeometry face order: +x, -x, +y, -y, +z, -z — the -x face looks into the room
      const b = new THREE.Mesh(new THREE.BoxGeometry(bd, bh, bw), [pageMat, spineMats[mi], pageMat, pageMat, cover, cover]);
      b.position.set(0.15 - bd / 2, y + 0.0125 + bh / 2, z + bw / 2);
      b.castShadow = true; b.receiveShadow = true;
      if (r() < 0.1) b.rotation.x = 0.12;
      shelf.add(b);
      z += bw + 0.002;
    }
  }
  // globe on the middle shelf
  const globeTex = (() => {
    const N = makeNoise2(77);
    const c = canvas(1024, 512), x = c.getContext('2d');
    const img = x.createImageData(1024, 512);
    for (let j = 0; j < 512; j++) for (let i = 0; i < 1024; i++) {
      const lon = i / 1024 * Math.PI * 2, lat = (j / 512 - 0.5) * Math.PI;
      const px = Math.cos(lat) * Math.cos(lon), py = Math.sin(lat), pz = Math.cos(lat) * Math.sin(lon);
      const n = N.fbm(px * 1.6 + 3, py * 1.6 + pz * 1.3, 5) + N.noise(pz * 2 + 1, px * 2) * 0.3;
      const k = (j * 1024 + i) * 4;
      const s = 0.92 + N.noise(i / 3, j / 3) * 0.06;
      if (n > 0.07) { img.data[k] = 205 * s; img.data[k + 1] = 178 * s; img.data[k + 2] = 120 * s; }
      else { img.data[k] = 160 * s; img.data[k + 1] = 170 * s; img.data[k + 2] = 140 * s; }
      img.data[k + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    x.strokeStyle = 'rgba(80,60,40,.35)'; x.lineWidth = 1;
    for (let i = 0; i < 24; i++) { x.beginPath(); x.moveTo(i * 1024 / 24, 0); x.lineTo(i * 1024 / 24, 512); x.stroke(); }
    for (let j = 1; j < 12; j++) { x.beginPath(); x.moveTo(0, j * 512 / 12); x.lineTo(1024, j * 512 / 12); x.stroke(); }
    return canvasTex(c);
  })();
  const globe = new THREE.Group();
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.13, 48, 32), new THREE.MeshPhysicalMaterial({ map: globeTex, roughness: 0.35, clearcoat: 0.7, envMap }));
  sphere.rotation.z = 0.41;
  const meridian = new THREE.Mesh(new THREE.TorusGeometry(0.142, 0.005, 8, 48), brass); meridian.rotation.y = Math.PI / 2; meridian.rotation.x = 0.41;
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.07, 0.12, 24), beamMat); stand.position.y = -0.19;
  globe.add(sphere, meridian, stand);
  globe.position.set(0, 0.12 + 2 * 0.44 + 0.27, 0.33);
  shelf.add(globe);
  sphere.userData = { act: 'globe', hint: 'Spin the globe' };
  interactive.push(sphere);

  // ---------------- sea chart on the left wall
  const chart = new THREE.Group();
  const chartPic = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.75), new THREE.MeshStandardMaterial({ map: seaChart(), roughness: 0.8, envMap, envMapIntensity: 0.4 }));
  const chartFrame = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.83, 0.03), beamMat); chartFrame.position.z = -0.016;
  const chartGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.75), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.06, roughness: 0.03, envMap, depthWrite: false }));
  chartGlass.position.z = 0.004;
  chart.add(chartFrame, chartPic, chartGlass);
  chart.position.set(R.x0 + 0.02, 1.7, 0.55); chart.rotation.y = Math.PI / 2;
  g.add(chart);

  // potted olive in the left corner
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.36, 24), new THREE.MeshStandardMaterial({ color: 0xa65a35, roughness: 0.85, envMap, envMapIntensity: 0.4 }));
  pot.position.set(R.x0 + 0.38, 0.18, R.zWall + 0.42); pot.castShadow = true; g.add(pot);
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x6b7d4f, roughness: 0.7, side: THREE.DoubleSide, envMap, envMapIntensity: 0.4 });
  const leafGeo = new THREE.PlaneGeometry(0.018, 0.075);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.03, 1.1, 8), new THREE.MeshStandardMaterial({ color: 0x5a4a3a, roughness: 0.9 }));
  trunk.position.set(pot.position.x, 0.85, pot.position.z); trunk.rotation.z = 0.08; g.add(trunk);
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, 900);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 900; i++) {
    const a = r() * Math.PI * 2, rad = Math.sqrt(r()) * 0.42, hy = 1.35 + (r() - 0.5) * 0.55 * (1 - rad);
    dummy.position.set(pot.position.x + Math.cos(a) * rad + 0.05, hy, pot.position.z + Math.sin(a) * rad);
    dummy.rotation.set(r() * 3, r() * 3, r() * 3);
    dummy.updateMatrix(); leaves.setMatrixAt(i, dummy.matrix);
  }
  leaves.castShadow = true; g.add(leaves);

  // all interior materials: no outdoor fog
  g.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { if (m) m.fog = false; }); });

  return {
    group: g, interactive, casements, curtainU, rainGlass, globe: sphere,
    windowOpen: 0, windowTarget: 0,
    update(dt, t, wind) {
      this.windowOpen += (this.windowTarget - this.windowOpen) * (1 - Math.exp(-dt * 2.2));
      const e = this.windowOpen;
      for (const c of casements) c.hinge.rotation.y = -c.side * e * 2.95;
      curtainU.uTime.value = t;
      curtainU.uWind.value = e * (0.35 + wind * 0.9);
      sphere.rotation.y += this.globeSpin * dt; this.globeSpin *= Math.exp(-dt * 0.6);
    },
    globeSpin: 0.05,
  };
}
