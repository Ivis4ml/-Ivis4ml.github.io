// Sky dome: single-scattering atmosphere (Rayleigh + Mie, ray-marched), fbm cloud deck lit by the sun,
// stars with a faint Milky Way, a phased moon and curtain aurora. The same shader is rendered into a
// cube map (no sun disc) for ocean reflections and the outdoor IBL.
import * as THREE from 'three';
import { GLSL_NOISE, clamp, lerp, DEG } from './util.js';

const vert = /* glsl */`
varying vec3 vDir;
void main(){
  vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w * 0.99999;
}`;

const frag = /* glsl */`
uniform vec3 uSun; uniform vec3 uMoon; uniform float uTime;
uniform float uCloud; uniform float uCloudDark; uniform float uHaze; uniform float uAurora; uniform float uStars;
uniform float uSunDisc; uniform float uExposure; uniform vec3 uGround;
uniform float uMoonPhase; uniform vec2 uWind; uniform vec3 uCloudSun; uniform vec3 uHorizon; uniform float uHorizonMix;
varying vec3 vDir;
#define PI 3.141592653589793
${GLSL_NOISE}

const float RE = 6371e3, RA = 6471e3;
const vec3 BR = vec3(5.5e-6, 13.0e-6, 22.4e-6);
const float BM = 21e-6, HR = 8e3, HM = 1.2e3, G = 0.76;

vec2 rsi(vec3 r0, vec3 rd, float sr){
  float a = dot(rd, rd), b = 2.0 * dot(rd, r0), c = dot(r0, r0) - sr * sr;
  float d = b * b - 4.0 * a * c;
  if (d < 0.0) return vec2(1e5, -1e5);
  return vec2((-b - sqrt(d)) / (2.0 * a), (-b + sqrt(d)) / (2.0 * a));
}

vec3 atmosphere(vec3 r, vec3 sun, float I, float mieK){
  vec3 r0 = vec3(0.0, RE + 50.0, 0.0);
  vec2 p = rsi(r0, r, RA);
  p.y = min(p.y, rsi(r0, r, RE).x > 0.0 ? rsi(r0, r, RE).x : p.y);
  float ds = (p.y) / 12.0;
  float tp = 0.0;
  vec3 tR = vec3(0.0), tM = vec3(0.0);
  float odR = 0.0, odM = 0.0;
  float mu = dot(r, sun), mumu = mu * mu, gg = G * G;
  float pR = 3.0 / (16.0 * PI) * (1.0 + mumu);
  float pM = 3.0 / (8.0 * PI) * ((1.0 - gg) * (mumu + 1.0)) / (pow(1.0 + gg - 2.0 * mu * G, 1.5) * (2.0 + gg));
  for (int i = 0; i < 12; i++){
    vec3 ip = r0 + r * (tp + ds * 0.5);
    float h = length(ip) - RE;
    float dR = exp(-h / HR) * ds, dM = exp(-h / HM) * ds * mieK;
    odR += dR; odM += dM;
    float dsl = rsi(ip, sun, RA).y / 4.0;
    float tl = 0.0, odlR = 0.0, odlM = 0.0;
    for (int j = 0; j < 4; j++){
      vec3 lp = ip + sun * (tl + dsl * 0.5);
      float hl = length(lp) - RE;
      odlR += exp(-hl / HR) * dsl; odlM += exp(-hl / HM) * dsl * mieK;
      tl += dsl;
    }
    vec3 att = exp(-(BM * (odM + odlM) + BR * (odR + odlR)));
    tR += dR * att; tM += dM * att;
    tp += ds;
  }
  return I * (pR * BR * tR + pM * BM * tM);
}

float cloudDensity(vec2 p, float cov){
  float n = fbm2(p * 0.9 + uWind * uTime * 0.004);
  n += 0.5 * fbm2(p * 2.6 - uWind * uTime * 0.007) - 0.25;
  return smoothstep(1.0 - cov, 1.0 - cov + 0.38, n);
}

vec3 aurora(vec3 d, float t){
  if (d.y < 0.0) return vec3(0.0);
  vec3 col = vec3(0.0);
  for (int i = 0; i < 18; i++){
    float fi = float(i);
    float h = 0.8 + fi * 0.045;
    vec2 p = d.xz / (d.y * 1.8 + 0.12) * h;
    float band = sin(p.x * 0.55 + sin(p.y * 0.4 + t * 0.05) * 2.2 + t * 0.03 + fbm2(p * 0.25 + t * 0.02) * 3.0);
    float curtain = smoothstep(0.92, 1.0, 1.0 - abs(band - 0.2) * 0.9 + (p.y + 2.0) * 0.02);
    float rays = 0.6 + 0.4 * vnoise(vec2(p.x * 9.0 + t * 0.3, fi));
    vec3 c = mix(vec3(0.15, 1.0, 0.45), vec3(0.55, 0.2, 0.9), smoothstep(6.0, 17.0, fi));
    col += c * curtain * rays * (1.0 - fi / 18.0) * 0.09;
  }
  return col * smoothstep(0.0, 0.25, d.y) * (0.6 + 0.4 * sin(t * 0.07));
}

void main(){
  vec3 d = normalize(vDir);
  vec3 dir = d; dir.y = max(dir.y, 0.0) * 0.98 + 0.02 * max(d.y, -1.0);
  dir = normalize(vec3(d.x, max(d.y, 0.003), d.z));
  float sunUp = smoothstep(-0.12, 0.04, uSun.y);
  float mieK = 1.0 + uHaze;
  vec3 col = atmosphere(dir, normalize(uSun + vec3(0.0, 0.002, 0.0)), 22.0, mieK);
  // night sky: moonlit scattering + base airglow
  float moonUp = smoothstep(-0.05, 0.1, uMoon.y);
  if (moonUp > 0.001 && sunUp < 0.999) col += atmosphere(dir, normalize(uMoon), 22.0, mieK) * 0.0045 * moonUp * (1.0 - sunUp);
  col += vec3(0.0018, 0.0026, 0.0055) * (1.0 - sunUp);
  // overcast desaturation / darkening
  float overcast = clamp(uCloud * 1.3 - 0.35, 0.0, 1.0) * uCloudDark;
  float lum = dot(col, vec3(0.3, 0.55, 0.15));
  col = mix(col, vec3(lum) * vec3(0.92, 0.95, 1.0) * 0.8, overcast * 0.85);
  // stars + milky way
  float night = (1.0 - smoothstep(-0.2, -0.03, uSun.y)) * uStars * (1.0 - overcast);
  if (night > 0.001 && d.y > 0.0){
    vec3 sd = d * 300.0;
    vec3 cell = floor(sd); vec3 f = fract(sd) - 0.5;
    float h = hash13(cell);
    float star = step(0.9965, h) * smoothstep(0.35, 0.0, length(f)) * (0.5 + 0.5 * sin(uTime * (2.0 + h * 5.0) + h * 40.0));
    vec3 sc = mix(vec3(1.0, 0.85, 0.7), vec3(0.75, 0.85, 1.0), hash13(cell + 7.0));
    float mw = pow(max(0.0, 1.0 - abs(dot(d, normalize(vec3(0.3, 0.5, 0.8))))), 6.0) * fbm3(d * 6.0);
    col += (sc * star * 2.5 + vec3(0.55, 0.6, 0.8) * mw * 0.06) * night * smoothstep(0.0, 0.2, d.y);
  }
  // moon disc with phase
  float md = dot(d, normalize(uMoon));
  if (md > 0.9993 && uMoon.y > -0.02){
    vec3 mz = normalize(uMoon); vec3 mx = normalize(cross(mz, vec3(0.0, 1.0, 0.0))); vec3 my = cross(mx, mz);
    vec2 q = vec2(dot(d, mx), dot(d, my)) / 0.0375;
    float rr = length(q);
    if (rr < 1.0){
      vec3 n = vec3(q, sqrt(1.0 - rr * rr));
      vec3 L = normalize(vec3(cos(uMoonPhase), 0.0, sin(uMoonPhase)));
      float lit = smoothstep(-0.05, 0.1, dot(n, L));
      float maria = 0.75 + 0.25 * fbm2(q * 3.0 + 4.0);
      col += vec3(1.0, 0.97, 0.9) * (0.04 + lit * 1.6 * maria) * (1.0 - overcast * 0.9);
    }
  }
  col += vec3(0.8, 0.85, 1.0) * pow(max(md, 0.0), 900.0) * 0.08 * moonUp * (1.0 - overcast);
  // aurora
  col += aurora(d, uTime) * uAurora * 2.2 * (1.0 - sunUp) * (1.0 - overcast * 0.7);
  // sun disc
  float sd2 = dot(d, normalize(uSun));
  float disc = smoothstep(0.99996, 0.99999, sd2);
  vec3 sunTint = exp(-BR * 2.5e5 / max(0.05, uSun.y + 0.08)) ;
  col += disc * uSunDisc * vec3(1.0, 0.9, 0.75) * sunTint * 60.0 * (1.0 - overcast);
  // clouds on a curved deck
  if (uCloud > 0.01 && d.y > 0.0){
    float t = 1.0 / (d.y + 0.08);
    vec2 cp = d.xz * t * 1.4;
    float den = cloudDensity(cp, uCloud);
    float den2 = cloudDensity(cp + normalize(uSun.xz + 1e-4) * 0.08, uCloud);
    float shade = clamp(1.0 - (den2 - den) * 1.6, 0.25, 1.25);
    float sunH = clamp(uSun.y * 4.0 + 0.3, 0.0, 1.0);
    vec3 lit = mix(vec3(0.95, 0.55, 0.38) * 0.9, vec3(1.0), sunH) * (0.015 + 1.0 * sunUp) * shade;
    lit = mix(lit, vec3(lum) * 0.7 + 0.02, uCloudDark * 0.6);
    float silver = pow(max(sd2, 0.0), 12.0) * (1.0 - den) * 2.0 * sunUp;
    vec3 cc = lit * (0.6 + 0.6 * sunUp) + silver * vec3(1.0, 0.85, 0.6);
    cc *= uCloudSun;
    cc += vec3(0.004, 0.005, 0.008) * (1.0 - sunUp) + vec3(0.012, 0.014, 0.02) * moonUp * (1.0 - sunUp);
    float fade = smoothstep(0.0, 0.12, d.y);
    col = mix(col, cc * mix(0.7, 1.0, 1.0 - uCloudDark), den * fade * 0.96);
  }
  // below horizon: blend to sea-ish ground colour so cube maps have a sensible lower hemisphere
  // horizon haze ties the sky to the fogged sea and land
  col = mix(col, uHorizon, exp(-max(d.y, 0.0) * 28.0) * uHorizonMix);
  float below = smoothstep(-0.03, -0.12, d.y);
  col = mix(col, uGround * (0.05 + 0.95 * sunUp) + col * 0.15, below);
  col *= uExposure;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Sky {
  constructor() {
    this.uniforms = {
      uSun: { value: new THREE.Vector3(0, 0.3, -1).normalize() },
      uMoon: { value: new THREE.Vector3(0.3, -0.3, -1).normalize() },
      uTime: { value: 0 },
      uCloud: { value: 0.3 },
      uCloudDark: { value: 0 },
      uHaze: { value: 0.2 },
      uAurora: { value: 0 },
      uStars: { value: 1 },
      uSunDisc: { value: 1 },
      uExposure: { value: 1 },
      uGround: { value: new THREE.Color(0.02, 0.05, 0.08) },
      uMoonPhase: { value: 2.2 },
      uWind: { value: new THREE.Vector2(1, 0.3) },
      uCloudSun: { value: new THREE.Color(1, 1, 1) },
      uHorizon: { value: new THREE.Color(0.7, 0.75, 0.8) }, uHorizonMix: { value: 0.5 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: vert, fragmentShader: frag,
      side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(30000, 48, 24), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 50; // after opaque geometry so early-z rejects hidden sky pixels
    // cube-capture scene
    this.capScene = new THREE.Scene();
    this.capMat = this.material.clone();
    this.capMat.uniforms = this.uniforms; // share
    this.capMesh = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), this.capMat);
    this.capScene.add(this.capMesh);
    this.cubeRT = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.cubeCam = new THREE.CubeCamera(0.5, 1000, this.cubeRT);
    this.capScene.add(this.cubeCam);
    this.envRT = null;
  }

  // sun position from latitude, day-of-year and local solar time; azimuth rotated so that the
  // seaward view (-z) faces `facing` degrees (180 = south).
  static sunDir(hours, lat, facing, doy = 200, out = new THREE.Vector3()) {
    const decl = 23.44 * DEG * Math.sin(2 * Math.PI * (284 + doy) / 365);
    const H = (hours - 12) * 15 * DEG;
    const phi = lat * DEG;
    const sinAlt = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(H);
    const alt = Math.asin(sinAlt);
    let az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)); // from south, +west
    az = az + Math.PI; // from north, clockwise
    const rel = az - facing * DEG;
    out.set(Math.sin(rel) * Math.cos(alt), Math.sin(alt), -Math.cos(rel) * Math.cos(alt));
    return out.normalize();
  }

  capture(renderer, pmrem) {
    const prev = this.uniforms.uSunDisc.value;
    this.uniforms.uSunDisc.value = 0;
    this.cubeCam.update(renderer, this.capScene);
    this.uniforms.uSunDisc.value = prev;
    const old = this.envRT;
    this.envRT = pmrem.fromCubemap(this.cubeRT.texture);
    if (old) old.dispose();
    return this.envRT.texture;
  }
}

// Approximate colours for lights/fog from the sun elevation (CPU side, cheap).
export function skyLighting(sunY, cloud, haze) {
  const day = clamp((sunY + 0.05) / 0.35, 0, 1);
  const golden = clamp(1 - Math.abs(sunY - 0.06) / 0.16, 0, 1);
  const sunCol = new THREE.Color().setRGB(1, lerp(0.42, 0.93, day), lerp(0.18, 0.82, day));
  sunCol.lerp(new THREE.Color(1, 0.62, 0.36), golden * 0.5);
  const sunI = clamp((sunY + 0.02) / 0.12, 0, 1) * (1 - cloud * 0.75);
  const skyCol = new THREE.Color().setRGB(lerp(0.05, 0.55, day), lerp(0.07, 0.7, day), lerp(0.14, 0.95, day));
  skyCol.lerp(new THREE.Color(0.95, 0.6, 0.45), golden * 0.35);
  const grey = new THREE.Color(0.55, 0.58, 0.62).multiplyScalar(lerp(0.04, 1, day));
  skyCol.lerp(grey, cloud * 0.7);
  const horizon = new THREE.Color().setRGB(lerp(0.03, 0.72, day), lerp(0.04, 0.78, day), lerp(0.08, 0.86, day));
  horizon.lerp(new THREE.Color(1.0, 0.6, 0.38), golden * 0.55);
  horizon.lerp(grey.clone().multiplyScalar(0.9), cloud * 0.6 + haze * 0.2);
  return { day, golden, sunCol, sunI, skyCol, horizon };
}
