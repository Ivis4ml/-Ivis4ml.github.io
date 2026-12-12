// Desk accessories: brass lamp, espresso cup with steam + moka pot, wax-seal kit with candle,
// fountain pen and inkwell, carriage clock, paper stacks, books and a shell.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ROOM } from './room.js';
import { clockDial, bookSpine } from './textures.js';
import { GLSL_NOISE, lerp, clamp, easeInOut, rng } from './util.js';
import { paperBase, PW, PH } from './paper.js';

const lathe = (pts, seg = 48) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);

export function buildProps(envMap) {
  const g = new THREE.Group();
  g.name = 'props';
  const Y = ROOM.deskTop;
  const interactive = [];
  const M = {
    brass: new THREE.MeshStandardMaterial({ color: 0xd8ab5c, metalness: 1, roughness: 0.22, envMap }),
    brassDark: new THREE.MeshStandardMaterial({ color: 0x9a7438, metalness: 1, roughness: 0.4, envMap }),
    porcelain: new THREE.MeshPhysicalMaterial({ color: 0xf8f5ee, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05, envMap }),
    gold: new THREE.MeshStandardMaterial({ color: 0xe0b860, metalness: 1, roughness: 0.25, envMap }),
    coffee: new THREE.MeshPhysicalMaterial({ color: 0x2a140a, roughness: 0.08, clearcoat: 1, envMap }),
    crema: new THREE.MeshStandardMaterial({ color: 0x8a5a32, roughness: 0.5, envMap }),
    alu: new THREE.MeshStandardMaterial({ color: 0xb9bcc0, metalness: 1, roughness: 0.38, envMap }),
    blackPl: new THREE.MeshPhysicalMaterial({ color: 0x111111, roughness: 0.3, clearcoat: 0.8, envMap }),
    walnut: new THREE.MeshPhysicalMaterial({ color: 0x4a2a17, roughness: 0.4, clearcoat: 0.8, envMap }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transmission: 0, transparent: true, opacity: 0.25, envMap, depthWrite: false }),
    ink: new THREE.MeshStandardMaterial({ color: 0x0b1030, roughness: 0.1, envMap }),
    wax: new THREE.MeshStandardMaterial({ color: 0xf0e8d6, roughness: 0.65, envMap, envMapIntensity: 0.3 }),
  };
  const add = (mesh, x, y, z, parent = g) => { mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh; };
  const tag = (obj, act, hint) => { obj.traverse((o) => { if (o.isMesh) { o.userData = { act, hint }; interactive.push(o); } }); };

  // ---------------------------------------------------------------- brass desk lamp
  const lamp = new THREE.Group();
  lamp.position.set(-0.6, Y, -0.74);
  add(new THREE.Mesh(lathe([[0, 0], [0.105, 0], [0.11, 0.008], [0.1, 0.02], [0.06, 0.03], [0.02, 0.04], [0, 0.042]]), M.brass), 0, 0, 0, lamp);
  const column = add(new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.011, 0.36, 20), M.brass), 0, 0.22, 0, lamp);
  add(new THREE.Mesh(new THREE.SphereGeometry(0.016, 20, 14), M.brass), 0, 0.4, 0, lamp);
  // arm reaching forward-right toward the typewriter
  const arm = new THREE.Group(); arm.position.set(0, 0.4, 0); lamp.add(arm);
  arm.rotation.y = 1.3;
  const armBar = add(new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.22, 16), M.brass), 0, 0.03, 0.1, arm);
  armBar.rotation.x = Math.PI / 2 - 0.25;
  const shade = new THREE.Group(); shade.position.set(0, 0.055, 0.21); shade.rotation.x = 0.75; arm.add(shade);
  const shadeBrass = M.brass.clone(); shadeBrass.side = THREE.DoubleSide;
  const shadeOuter = add(new THREE.Mesh(lathe([[0.004, 0.07], [0.03, 0.068], [0.06, 0.05], [0.085, 0.02], [0.098, -0.01], [0.1, -0.016]], 64), shadeBrass), 0, 0, 0, shade);
  const shadeInnerMat = new THREE.MeshStandardMaterial({ color: 0xf5efe2, roughness: 0.5, side: THREE.BackSide, emissive: 0xffd9a0, emissiveIntensity: 0 });
  add(new THREE.Mesh(lathe([[0.003, 0.067], [0.03, 0.065], [0.059, 0.047], [0.084, 0.017], [0.097, -0.013]], 64), shadeInnerMat), 0, 0, 0, shade);
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff3dc, emissive: 0xffc070, emissiveIntensity: 0, roughness: 0.2 });
  const bulb = add(new THREE.Mesh(new THREE.SphereGeometry(0.024, 24, 16), bulbMat), 0, 0.022, 0, shade);
  bulb.castShadow = false;
  // pull chain
  const chainMat = M.brassDark;
  for (let i = 0; i < 9; i++) add(new THREE.Mesh(new THREE.SphereGeometry(0.0022, 8, 6), chainMat), 0.07, -0.012 - i * 0.0065, 0.02, shade);
  const pullBead = add(new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.016, 12), M.brass), 0.07, -0.078, 0.02, shade);
  tag(lamp, 'lamp', 'Lamp');
  const spot = new THREE.SpotLight(0xffc98f, 0, 4.0, 0.95, 0.55, 1.6);
  spot.position.set(0, 0.0, 0); spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024); spot.shadow.bias = -0.0004; spot.shadow.normalBias = 0.01; spot.shadow.camera.near = 0.03; spot.shadow.radius = 4;
  shade.add(spot);
  const spotTarget = new THREE.Object3D(); spotTarget.position.set(0, -1, 0.1); shade.add(spotTarget); spot.target = spotTarget;
  const glow = new THREE.PointLight(0xffb870, 0, 1.6, 2);
  glow.position.set(0, 0.0, 0); shade.add(glow);
  g.add(lamp);

  // ---------------------------------------------------------------- espresso cup, saucer, steam
  const cup = new THREE.Group();
  cup.position.set(0.44, Y, -0.36);
  const saucer = add(new THREE.Mesh(lathe([[0, 0.001], [0.04, 0.001], [0.06, 0.006], [0.072, 0.012], [0.074, 0.014], [0.07, 0.013], [0.058, 0.008], [0.03, 0.006], [0, 0.006]], 64), M.porcelain), 0, 0, 0, cup);
  add(new THREE.Mesh(new THREE.TorusGeometry(0.073, 0.0012, 6, 64), M.gold), 0, 0.0135, 0, cup).rotation.x = Math.PI / 2;
  const cupBody = new THREE.Group(); cupBody.position.y = 0.006; cup.add(cupBody);
  const cupPts = [[0, 0], [0.022, 0], [0.026, 0.004], [0.034, 0.02], [0.039, 0.04], [0.041, 0.055], [0.0395, 0.056], [0.037, 0.054], [0.035, 0.04], [0.03, 0.02], [0.02, 0.008], [0, 0.007]];
  add(new THREE.Mesh(lathe(cupPts, 64), M.porcelain), 0, 0, 0, cupBody);
  add(new THREE.Mesh(new THREE.TorusGeometry(0.0402, 0.0011, 6, 64), M.gold), 0, 0.0555, 0, cupBody).rotation.x = Math.PI / 2;
  const handle = add(new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0035, 10, 24, Math.PI * 1.3), M.porcelain), 0.043, 0.032, 0, cupBody);
  handle.rotation.z = -Math.PI * 0.65;
  const liquid = new THREE.Group(); cupBody.add(liquid);
  const coffeeTop = add(new THREE.Mesh(new THREE.CircleGeometry(1, 48), M.coffee), 0, 0, 0, liquid);
  coffeeTop.rotation.x = -Math.PI / 2;
  const cremaRing = add(new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48), M.crema), 0, 0.0002, 0, liquid);
  cremaRing.rotation.x = -Math.PI / 2;
  tag(cup, 'coffee', 'Coffee');
  g.add(cup);
  // steam: two crossed billboards with a curling noise plume
  const steamU = { uTime: { value: 0 }, uAmount: { value: 1 }, uLight: { value: new THREE.Color(1, 0.95, 0.88) } };
  const steamMat = new THREE.ShaderMaterial({
    uniforms: steamU, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform float uTime; uniform float uAmount; uniform vec3 uLight; varying vec2 vUv;
      ${GLSL_NOISE}
      void main(){
        vec2 p = vUv; float t = uTime;
        float y = p.y;
        float curl = (fbm2(vec2(y * 2.2 - t * 0.35, t * 0.12)) - 0.5) * 0.55 * y;
        float x = p.x - 0.5 - curl - sin(y * 7.0 - t * 1.3) * 0.04 * y;
        float width = 0.05 + 0.22 * y;
        float body = exp(-x * x / (width * width));
        float n = fbm2(vec2(p.x * 4.0, y * 3.0 - t * 0.6)) ;
        float wisps = smoothstep(0.35, 0.85, n + 0.15 * sin(y * 20.0 - t * 3.0));
        float a = body * wisps * smoothstep(0.0, 0.12, y) * (1.0 - smoothstep(0.45, 1.0, y)) * 0.32 * uAmount;
        gl_FragColor = vec4(uLight, a);
      }`,
  });
  const steam = new THREE.Group();
  for (let i = 0; i < 2; i++) { const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.24), steamMat); pl.position.y = 0.12; pl.rotation.y = i * Math.PI / 2 + 0.3; steam.add(pl); }
  steam.position.set(0, 0.05, 0); cupBody.add(steam);
  steam.children.forEach((c) => { c.renderOrder = 10; });

  // moka pot (octagonal)
  const moka = new THREE.Group(); moka.position.set(0.66, Y, -0.46);
  const oct = (r0, r1, h) => new THREE.CylinderGeometry(r1, r0, h, 8);
  add(new THREE.Mesh(oct(0.045, 0.036, 0.075), M.alu), 0, 0.0375, 0, moka);
  add(new THREE.Mesh(oct(0.04, 0.034, 0.012), M.alu), 0, 0.081, 0, moka);
  add(new THREE.Mesh(oct(0.034, 0.046, 0.08), M.alu), 0, 0.127, 0, moka);
  add(new THREE.Mesh(new THREE.ConeGeometry(0.046, 0.025, 8), M.alu), 0, 0.18, 0, moka);
  add(new THREE.Mesh(new THREE.SphereGeometry(0.008, 12, 8), M.blackPl), 0, 0.196, 0, moka);
  const mh = add(new THREE.Mesh(new RoundedBoxGeometry(0.012, 0.08, 0.016, 2, 0.004), M.blackPl), -0.06, 0.13, 0, moka); mh.rotation.z = 0.15;
  const spout = add(new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.03, 8), M.alu), 0.05, 0.16, 0, moka); spout.rotation.z = -1.0;
  moka.rotation.y = -0.4;
  tag(moka, 'moka', 'Pour another cup');
  g.add(moka);

  // ---------------------------------------------------------------- wax-seal kit + candle
  const kit = new THREE.Group(); kit.position.set(0.5, Y, -0.76); g.add(kit);
  const stamp = new THREE.Group(); stamp.position.set(0, 0, 0);
  add(new THREE.Mesh(lathe([[0, 0], [0.016, 0], [0.016, 0.006], [0.009, 0.012], [0.007, 0.02], [0, 0.02]], 32), M.brass), 0, 0, 0, stamp);
  add(new THREE.Mesh(lathe([[0, 0], [0.008, 0], [0.011, 0.02], [0.009, 0.05], [0.006, 0.07], [0.012, 0.085], [0.013, 0.095], [0.008, 0.105], [0, 0.106]], 32), M.walnut), 0, 0.02, 0, stamp);
  kit.add(stamp);
  tag(stamp, 'seal', 'Seal stamp — click, then click the paper');
  const waxColors = { crimson: 0x8e1016, forest: 0x1f4a2c, navy: 0x1c2f5c, gold: 0xb9862e };
  const sticks = new THREE.Group(); sticks.position.set(0.05, 0.006, 0.07); kit.add(sticks);
  Object.entries(waxColors).forEach(([k, c], i) => {
    const st = add(new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.11, 16), new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, envMap })), i * 0.013, 0, 0, sticks);
    st.rotation.x = Math.PI / 2; st.rotation.z = 0.2;
    st.userData = { act: 'wax', wax: k, hint: `${k[0].toUpperCase() + k.slice(1)} wax` };
    interactive.push(st);
  });
  // candle in a brass chamberstick
  const cs = new THREE.Group(); cs.position.set(-0.09, 0, 0.0); kit.add(cs);
  add(new THREE.Mesh(lathe([[0, 0], [0.055, 0], [0.058, 0.006], [0.05, 0.01], [0.014, 0.014], [0.013, 0.03], [0.018, 0.034], [0, 0.034]], 48), M.brass), 0, 0, 0, cs);
  const ring = add(new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.0035, 8, 20), M.brass), 0.064, 0.012, 0, cs); ring.rotation.y = Math.PI / 2;
  const candle = add(new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.085, 24), M.wax), 0, 0.034 + 0.0425, 0, cs);
  const wick = add(new THREE.Mesh(new THREE.CylinderGeometry(0.0007, 0.0007, 0.008, 6), new THREE.MeshBasicMaterial({ color: 0x1a1008 })), 0, 0.123, 0, cs);
  const flameU = { uTime: { value: 0 }, uOn: { value: 1 } };
  const flame = new THREE.Mesh(new THREE.PlaneGeometry(0.018, 0.04), new THREE.ShaderMaterial({
    uniforms: flameU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; uniform float uTime; void main(){ vUv = uv; vec3 p = position; p.x += sin(uTime*7.0 + p.y*60.0)*0.0012*(uv.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.0); }`,
    fragmentShader: `varying vec2 vUv; uniform float uTime; uniform float uOn;
      void main(){ vec2 p = vUv - vec2(0.5, 0.28); p.x *= 2.6;
        float flick = 1.0 + 0.08*sin(uTime*13.0) + 0.05*sin(uTime*29.0);
        float d = length(vec2(p.x, p.y < 0.0 ? p.y * 2.2 : p.y * 0.85 / flick));
        float core = smoothstep(0.30, 0.0, d);
        float blue = smoothstep(0.12, 0.0, length(vec2(p.x*1.3, p.y + 0.12))) * 0.6;
        vec3 col = mix(vec3(1.0, 0.45, 0.08), vec3(1.0, 0.92, 0.7), core);
        col = mix(col, vec3(0.25, 0.35, 1.0), blue * (1.0 - core));
        gl_FragColor = vec4(col * 2.4, smoothstep(0.42, 0.05, d) * uOn); }`,
  }));
  flame.position.set(0, 0.137, 0); cs.add(flame); flame.renderOrder = 11;
  const candleLight = new THREE.PointLight(0xff9a4a, 0, 2.2, 2);
  candleLight.position.set(0, 0.16, 0); cs.add(candleLight);
  tag(cs, 'candle', 'Candle');
  flame.userData = { act: 'candle', hint: 'Candle' }; interactive.push(flame);

  // ---------------------------------------------------------------- fountain pen + inkwell
  const pen = new THREE.Group(); pen.position.set(-0.4, Y + 0.0065, -0.33); pen.rotation.y = 0.5; g.add(pen);
  const barrel = add(new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0055, 0.09, 24), M.blackPl), 0, 0, -0.02, pen); barrel.rotation.x = Math.PI / 2;
  const cap = add(new THREE.Mesh(new THREE.CylinderGeometry(0.0066, 0.0064, 0.06, 24), M.blackPl), 0, 0, 0.05, pen); cap.rotation.x = Math.PI / 2;
  add(new THREE.Mesh(new THREE.TorusGeometry(0.0066, 0.0011, 6, 24), M.gold), 0, 0, 0.022, pen);
  const clip = add(new THREE.Mesh(new THREE.BoxGeometry(0.0018, 0.0016, 0.04), M.gold), 0, 0.0068, 0.055, pen);
  const nib = add(new THREE.Mesh(new THREE.ConeGeometry(0.0045, 0.02, 16), M.gold), 0, 0, -0.074, pen); nib.rotation.x = -Math.PI / 2;
  const well = new THREE.Group(); well.position.set(-0.52, Y, -0.48); g.add(well);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.045, 6), M.glass), 0, 0.0225, 0, well);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.031, 0.026, 6), M.ink), 0, 0.014, 0, well);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.012, 24), M.brass), 0, 0.051, 0, well);

  // ---------------------------------------------------------------- carriage clock (shows scene time)
  const clock = new THREE.Group(); clock.position.set(0.68, Y, -0.8); clock.rotation.y = -0.35; g.add(clock);
  add(new THREE.Mesh(new RoundedBoxGeometry(0.075, 0.1, 0.055, 3, 0.004), M.brass), 0, 0.055, 0, clock);
  add(new THREE.Mesh(new RoundedBoxGeometry(0.085, 0.01, 0.065, 2, 0.003), M.brass), 0, 0.005, 0, clock);
  add(new THREE.Mesh(new RoundedBoxGeometry(0.085, 0.008, 0.065, 2, 0.003), M.brass), 0, 0.108, 0, clock);
  const chandle = add(new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.0025, 8, 24, Math.PI), M.brass), 0, 0.112, 0, clock);
  const dial = add(new THREE.Mesh(new THREE.CircleGeometry(0.028, 48), new THREE.MeshStandardMaterial({ map: clockDial(), roughness: 0.4, envMap, envMapIntensity: 0.6 })), 0, 0.058, 0.0277, clock);
  const handMat = new THREE.MeshStandardMaterial({ color: 0x1a1410, metalness: 0.5, roughness: 0.4 });
  const hourHand = new THREE.Group(); hourHand.position.set(0, 0.058, 0.0285); clock.add(hourHand);
  const minHand = new THREE.Group(); minHand.position.set(0, 0.058, 0.029); clock.add(minHand);
  const hh = new THREE.Mesh(new THREE.BoxGeometry(0.0022, 0.015, 0.0005), handMat); hh.position.y = 0.0065; hourHand.add(hh);
  const mm = new THREE.Mesh(new THREE.BoxGeometry(0.0016, 0.022, 0.0005), handMat); mm.position.y = 0.0095; minHand.add(mm);
  const cglass = add(new THREE.Mesh(new THREE.PlaneGeometry(0.066, 0.088), M.glass), 0, 0.055, 0.0278, clock); cglass.castShadow = false;
  tag(clock, 'clock', 'Carriage clock');

  // ---------------------------------------------------------------- paper stacks
  const paperMat = new THREE.MeshStandardMaterial({ color: 0xf3eee0, roughness: 0.85, envMap, envMapIntensity: 0.4 });
  const fresh = new THREE.Group(); fresh.position.set(-0.36, Y, -0.66); fresh.rotation.y = 0.06; g.add(fresh);
  const fr = rng(4);
  for (let i = 0; i < 14; i++) {
    const s = add(new THREE.Mesh(new THREE.BoxGeometry(0.2159, 0.0012, 0.2794), paperMat), fr.gauss() * 0.0012, 0.0008 + i * 0.0013, fr.gauss() * 0.0015, fresh);
    s.rotation.y = fr.gauss() * 0.006;
  }
  tag(fresh, 'newsheet', 'Fresh paper — roll in a new sheet');
  // finished pages (top page textured with the last finished sheet)
  const done = new THREE.Group(); done.position.set(0.33, Y, -0.58); done.rotation.y = -0.12; g.add(done);
  const doneTopCanvas = document.createElement('canvas'); doneTopCanvas.width = PW / 2; doneTopCanvas.height = PH / 2;
  const doneTex = new THREE.CanvasTexture(doneTopCanvas); doneTex.colorSpace = THREE.SRGBColorSpace; doneTex.anisotropy = 8;
  const doneTopMat = new THREE.MeshStandardMaterial({ map: doneTex, roughness: 0.85, envMap, envMapIntensity: 0.4 });
  const doneTop = add(new THREE.Mesh(new THREE.PlaneGeometry(0.2159, 0.2794), doneTopMat), 0, 0, 0, done);
  doneTop.rotation.x = -Math.PI / 2;
  const doneSheets = [];
  tag(done, 'pages', 'Finished pages');
  done.visible = false;

  // books with a shell on top
  const books = new THREE.Group(); books.position.set(-0.68, Y, -0.48); books.rotation.y = 0.25; g.add(books);
  const bcols = [0x5b1d1a, 0x20304f, 0x2f4a36];
  let by = 0;
  [[0.16, 0.03, 0.23], [0.15, 0.025, 0.21], [0.13, 0.022, 0.19]].forEach(([w, h, d], i) => {
    const b = add(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, 0.003), [new THREE.MeshStandardMaterial({ color: bcols[i], roughness: 0.7, envMap })]), 0, by + h / 2, 0, books);
    b.rotation.y = (i - 1) * 0.08;
    by += h;
  });
  // shell: twisted lathe
  const shellGeo = (() => {
    const pts = []; for (let i = 0; i <= 20; i++) { const t = i / 20; pts.push(new THREE.Vector2(0.024 * Math.sin(t * Math.PI) * (1 - t * 0.4), t * 0.05)); }
    const geo = new THREE.LatheGeometry(pts, 40); const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const a = Math.atan2(z, x); const rr = Math.hypot(x, z) * (1 + 0.12 * Math.sin(a * 14)); p.setXYZ(i, Math.cos(a + y * 30) * rr, y, Math.sin(a + y * 30) * rr); }
    geo.computeVertexNormals(); geo.rotateZ(Math.PI / 2.2); return geo;
  })();
  const shell = add(new THREE.Mesh(shellGeo, new THREE.MeshPhysicalMaterial({ color: 0xf1d7c2, roughness: 0.3, clearcoat: 0.6, sheen: 0.5, sheenColor: new THREE.Color(0xffd0b0), envMap })), 0.01, by + 0.016, 0, books);

  // ---------------------------------------------------------------- state & behaviour
  const state = {
    lampOn: true, lampLevel: 0, candleOn: true, coffee: 1, temp: 1, sip: 0, sipping: false,
    waxColor: 'crimson',
  };
  const cupHome = cup.position.clone();
  function setCoffeeLevel(l) {
    const y = lerp(0.016, 0.049, l);
    liquid.position.y = y;
    const r = lerp(0.028, 0.038, Math.pow(l, 0.8));
    liquid.scale.setScalar(r);
    liquid.visible = l > 0.02;
  }
  setCoffeeLevel(1);

  return {
    group: g, interactive, spot, glow, candleLight, state, steamU, flameU,
    lampShade: shade, cup, clock,
    doneCanvas: doneTopCanvas, doneTex, doneGroup: done,
    toggleLamp() { state.lampOn = !state.lampOn; return state.lampOn; },
    toggleCandle() { state.candleOn = !state.candleOn; return state.candleOn; },
    sip(cam) {
      if (state.sipping || state.coffee <= 0.02) return false;
      state.sipping = true; state.sip = 0; return true;
    },
    refill() { state.coffee = 1; state.temp = 1; setCoffeeLevel(1); },
    setFinished(srcCanvas, count) {
      const c = doneTopCanvas.getContext('2d');
      c.drawImage(srcCanvas, 0, 0, doneTopCanvas.width, doneTopCanvas.height);
      doneTex.needsUpdate = true;
      done.visible = count > 0;
      while (doneSheets.length < Math.min(count, 30)) {
        const i = doneSheets.length;
        const s = add(new THREE.Mesh(new THREE.BoxGeometry(0.2159, 0.0011, 0.2794), paperMat), fr.gauss() * 0.002, 0.0006 + i * 0.0012, fr.gauss() * 0.002, done);
        s.rotation.y = fr.gauss() * 0.01; doneSheets.push(s);
      }
      doneTop.position.y = 0.0013 + doneSheets.length * 0.0012;
    },
    update(dt, t, hours, cameraPos) {
      // lamp incandescent warm-up / cool-down
      const target = state.lampOn ? 1 : 0;
      state.lampLevel += (target - state.lampLevel) * (1 - Math.exp(-dt * (state.lampOn ? 9 : 5)));
      const L = state.lampLevel;
      const hum = 1 + Math.sin(t * 100) * 0.004;
      spot.intensity = 9 * L * L * hum;
      glow.intensity = 0.55 * L * L;
      bulbMat.emissiveIntensity = 6 * L * L;
      shadeInnerMat.emissiveIntensity = 0.9 * L * L;
      // candle flicker
      const f = state.candleOn ? 1 : 0;
      flameU.uTime.value = t; flameU.uOn.value = f;
      candleLight.intensity = f * (0.55 + Math.sin(t * 11) * 0.05 + Math.sin(t * 23.7) * 0.04 + Math.sin(t * 5.3) * 0.05);
      // coffee: cools over ~20 minutes, steam fades
      state.temp = Math.max(0, state.temp - dt / 1200);
      steamU.uTime.value = t;
      steamU.uAmount.value = state.coffee > 0.05 ? clamp(state.temp * 1.2, 0, 1) : 0;
      if (state.sipping) {
        state.sip += dt / 2.6;
        const s = state.sip;
        const lift = s < 0.35 ? easeInOut(s / 0.35) : s < 0.65 ? 1 : 1 - easeInOut((s - 0.65) / 0.35);
        if (cameraPos) {
          const toward = new THREE.Vector3().subVectors(cameraPos, cupHome).multiplyScalar(0.55);
          toward.y = Math.min(toward.y, 0.25);
          cup.position.copy(cupHome).addScaledVector(toward, lift * 0.65);
          cup.position.y += lift * 0.08;
        }
        cupBody.rotation.z = lift * 0.35;
        if (s > 0.4 && s < 0.6) { state.coffee = Math.max(0, state.coffee - dt * 0.6); setCoffeeLevel(state.coffee); }
        if (s >= 1) { state.sipping = false; cup.position.copy(cupHome); cupBody.rotation.z = 0; }
      }
      // clock hands
      const hrs = hours % 12, mins = (hours % 1) * 60;
      hourHand.rotation.z = -hrs / 12 * Math.PI * 2;
      minHand.rotation.z = -mins / 60 * Math.PI * 2;
    },
  };
}
