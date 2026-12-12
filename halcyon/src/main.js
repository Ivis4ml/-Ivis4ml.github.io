// Halcyon No. 5 — boot, render loop, lighting, interaction and UI wiring.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

import { clamp, lerp, smooth, damp, GLSL_NOISE } from './util.js';
import { buildRoom, ROOM } from './room.js';
import { buildProps } from './props.js';
import { Typewriter } from './typewriter.js';
import { Doc, FONTS, INKS, WAX, PW, PH, LINE_PX, renderPage } from './paper.js';
import { Sky, skyLighting } from './sky.js';
import { makeOcean } from './ocean.js';
import { Landscape, LOCATIONS } from './landscape.js';
import { Birds } from './birds.js';
import { WEATHER, makeRain, rainGlassMaterial, makeFogBank } from './weather.js';
import { AudioEngine } from './audio.js';
import { CameraRig, VIEWS } from './camera.js';
import { exportPDF, download } from './pdf.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);

// ---------------------------------------------------------------- settings
const S = Object.assign({
  loc: 'amalfi', hours: 17.6, speed: 'gentle', weather: null, aurora: true, font: 0, ink: 'k', spacing: 1,
  wax: 'crimson', emblem: 'halcyon', letter: 'H', vol: 0.8, lamp: true, window: true, quality: 'high',
}, JSON.parse(localStorage.getItem('halcyon.settings.v1') || '{}'));
if (params.get('loc') && LOCATIONS[params.get('loc')]) S.loc = params.get('loc');
if (params.get('t')) S.hours = parseFloat(params.get('t'));
if (params.get('w') && WEATHER[params.get('w')]) { S.weather = params.get('w'); S.wxLoc = S.loc; }
if (params.get('q')) S.quality = params.get('q');
const saveSettings = () => { try { localStorage.setItem('halcyon.settings.v1', JSON.stringify(S)); } catch (e) { /* ignore */ } };
const SPEEDS = { still: 0, real: 1 / 3600, gentle: 20 / 3600, brisk: 240 / 3600 };
const SPEED_NAMES = { still: 'Still', real: 'Real time', gentle: 'Gentle', brisk: 'Brisk' };

// ---------------------------------------------------------------- renderer
const canvas = $('#gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', logarithmicDepthBuffer: true, preserveDrawingBuffer: params.has('shot') });
const DPR = Math.min(window.devicePixelRatio || 1, S.quality === 'low' ? 1 : 1.75);
renderer.setPixelRatio(DPR);
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
RectAreaLightUniformsLib.init();

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.02, 80000);
const rig = new CameraRig(camera, canvas);
const pmrem = new THREE.PMREMGenerator(renderer);
const roomEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

// ---------------------------------------------------------------- build the world
const progress = (t) => { $('#progress').textContent = t; };
const doc = Doc.load() || new Doc();
let room, props, tw, sky, ocean, land, birds, rain, rainGlass, fogBank, outdoor;
const audio = new AudioEngine();
audio.vol = S.vol;
const sun = new THREE.DirectionalLight(0xffffff, 3);
const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x6b5a48, 0.3);
const winLight = new THREE.RectAreaLight(0xdde8ff, 3, 1.75, 1.45);
const bounce = new THREE.PointLight(0xffe2c0, 0, 6, 2);
let weatherNow = { ...WEATHER.clear }, weatherId = 'clear';
const interactive = [];
let ready = false;

function setupLights() {
  sun.castShadow = true;
  sun.shadow.mapSize.set(S.quality === 'low' ? 1024 : 2048, S.quality === 'low' ? 1024 : 2048);
  const sc = sun.shadow.camera; sc.left = -3.2; sc.right = 3.2; sc.top = 3.2; sc.bottom = -3.2; sc.near = 0.5; sc.far = 40;
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.025; sun.shadow.radius = 3;
  sun.target.position.set(0, 1.0, 0.3);
  scene.add(sun, sun.target, hemi);
  winLight.position.set(0, (ROOM.win.y0 + ROOM.win.y1) / 2, ROOM.zWall - 0.05);
  winLight.lookAt(0, 1.2, 2);
  scene.add(winLight);
  bounce.position.set(0, 2.4, 1.2); scene.add(bounce);
}

async function tick(msg) { if (params.has('debug')) console.warn('[stage]', msg, Math.round(performance.now())); progress(msg); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); }

async function build() {
  await document.fonts.ready;
  await Promise.all(FONTS.map((f) => document.fonts.load(`${f.style} ${f.weight} 24px ${f.family}`).catch(() => 0)));
  await document.fonts.load('italic 500 24px "Cormorant Garamond"').catch(() => 0);
  await tick('Plastering the walls…');
  room = buildRoom(roomEnv);
  scene.add(room.group);
  interactive.push(...room.interactive);
  await tick('Polishing the brass…');
  props = buildProps(roomEnv);
  scene.add(props.group);
  interactive.push(...props.interactive);
  await tick('Oiling the typebars…');
  tw = new Typewriter({ envMap: roomEnv, doc });
  tw.group.position.set(0, ROOM.deskTop + 0.001, -0.53);
  tw.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(tw.group);
  interactive.push(...tw.interactive, tw.sheet.mesh);
  tw.font = S.font; tw.setInk(S.ink);
  tw.loadPage();
  updateFinishedPile();
  await tick('Painting the sky…');
  sky = new Sky();
  scene.add(sky.mesh);
  outdoor = new THREE.Group(); scene.add(outdoor);
  ocean = makeOcean();
  outdoor.add(ocean.mesh);
  fogBank = makeFogBank(); outdoor.add(fogBank.group);
  land = new Landscape();
  scene.add(land.group);
  birds = new Birds(); scene.add(birds.group);
  rain = makeRain(); scene.add(rain.mesh);
  rainGlass = rainGlassMaterial(); room.rainGlass.material = rainGlass.material;
  setupLights();
  // interior: no outdoor fog, and every PBR surface reflects the room (not the sky probe)
  [room.group, props.group, tw.group].forEach((g) => g.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.fog = false; if (m.isMeshStandardMaterial && !m.envMap) { m.envMap = roomEnv; m.needsUpdate = true; } }); }));
  await tick(`Sailing to ${LOCATIONS[S.loc].name}…`);
  buildLocation(S.loc);
  // compile shaders up front so the first frame does not hitch
  await tick('Lighting the lamp…');
  renderer.compile(scene, camera);
  ready = true;
}

function buildLocation(id) {
  const loc = LOCATIONS[id];
  land.build(id);
  outdoor.position.y = -land.elev;
  ocean.uniforms.uHeight.value = land.heightTex;
  ocean.uniforms.uHeightRect.value.copy(land.heightRect);
  birds.setSpecies(loc.birds, land.F, loc.seed);
  setWeather(S.weather && S.wxLoc === id ? S.weather : loc.weather, true);
  audio.setLocation(id);
  envDirty = true;
  updateCaption(true);
}

// ---------------------------------------------------------------- post-processing
const rtSamples = S.quality === 'low' ? 0 : 4;
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth * DPR, innerHeight * DPR, { type: THREE.HalfFloatType, samples: rtSamples }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.16, 0.5, 1.4);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVig: { value: 0.32 }, uGrain: { value: 0.035 }, uWarm: { value: 0.0 }, uRes: { value: new THREE.Vector2(innerWidth, innerHeight) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform float uVig; uniform float uGrain; uniform float uWarm; uniform vec2 uRes; varying vec2 vUv;
    ${GLSL_NOISE}
    void main(){
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      // whisper of lateral chromatic aberration toward the edges
      vec2 off = c * r2 * 0.006;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      // warm filmic grade: lift shadows slightly, warm highlights
      col = mix(col, col * vec3(1.03, 1.0, 0.95), uWarm);
      col = col + (vec3(0.012, 0.009, 0.006)) * (1.0 - col);
      float vig = smoothstep(0.95, 0.2, r2 * (1.0 + uVig * 1.5));
      col *= mix(1.0, vig, uVig);
      float g = hash12(vUv * uRes + fract(uTime * 13.0) * 100.0) - 0.5;
      col += g * uGrain * (1.0 - col * 0.6);
      gl_FragColor = vec4(col, 1.0);
    }`,
});
composer.addPass(grade);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  bloom.setSize(w / 2, h / 2);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  grade.uniforms.uRes.value.set(w, h);
}
addEventListener('resize', resize);

// ---------------------------------------------------------------- weather & sky state
let envDirty = true, envTimer = 0, lastSunY = 0;
function setWeather(id, instant = false) {
  weatherId = id;
  S.weather = id; S.wxLoc = S.loc; saveSettings();
  if (instant) weatherNow = { ...WEATHER[id] };
  document.querySelectorAll('#wxChips .chip').forEach((c) => c.classList.toggle('on', c.dataset.v === id));
  envDirty = true;
}

const tmpV = new THREE.Vector3(), moonDir = new THREE.Vector3();
let simTime = 0;
function updateEnvironment(dt) {
  const loc = LOCATIONS[S.loc];
  const W = WEATHER[weatherId];
  for (const k of Object.keys(W)) if (typeof W[k] === 'number') weatherNow[k] = damp(weatherNow[k], W[k], 0.35, dt);
  const wx = weatherNow;
  const cloud = clamp(Math.max(loc.cloud, wx.cloud) * (weatherId === 'clear' ? 0.9 : 1), 0, 1);
  const sunDir = Sky.sunDir(S.hours, loc.lat, loc.facing, loc.season, tmpV);
  const moonH = (S.hours + 12.6) % 24;
  Sky.sunDir(moonH, loc.lat, loc.facing, loc.season + 180, moonDir);
  const u = sky.uniforms;
  u.uSun.value.copy(sunDir); u.uMoon.value.copy(moonDir);
  u.uTime.value = simTime;
  u.uCloud.value = cloud; u.uCloudDark.value = wx.dark; u.uHaze.value = loc.haze + wx.haze * 0.5;
  const night = 1 - smooth(-0.14, 0.02, sunDir.y);
  u.uAurora.value = (S.aurora && (loc.aurora || weatherId === 'clear' && loc.lat > 50) ? 1 : 0) * (1 - wx.dark);
  const L = skyLighting(sunDir.y, cloud * (0.4 + wx.dark * 0.6), wx.haze);
  u.uCloudSun.value.copy(L.sunCol).multiplyScalar(0.5 + 0.5 * L.day);
  // ground colour for the lower hemisphere of the env map
  u.uGround.value.setRGB(loc.deep[0] * 4, loc.deep[1] * 4, loc.deep[2] * 4).multiplyScalar(0.5 + L.day);
  // sun / moon light
  const moonUp = clamp(moonDir.y * 4, 0, 1);
  if (sunDir.y > -0.04) {
    sun.position.copy(sunDir).multiplyScalar(20).add(sun.target.position);
    sun.color.copy(L.sunCol);
    sun.intensity = 3.2 * L.sunI * (1 - wx.dark * 0.85);
  } else {
    sun.position.copy(moonDir).multiplyScalar(20).add(sun.target.position);
    sun.color.setRGB(0.62, 0.72, 1.0);
    sun.intensity = 0.2 * moonUp * (1 - cloud * 0.8);
  }
  hemi.color.copy(L.skyCol); hemi.groundColor.setRGB(0.25, 0.2, 0.15).multiplyScalar(L.day + 0.05);
  hemi.intensity = 0.04 + L.day * 0.28;
  winLight.color.copy(L.horizon).lerp(L.skyCol, 0.5);
  winLight.intensity = (0.1 + L.day * 3.5) * (1 - wx.dark * 0.35) + night * 0.06;
  bounce.intensity = L.day * 0.25 * (1 - wx.dark * 0.5);
  // fog / aerial perspective
  const fogD = loc.fog * wx.fog * (S.loc === 'bigsur' && weatherId !== 'clear' ? 1.4 : 1);
  if (!scene.fog) scene.fog = new THREE.FogExp2(0xffffff, fogD);
  scene.fog.density = fogD;
  scene.fog.color.copy(L.horizon).multiplyScalar(0.92);
  u.uHorizon.value.copy(scene.fog.color); u.uHorizonMix.value = clamp(0.18 + loc.haze * 0.4 + wx.haze * 0.3, 0, 0.8);
  // ocean
  const o = ocean.uniforms;
  o.uTime.value = simTime;
  o.uSwell.value = loc.swell * wx.swell;
  o.uSky.value = sky.cubeRT.texture;
  o.uSunDir.value.copy(sunDir); o.uSunCol.value.copy(L.sunCol); o.uSunI.value = L.sunI * (1 - wx.dark * 0.9);
  o.uMoonDir.value.copy(moonDir); o.uMoonI.value = moonUp * night * (1 - cloud * 0.8);
  o.uDeep.value.setRGB(...loc.deep); o.uShallow.value.setRGB(...loc.shallow); o.uScatter.value.setRGB(...loc.scatter);
  o.uClarity.value = loc.clarity * (1 - wx.dark * 0.5);
  o.uFoam.value = 0.15 + wx.wind * 0.45 + (S.loc === 'bigsur' ? 0.2 : 0);
  o.uRain.value = wx.rain; o.uChop.value = 0.7 + wx.wind * 0.6;
  o.uFogColor.value.copy(scene.fog.color); o.uFogDensity.value = fogD;
  o.uAmbient.value.copy(L.skyCol).multiplyScalar(0.35 + L.day * 0.25);
  o.uCamPos.value.copy(camera.position);
  outdoor.updateMatrixWorld();
  o.uLocalFromWorld.value.copy(outdoor.matrixWorld).invert();
  // fog bank
  fogBank.uniforms.uTime.value = simTime;
  fogBank.uniforms.uAmount.value = Math.max(wx.bank, S.loc === 'bigsur' ? 0.35 + 0.4 * (1 - smooth(9, 12, S.hours)) : 0);
  fogBank.uniforms.uColor.value.copy(L.horizon).multiplyScalar(0.95);
  fogBank.uniforms.uSunCol.value.copy(L.sunCol).multiplyScalar(L.sunI * 0.9 + 0.1);
  // rain
  rain.uniforms.uTime.value = simTime; rain.uniforms.uAmount.value = wx.rain; rain.uniforms.uWind.value = wx.wind;
  rain.uniforms.uColor.value.copy(L.horizon).multiplyScalar(0.9).addScalar(0.05);
  rainGlass.uniforms.uTime.value = simTime; rainGlass.uniforms.uAmount.value = wx.rain; rainGlass.uniforms.uWet.value = wx.rain;
  rainGlass.uniforms.uSky.value.copy(L.horizon).multiplyScalar(0.8);
  rainGlass.uniforms.uOpen.value = smooth(0.05, 0.4, room.windowOpen);
  // exposure: a little eye adaptation between noon and night
  renderer.toneMappingExposure = lerp(1.25, 0.72, L.day) * (1 + wx.dark * 0.25);
  grade.uniforms.uWarm.value = 0.5 + night * 0.5;
  // re-capture the sky into the env cube when it has changed enough
  envTimer -= dt;
  if (envDirty || (envTimer < 0 && Math.abs(sunDir.y - lastSunY) > 0.004)) {
    envTimer = 1.5; envDirty = false; lastSunY = sunDir.y;
    const tex = sky.capture(renderer, pmrem);
    scene.environment = tex;
    scene.environmentIntensity = 0.9;
  }
  // interior env intensity follows daylight + lamp
  const envI = 0.06 + L.day * 0.42 * (1 - wx.dark * 0.4) + props.state.lampLevel * 0.12;
  if (Math.abs(envI - (updateEnvironment.lastEnvI || 0)) > 0.01) {
    updateEnvironment.lastEnvI = envI;
    [room.group, props.group, tw.group].forEach((g) => g.traverse((m) => { if (m.material) [].concat(m.material).forEach((mm) => { if (mm.envMap === roomEnv) { mm.userData.baseEnv ??= mm.envMapIntensity; mm.envMapIntensity = mm.userData.baseEnv * envI; } }); }));
  }
  return { night, day: L.day, sunDir, cloud, wx };
}

// ---------------------------------------------------------------- interaction
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let sealMode = false, hoverObj = null;
function pick(e) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(interactive, false);
  return hits[0] || null;
}
canvas.addEventListener('pointermove', (e) => {
  if (!ready || rig.dragging) return;
  const h = pick(e);
  const o = h?.object;
  const hint = o?.userData?.hint || (o === tw.sheet.mesh && sealMode ? 'Press the seal here' : null);
  canvas.classList.toggle('hot', !!(o && (o.userData.act || sealMode)));
  const tip = $('#tip');
  if (hint) { tip.textContent = hint; tip.style.left = e.clientX + 14 + 'px'; tip.style.top = e.clientY + 14 + 'px'; tip.classList.remove('hide'); }
  else tip.classList.add('hide');
  hoverObj = o;
});
canvas.addEventListener('pointerup', (e) => {
  if (!ready || rig.moved > 6) return;
  audio.resume();
  const h = pick(e);
  if (!h) return;
  act(h);
});
canvas.addEventListener('dblclick', (e) => {
  if (!ready) return;
  const h = pick(e) || null;
  const p = h ? h.point : null;
  if (p) rig.focus(p, 0.15);
});

function act(h) {
  const o = h.object, d = o.userData || {};
  if (sealMode && o === tw.sheet.mesh && h.uv) { pressSeal(h.uv); return; }
  switch (d.act) {
    case 'key': {
      const rec = d.key;
      if (rec.id === 'shiftL' || rec.id === 'shiftR') { tw.pressKey(rec, { strike: false }); audio.shift(); return; }
      if (rec.id === 'lock') { tw.toggleShiftLock(); audio.shift(); return; }
      if (rec.id === 'back') { tw.backspace(); return; }
      if (rec.id === 'tab') { tw.tab(); return; }
      if (rec.id === 'mar') { tw.pressKey(rec, { strike: false }); audio.back(); return; }
      if (rec.chars) typeChar(tw.shiftLock ? rec.chars[1] : rec.chars[0]);
      return;
    }
    case 'return': carriageReturn(); return;
    case 'knob': tw.feed(d.dir * LINE_PX * 0.5, 0.2); audio.roll(); return;
    case 'ink': setInk(S.ink === 'k' ? 'r' : 'k'); audio.ui('soft'); return;
    case 'lamp': toggleLamp(); return;
    case 'coffee': if (props.sip(camera.position)) audio.ui('sip'); else { audio.ui('clink'); hint('The cup is empty — the moka pot is still warm.'); } return;
    case 'moka': props.refill(); audio.ui('pour'); hint('A fresh espresso.'); return;
    case 'seal': setSealMode(!sealMode); return;
    case 'wax': S.wax = d.wax; saveSettings(); syncChips(); audio.ui('soft'); hint(`${WAX[d.wax].name} wax.`); setSealMode(true); return;
    case 'candle': props.toggleCandle(); audio.ui('soft'); return;
    case 'window': toggleWindow(); return;
    case 'globe': room.globeSpin = 2.5; audio.ui('soft'); return;
    case 'newsheet': newSheet(); return;
    case 'pages': hint(`${doc.pages.length - 1} finished page${doc.pages.length === 2 ? '' : 's'} · Ctrl/⌘ S saves them all as PDF.`); return;
    case 'clock': hint(`${fmtTime(S.hours)} in ${LOCATIONS[S.loc].name}.`); audio.ui('tick'); return;
    default:
      if (o === tw.sheet.mesh) { rig.setView(rig.view === 'read' ? 'type' : 'read'); }
  }
}

// ---------------------------------------------------------------- typing
let lastKeyT = 0;
let saveTO = null;
const saveDoc = () => { clearTimeout(saveTO); saveTO = setTimeout(() => doc.save(), 800); };
function carriagePan() { return clamp(tw.carriageOffset() / 0.15, -1, 1); }
function typeChar(ch) {
  const now = performance.now();
  const gap = now - lastKeyT; lastKeyT = now;
  let p = 0.62 + Math.random() * 0.22 + (gap > 400 ? 0.08 : 0) - (gap < 90 ? 0.08 : 0);
  if (/[A-Z]/.test(ch)) p += 0.08;
  if (/[.,'`]/.test(ch)) p -= 0.15;
  tw.type(ch, clamp(p, 0.3, 1));
  saveDoc();
}
function carriageReturn() { tw.carriageReturn(S.spacing, 10); saveDoc(); }

function setupTypewriterEvents() {
  tw.on('strike', ({ pressure }) => audio.strike(carriagePan(), pressure));
  tw.on('space', () => audio.space(carriagePan()));
  tw.on('bell', () => audio.bell(carriagePan()));
  tw.on('return', ({ dur }) => audio.ret(dur, carriagePan()));
  tw.on('back', () => audio.back());
  tw.on('tab', () => audio.ret(0.2, carriagePan()));
  tw.on('jam', () => { audio.space(1); hint('End of the line — press Enter for a carriage return.'); });
  tw.on('pageEnd', () => hint('The page is nearly full — click the fresh paper, or the + sheet button.'));
}

addEventListener('keydown', (e) => {
  if (!ready || !started) return;
  const tag = document.activeElement?.tagName;
  if ((tag === 'INPUT' && document.activeElement.type === 'text') || (tag === 'TEXTAREA' && document.activeElement.id !== 'mobileKbd')) return;
  audio.resume();
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); savePDF(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey && e.key.length !== 1) return;
  if (e.key === 'Escape') { if (sealMode) setSealMode(false); else toggleDock(); return; }
  if (e.key === 'Enter') { e.preventDefault(); carriageReturn(); return; }
  if (e.key === 'Backspace') { e.preventDefault(); tw.backspace(); return; }
  if (e.key === 'Tab') { e.preventDefault(); tw.tab(); return; }
  if (e.key === 'CapsLock') { if (e.getModifierState('CapsLock') !== tw.shiftLock) { tw.toggleShiftLock(); audio.shift(); } return; }
  if (e.key === 'Shift') { if (!e.repeat) { tw.shiftTarget = 1; tw.keys.get(e.location === 2 ? '#shiftR' : '#shiftL').rec.t = 0; tw.keys.get(e.location === 2 ? '#shiftR' : '#shiftL').rec.depth = 0.005; audio.shift(); } return; }
  if (e.key === 'ArrowUp') { e.preventDefault(); tw.feed(-LINE_PX / 2, 0.15); audio.roll(); return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); tw.feed(LINE_PX / 2, 0.15); audio.feed(); return; }
  if (e.key === 'ArrowLeft') { e.preventDefault(); tw.backspace(); return; }
  if (e.key === 'ArrowRight') { e.preventDefault(); typeChar(' '); return; }
  if (e.key.length === 1) {
    e.preventDefault();
    if (e.repeat && e.key !== ' ' && e.key !== '-' && e.key !== '.' && e.key !== '=') return; // typewriters don't auto-repeat (except the "repeat" keys)
    let ch = e.key;
    if (tw.shiftLock && /[a-z]/.test(ch)) ch = ch.toUpperCase();
    typeChar(ch);
    idleUI();
  }
});
addEventListener('keyup', (e) => { if (e.key === 'Shift' && tw && !tw.shiftLock) tw.shiftTarget = 0; });

// mobile keyboard
const mk = $('#mobileKbd');
mk.addEventListener('input', (e) => {
  if (e.inputType === 'insertLineBreak') carriageReturn();
  else if (e.inputType === 'deleteContentBackward') tw.backspace();
  else if (e.data) for (const ch of e.data) { if (ch === '\n') carriageReturn(); else typeChar(ch); }
  mk.value = '';
});
if (matchMedia('(hover:none)').matches) $('#bKbd').style.display = '';
$('#bKbd').addEventListener('click', () => { mk.focus(); });

// ---------------------------------------------------------------- actions
function setInk(k) { S.ink = k; tw.setInk(k); saveSettings(); $('#inkDot').classList.toggle('r', k === 'r'); syncChips(); }
function toggleLamp() { const on = props.toggleLamp(); S.lamp = on; saveSettings(); audio.ui('lamp'); $('#bLamp').classList.toggle('on', on); }
function toggleWindow(force) {
  const open = force ?? room.windowTarget < 0.5;
  room.windowTarget = open ? 1 : 0; S.window = open; saveSettings();
  audio.ui(open ? 'open' : 'close');
  $('#bWindow').classList.toggle('on', open);
}
function setSealMode(on) {
  sealMode = on;
  canvas.classList.toggle('seal', on);
  $('#bSeal').classList.toggle('on', on);
  if (on) { hint('Click the paper to press the seal.'); if (rig.view === 'type') rig.setView('read'); }
}
function pressSeal(uv) {
  const page = doc.page;
  const s = { x: uv.x * PW, y: uv.y * PH, r: 58, wax: S.wax, emblem: S.emblem, letter: S.letter || 'H', rot: (Math.random() - 0.5) * 0.6, seed: (Math.random() * 1e9) | 0 };
  page.s.push(s); tw.sheet.seal(s); saveDoc();
  audio.ui('seal');
  setSealMode(false);
  hint('Sealed.');
}
let sheetBusy = false;
async function newSheet() {
  if (sheetBusy) return; sheetBusy = true;
  audio.paper(false);
  const finishedCanvas = document.createElement('canvas'); finishedCanvas.width = PW; finishedCanvas.height = PH;
  const hadContent = doc.page.g.length || doc.page.s.length;
  await tw.newSheet(() => {
    if (hadContent) {
      finishedCanvas.getContext('2d').drawImage(tw.sheet.canvas, 0, 0);
      doc.pages.push({ g: [], s: [], col: 10, line: 160 + LINE_PX });
      doc.cur = doc.pages.length - 1;
      props.setFinished(finishedCanvas, doc.pages.length - 1);
    } else {
      doc.page.g = []; doc.page.s = []; doc.page.col = 10; doc.page.line = 160 + LINE_PX;
    }
    tw.page.col = 10;
    audio.paper(true);
  });
  doc.save();
  sheetBusy = false;
}
function updateFinishedPile() {
  if (doc.pages.length > 1) {
    const c = document.createElement('canvas'); c.width = PW; c.height = PH;
    renderPage(c.getContext('2d'), doc.pages[doc.pages.length - 2], 1); props.setFinished(c, doc.pages.length - 1);
  }
}
async function savePDF() {
  hint('Binding your pages…');
  await new Promise((r) => setTimeout(r, 30));
  const blob = await exportPDF(doc);
  const d = new Date();
  download(blob, `halcyon-${LOCATIONS[S.loc].name.toLowerCase().replace(/\s+/g, '-')}-${d.toISOString().slice(0, 10)}.pdf`);
  hint(`Saved ${doc.pages.filter((p, i) => p.g.length || p.s.length || i === doc.cur).length} page(s) as PDF.`);
}

// ---------------------------------------------------------------- UI
let hintTO = null;
function hint(t, ms = 3800) { const h = $('#hint'); h.textContent = t; h.classList.remove('hide'); clearTimeout(hintTO); hintTO = setTimeout(() => h.classList.add('hide'), ms); }
const fmtTime = (h) => { const hh = Math.floor(h) % 24, mm = Math.floor((h % 1) * 60); return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; };
let captionTO = null;
function updateCaption(show) {
  const loc = LOCATIONS[S.loc];
  $('#caption .t').textContent = loc.name;
  $('#caption .s').textContent = `${loc.sub} · ${fmtTime(S.hours)}`;
  if (show) { $('#caption').classList.remove('hide'); clearTimeout(captionTO); captionTO = setTimeout(() => $('#caption').classList.add('hide'), 7000); }
}
let dockHidden = false, idleTO = null;
function toggleDock() { dockHidden = !dockHidden; $('#dock').classList.toggle('hide', dockHidden); closePops(); }
function idleUI() { $('#dock').classList.add('idle'); closePops(); }
addEventListener('pointermove', (e) => { if (e.clientY > innerHeight - 140 || e.target.closest?.('#dock,.pop')) $('#dock').classList.remove('idle'); });
function closePops() { document.querySelectorAll('.pop.show').forEach((p) => p.classList.remove('show')); document.querySelectorAll('.ib.open').forEach((b) => b.classList.remove('open')); }
document.querySelectorAll('[data-pop]').forEach((b) => b.addEventListener('click', (e) => {
  e.stopPropagation();
  const p = $('#' + b.dataset.pop); const was = p.classList.contains('show');
  closePops();
  if (!was) {
    p.classList.add('show'); b.classList.add('open');
    const br = b.getBoundingClientRect();
    const half = p.offsetWidth / 2;
    p.style.left = clamp(br.left + br.width / 2, half + 8, innerWidth - half - 8) + 'px';
    if (b.dataset.pop === 'pTime') { $('#timeR').value = S.hours; $('#timeBig').textContent = fmtTime(S.hours); }
  }
}));
canvas.addEventListener('pointerdown', closePops);

function chips(container, items, get, set) {
  const el = $(container); el.innerHTML = '';
  for (const [v, label] of items) {
    const c = document.createElement('button'); c.className = 'chip'; c.dataset.v = v; c.textContent = label;
    c.addEventListener('click', () => { set(v); syncChips(); });
    el.appendChild(c);
  }
  el._get = get;
}
function syncChips() { document.querySelectorAll('.pop .row').forEach((r) => { if (r._get) r.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', String(r._get()) === c.dataset.v)); }); }

chips('#placeChips', Object.entries(LOCATIONS).map(([k, l]) => [k, l.name]), () => S.loc, (v) => changeLocation(v));
chips('#speedChips', Object.entries(SPEED_NAMES), () => S.speed, (v) => { S.speed = v; saveSettings(); });
chips('#wxChips', Object.entries(WEATHER).map(([k, w]) => [k, w.name]), () => weatherId, (v) => { setWeather(v); audio.ui('soft'); });
chips('#fontChips', FONTS.map((f, i) => [i, f.name]), () => S.font, (v) => { S.font = +v; tw.font = +v; saveSettings(); hint(`${FONTS[v].name} typeface.`); });
chips('#spaceChips', [['1', 'Single'], ['1.5', '1½'], ['2', 'Double']], () => S.spacing, (v) => { S.spacing = +v; saveSettings(); });
chips('#inkChips', Object.entries(INKS).map(([k, v]) => [k, v.name]), () => S.ink, (v) => setInk(v));
chips('#waxChips', Object.entries(WAX).map(([k, v]) => [k, v.name]), () => S.wax, (v) => { S.wax = v; saveSettings(); setSealMode(true); });
chips('#embChips', [['halcyon', 'Halcyon'], ['monogram', 'Monogram'], ['rose', 'Compass']], () => S.emblem, (v) => { S.emblem = v; saveSettings(); setSealMode(true); });
chips('#viewChips', [['type', 'Typing'], ['read', 'Reading'], ['desk', 'Desk'], ['window', 'Window']], () => rig.view, (v) => rig.setView(v));
$('#sealLetter').value = S.letter;
$('#sealLetter').addEventListener('input', (e) => { S.letter = e.target.value.slice(0, 1) || 'H'; saveSettings(); });
$('#timeR').addEventListener('input', (e) => { S.hours = parseFloat(e.target.value); $('#timeBig').textContent = fmtTime(S.hours); envDirty = true; updateCaption(false); });
$('#timeR').addEventListener('change', saveSettings);
$('#auroraT').checked = S.aurora;
$('#auroraT').addEventListener('change', (e) => { S.aurora = e.target.checked; saveSettings(); envDirty = true; });
$('#volR').value = S.vol;
$('#volR').addEventListener('input', (e) => { S.vol = parseFloat(e.target.value); audio.setVolume(S.vol); saveSettings(); });
$('#bInk').addEventListener('click', () => { setInk(S.ink === 'k' ? 'r' : 'k'); audio.ui('soft'); });
$('#bSheet').addEventListener('click', () => newSheet());
$('#bPdf').addEventListener('click', () => savePDF());
$('#bLamp').addEventListener('click', () => toggleLamp());
$('#bWindow').addEventListener('click', () => toggleWindow());
$('#bSeal').addEventListener('click', () => { if (sealMode) setSealMode(false); });

async function changeLocation(id) {
  if (id === S.loc) return;
  S.loc = id; S.weather = null; saveSettings();
  $('#fade').classList.add('on');
  await new Promise((r) => setTimeout(r, 1000));
  buildLocation(id);
  await new Promise((r) => requestAnimationFrame(r));
  $('#fade').classList.remove('on');
}

// intro
const placesEl = $('#places');
for (const [k, l] of Object.entries(LOCATIONS)) {
  const b = document.createElement('button'); b.textContent = l.name; b.dataset.v = k;
  b.addEventListener('click', async () => {
    if (!ready || k === S.loc) return;
    placesEl.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    $('#sit').disabled = true; $('#sit').textContent = 'Travelling…';
    S.loc = k; S.weather = null; saveSettings();
    await tick(`Sailing to ${l.name}…`);
    buildLocation(k);
    $('#sit').disabled = false; $('#sit').textContent = 'Sit down'; progress('');
  });
  placesEl.appendChild(b);
}
const markPlace = () => placesEl.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.v === S.loc));
markPlace();
let started = false;
$('#sit').addEventListener('click', start);
function start() {
  if (!ready || started) return;
  started = true;
  audio.init(); audio.setLocation(S.loc); audio.resume();
  $('#intro').classList.add('hide');
  setTimeout(() => $('#intro').remove(), 1800);
  $('#dock').classList.remove('hide');
  canvas.focus();
  updateCaption(true);
  setTimeout(() => hint(doc.isEmpty() ? 'Start typing. Enter returns the carriage.' : 'Your page is where you left it.'), 1500);
  setTimeout(() => $('#dock').classList.add('idle'), 9000);
  if (S.window) setTimeout(() => toggleWindow(true), 2600);
}

// ---------------------------------------------------------------- loop
const clock = new THREE.Clock();
let fpsAcc = 0, fpsN = 0, lowered = false;
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (ready) {
    simTime += dt;
    S.hours = (S.hours + dt * SPEEDS[S.speed] + 24) % 24;
    const env = updateEnvironment(dt);
    rig.update(dt);
    room.update(dt, simTime, env.wx.wind);
    props.update(dt, simTime, S.hours, camera.position);
    tw.update(dt);
    land.update(dt, simTime, smooth(0.25, 0.75, env.night));
    birds.update(dt, simTime, land.elev, (1 - env.night) * (1 - env.wx.rain * 0.8));
    props.steamU.uLight.value.setRGB(0.9, 0.88, 0.85).multiplyScalar(0.4 + env.day * 0.6 + props.state.lampLevel * 0.4);
    if (started) audio.update(dt, { open: room.windowOpen, rain: env.wx.rain, wind: env.wx.wind, day: env.day, night: env.night, swell: LOCATIONS[S.loc].swell * env.wx.swell, fog: Math.max(env.wx.bank, S.loc === 'bigsur' ? 0.6 : 0), hours: S.hours });
    grade.uniforms.uTime.value = simTime;
    if (Math.floor(simTime) !== Math.floor(simTime - dt)) { updateCaption(false); const tb = $('#timeBig'); if (tb && $('#pTime').classList.contains('show') && S.speed !== 'still') { tb.textContent = fmtTime(S.hours); $('#timeR').value = S.hours; } }
    composer.render();
    // adaptive quality: drop pixel ratio if we are struggling
    fpsAcc += dt; fpsN++;
    if (fpsAcc > 4) { const fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; if (fps < 28 && !lowered && renderer.getPixelRatio() > 1) { lowered = true; renderer.setPixelRatio(1); resize(); } }
    if (Math.floor(simTime / 30) !== Math.floor((simTime - dt) / 30)) saveSettings();
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- boot
(async () => {
  try {
    await build();
    setupTypewriterEvents();
    props.state.lampOn = S.lamp; $('#bLamp').classList.toggle('on', S.lamp);
    $('#inkDot').classList.toggle('r', S.ink === 'r');
    syncChips();
    rig.update(0.016);
    $('#sit').disabled = false; $('#sit').textContent = 'Sit down'; progress('');
    requestAnimationFrame(frame);
    if (params.has('autostart')) start();
    if (params.has('type')) { setTimeout(() => { const s = params.get('type') || 'Dear friend,'; [...s].forEach((c, i) => setTimeout(() => (c === '|' ? carriageReturn() : typeChar(c)), i * 90)); }, 400); }
    if (params.get('view')) rig.setView(params.get('view'));
    window.__halcyon = { scene, camera, renderer, rig, tw, doc, S, setWeather, changeLocation, props, room, land, savePDF, exportPDF, sky, ocean };
  } catch (err) {
    console.error(err);
    progress('Something went wrong: ' + err.message);
  }
})();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
