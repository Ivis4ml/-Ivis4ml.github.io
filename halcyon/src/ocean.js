// Ocean: radial LOD grid with Gerstner swell in the vertex shader, analytic + noise micro-normals,
// Fresnel sky reflection from the captured sky cube, sun/moon glitter, subsurface scatter in crests,
// depth-aware shallows (terrain height texture), shoreline foam, whitecaps, rain rings, aerial fog
// and earth curvature at the horizon.
import * as THREE from 'three';
import { GLSL_NOISE } from './util.js';

const WAVES = 8;

const common = /* glsl */`
uniform float uTime; uniform vec4 uWaves[${WAVES}]; uniform vec2 uWaveDir[${WAVES}];
uniform float uSwell;
vec3 gerstner(vec2 p, float fade, float spacing, out vec3 n){
  vec3 d = vec3(0.0); vec3 nn = vec3(0.0, 1.0, 0.0);
  float bx = 0.0, bz = 0.0;
  for (int i = 0; i < ${WAVES}; i++){
    vec4 w = uWaves[i]; // amplitude, wavelength, steepness, speed mult
    vec2 dir = uWaveDir[i];
    float k = 6.2831853 / w.y;
    float om = sqrt(9.81 * k) * w.w;
    float A = w.x * uSwell * fade * smoothstep(2.0, 6.0, w.y / spacing);
    float f = k * dot(dir, p) - om * uTime;
    float Q = w.z / (k * max(A, 1e-4) * float(${WAVES}));
    Q = min(Q, 1.0);
    d.x += Q * A * dir.x * cos(f);
    d.z += Q * A * dir.y * cos(f);
    d.y += A * sin(f);
    float WA = k * A;
    bx += dir.x * WA * cos(f);
    bz += dir.y * WA * cos(f);
  }
  n = normalize(vec3(-bx, 1.0, -bz));
  return d;
}
`;

const vert = /* glsl */`
${common}
uniform vec3 uCamPos;
varying vec3 vWorld; varying float vHeight; varying float vDist;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float dist = length(wp.xz - uCamPos.xz);
  float fade = 1.0 - smoothstep(400.0, 4000.0, dist);
  vec3 n;
  vec3 disp = gerstner(wp.xz, fade, max(0.4, dist * 0.045), n);
  wp.xyz += disp;
  vHeight = disp.y;
  // earth curvature
  wp.y -= dist * dist / (2.0 * 6371000.0);
  vWorld = wp.xyz; vDist = dist;
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}`;

const frag = /* glsl */`
${common}
uniform samplerCube uSky;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uSunI;
uniform vec3 uMoonDir; uniform float uMoonI;
uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uScatter;
uniform float uClarity; uniform float uFoam; uniform float uRain; uniform float uChop;
uniform vec3 uFogColor; uniform float uFogDensity; uniform float uSeaLevel;
uniform sampler2D uHeight; uniform vec4 uHeightRect; // minX, minZ, sizeX, sizeZ (in ocean-local)
uniform vec3 uAmbient; uniform vec3 uCamPos; uniform float uExposure;
uniform mat4 uLocalFromWorld;
varying vec3 vWorld; varying float vHeight; varying float vDist;
#include <common>
#include <logdepthbuf_pars_fragment>
${GLSL_NOISE}

// band-limited micro waves: every octave fades out once it is smaller than ~3 pixels
vec2 microSlope(vec2 p, float t, float fp){
  vec2 s = vec2(0.0);
  float amp = 0.06, freq = 0.9;
  vec2 dir = vec2(0.8, 0.6);
  for (int i = 0; i < 9; i++){
    float aa = 1.0 - smoothstep(0.25, 0.9, freq * fp);
    float f = dot(dir, p) * freq + t * sqrt(9.81 * freq) * 0.9 + float(i) * 1.7;
    s += dir * cos(f) * amp * freq * aa;
    dir = mat2(0.737, -0.676, 0.676, 0.737) * dir;
    freq *= 1.55; amp *= 0.72;
  }
  vec2 q = p * 0.35 + vec2(t * 0.05, t * 0.03);
  s += (vec2(vnoise(q * 4.0), vnoise(q * 4.0 + 17.0)) - 0.5) * 0.14 * (1.0 - smoothstep(0.3, 1.0, 1.4 * fp));
  return s * uChop;
}

vec2 rainRings(vec2 p, float t){
  vec2 s = vec2(0.0);
  for (int k = 0; k < 2; k++){
    vec2 cp = p * (1.2 + float(k) * 0.7);
    vec2 id = floor(cp); vec2 f = fract(cp) - 0.5;
    vec2 o = hash22(id + float(k) * 13.0) - 0.5;
    float ph = fract(t * 1.3 + hash12(id + 3.1 * float(k)));
    float r = length(f - o * 0.6);
    float ring = sin((r - ph * 0.6) * 60.0) * smoothstep(0.0, 0.05, ph * 0.6 - r + 0.05) * (1.0 - ph) * smoothstep(0.6, 0.0, r);
    s += normalize(f - o * 0.6 + 1e-4) * ring * 0.6;
  }
  return s;
}

void main(){
  vec3 V = normalize(uCamPos - vWorld);
  float dist = vDist;
  float fade = 1.0 - smoothstep(60.0, 2600.0, dist);
  float fp = max(length(dFdx(vWorld.xz)), length(dFdy(vWorld.xz)));
  vec3 nG; gerstner(vWorld.xz, 1.0 - smoothstep(3000.0, 9000.0, dist), fp * 1.5, nG);
  vec2 ms = microSlope(vWorld.xz, uTime, fp);
  if (uRain > 0.01) ms += rainRings(vWorld.xz * 0.7, uTime) * uRain * (1.0 - smoothstep(20.0, 300.0, dist));
  vec3 N = normalize(nG + vec3(-ms.x, 0.0, -ms.y));
  // far away the surface tends to the mean normal (prevents sparkly aliasing)
  N = normalize(mix(N, vec3(0.0, 1.0, 0.0), smoothstep(1500.0, 12000.0, dist) * 0.85));

  // depth from terrain height texture
  vec3 lp = (uLocalFromWorld * vec4(vWorld, 1.0)).xyz;
  vec2 huv = (lp.xz - uHeightRect.xy) / uHeightRect.zw;
  float ground = -200.0;
  if (all(greaterThan(huv, vec2(0.0))) && all(lessThan(huv, vec2(1.0)))) ground = texture2D(uHeight, huv).r;
  float depth = max(0.0, vHeight * 0.4 - ground); // heights are relative to sea level

  float NdV = max(dot(N, V), 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
  vec3 R = reflect(-V, N); R.y = abs(R.y);
  vec3 sky = textureCube(uSky, R).rgb * uExposure;
  // water body
  float sunUp = clamp(uSunI, 0.0, 1.0);
  vec3 light = uAmbient + uSunCol * uSunI * max(uSunDir.y, 0.0) * 0.6;
  vec3 deep = uDeep * light;
  vec3 shallow = uShallow * light * (0.75 + 0.25 * max(uSunDir.y, 0.0));
  float sh = exp(-depth / uClarity);
  vec3 body = mix(deep, shallow, sh);
  // subsurface scattering through backlit crests
  float sss = pow(max(dot(V, -uSunDir), 0.0), 3.0) * clamp(vHeight * 0.6 + 0.3, 0.0, 1.0) * (1.0 - fres);
  body += uScatter * sss * uSunI * 0.9 * uSunCol;
  vec3 col = mix(body, sky, fres);
  // sun glitter
  vec3 H = normalize(uSunDir + V);
  float NdH = max(dot(N, H), 0.0);
  float spec = pow(NdH, 2200.0) * 22.0 * (1.0 - smoothstep(0.5, 4.0, fp)) + pow(NdH, 240.0) * 0.5;
  col += uSunCol * spec * uSunI * smoothstep(-0.02, 0.05, uSunDir.y);
  vec3 Hm = normalize(uMoonDir + V);
  col += vec3(0.75, 0.82, 1.0) * (pow(max(dot(N, Hm), 0.0), 900.0) * 18.0 + pow(max(dot(N, Hm), 0.0), 90.0) * 0.12) * uMoonI;
  // foam: shoreline bands + whitecaps
  float n1 = fbm2(vWorld.xz * 0.12 + uTime * 0.05);
  float shore = smoothstep(0.7, 0.0, depth + n1 * 0.35);
  float bands = smoothstep(0.6, 1.0, sin(depth * 5.0 - uTime * 1.1 + n1 * 5.0) * 0.5 + 0.5) * smoothstep(1.6, 0.2, depth);
  float caps = smoothstep(0.35, 0.9, vHeight / max(0.2, uSwell) + (n1 - 0.5) * 0.8) * uFoam * fade;
  float foam = clamp(shore * 0.85 + bands * 0.6 + caps, 0.0, 1.0) * smoothstep(0.25, 0.7, fbm2(vWorld.xz * 0.6 - uTime * 0.2) + shore * 0.5);
  vec3 foamCol = (uAmbient * 1.2 + uSunCol * uSunI * max(uSunDir.y, 0.1)) * 0.95;
  col = mix(col, foamCol, foam * 0.9);
  // aerial perspective (matches scene FogExp2)
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <logdepthbuf_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function makeOcean() {
  // radial grid: dense rings near the house, exponential out to the horizon
  const rings = 240, seg = 320, r0 = 4, r1 = 70000;
  const pos = [], idx = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const r = i === 0 ? 0 : r0 * Math.pow(r1 / r0, t);
    for (let j = 0; j < seg; j++) {
      const a = j / seg * Math.PI * 2;
      pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    }
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
    const a = i * seg + j, b = i * seg + (j + 1) % seg, c = (i + 1) * seg + j, d = (i + 1) * seg + (j + 1) % seg;
    idx.push(a, b, c, b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), r1);

  const waves = [], dirs = [];
  const base = [[0.5, 61, 0.5, 1], [0.36, 37, 0.55, 1], [0.27, 23.5, 0.5, 1.03], [0.18, 15.2, 0.45, 0.98], [0.12, 9.7, 0.4, 1.05], [0.08, 6.3, 0.35, 1], [0.05, 4.1, 0.3, 1.02], [0.03, 2.7, 0.25, 1]];
  const ang = [-0.32, 0.05, -0.75, 0.42, -1.1, -0.1, 0.8, -0.5];
  for (let i = 0; i < WAVES; i++) { waves.push(new THREE.Vector4(...base[i])); dirs.push(new THREE.Vector2(Math.sin(ang[i]), Math.cos(ang[i]))); }
  const uniforms = {
    uTime: { value: 0 }, uWaves: { value: waves }, uWaveDir: { value: dirs }, uSwell: { value: 1 },
    uSky: { value: null }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uSunI: { value: 1 },
    uMoonDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonI: { value: 0 },
    uDeep: { value: new THREE.Color(0.01, 0.05, 0.1) }, uShallow: { value: new THREE.Color(0.1, 0.5, 0.5) }, uScatter: { value: new THREE.Color(0.05, 0.3, 0.28) },
    uClarity: { value: 4 }, uFoam: { value: 0.3 }, uRain: { value: 0 }, uChop: { value: 1 },
    uFogColor: { value: new THREE.Color() }, uFogDensity: { value: 0.00002 }, uSeaLevel: { value: 0 },
    uHeight: { value: null }, uHeightRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    uAmbient: { value: new THREE.Color(0.2, 0.25, 0.3) }, uCamPos: { value: new THREE.Vector3() }, uExposure: { value: 1 },
    uLocalFromWorld: { value: new THREE.Matrix4() },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag, fog: false });
  mat.extensions = { derivatives: true };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.name = 'ocean';
  return { mesh, uniforms };
}
