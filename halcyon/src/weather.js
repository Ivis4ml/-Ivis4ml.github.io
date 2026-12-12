// Weather: presets that drive sky/ocean/fog uniforms, rain streaks outside the window, raindrops
// beading and running on the glass, and a marine fog bank lying on the sea.
import * as THREE from 'three';
import { GLSL_NOISE, lerp, clamp, rng } from './util.js';

export const WEATHER = {
  clear: { name: 'Clear', cloud: 0.12, dark: 0.0, rain: 0, fog: 1.0, wind: 0.3, haze: 0.2, swell: 1.0, bank: 0 },
  cloudy: { name: 'Clouds', cloud: 0.62, dark: 0.25, rain: 0, fog: 1.4, wind: 0.55, haze: 0.4, swell: 1.15, bank: 0 },
  rain: { name: 'Rain', cloud: 0.95, dark: 0.85, rain: 1, fog: 3.2, wind: 0.85, haze: 0.8, swell: 1.4, bank: 0.2 },
  fog: { name: 'Fog', cloud: 0.4, dark: 0.35, rain: 0, fog: 6.0, wind: 0.2, haze: 1.0, swell: 0.8, bank: 1 },
};

const logV = `#include <common>
#include <logdepthbuf_pars_vertex>`;

export function makeRain() {
  const n = 9000;
  const pos = new Float32Array(n * 2 * 3), seed = new Float32Array(n * 2 * 4);
  const R = rng(9);
  for (let i = 0; i < n; i++) {
    const x = (R() - 0.5) * 90, z = -3 - Math.pow(R(), 1.6) * 90, y = R(), s = R();
    for (let e = 0; e < 2; e++) {
      const k = i * 2 + e;
      pos.set([x, y, z], k * 3);
      seed.set([e, s, R(), 0], k * 4);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const U = { uTime: { value: 0 }, uAmount: { value: 0 }, uWind: { value: 0.5 }, uColor: { value: new THREE.Color(0.7, 0.72, 0.75) } };
  const mat = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false,
    vertexShader: `${logV}
      uniform float uTime; uniform float uAmount; uniform float uWind; attribute vec4 aSeed; varying float vA;
      void main(){
        float H = 60.0;
        float speed = 9.0 + aSeed.z * 3.0;
        float y = mod(position.y * H - uTime * speed, H) - 30.0;
        vec3 p = vec3(position.x + uWind * 3.0 * (y / H), y, position.z);
        p.x += aSeed.x * uWind * 0.22; p.y += aSeed.x * 0.55;
        vA = step(aSeed.y, uAmount) * (0.25 + aSeed.x * 0.5) * smoothstep(-95.0, -4.0, position.z);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uColor; varying float vA;
      void main(){ if (vA < 0.01) discard; gl_FragColor = vec4(uColor, vA * 0.35);
        #include <logdepthbuf_fragment>
      }`,
  });
  const lines = new THREE.LineSegments(g, mat);
  lines.frustumCulled = false;
  return { mesh: lines, uniforms: U };
}

export function rainGlassMaterial() {
  const U = { uTime: { value: 0 }, uAmount: { value: 0 }, uWet: { value: 0 }, uSky: { value: new THREE.Color(0.5, 0.55, 0.6) }, uLight: { value: new THREE.Color(1, 0.9, 0.8) }, uOpen: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false,
    vertexShader: `${logV}
      varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uTime; uniform float uAmount; uniform float uWet; uniform vec3 uSky; uniform vec3 uLight; uniform float uOpen; varying vec2 vUv;
      ${GLSL_NOISE}
      // returns (nx, ny, mask)
      vec3 staticDrops(vec2 uv, float t, float scale){
        vec2 p = uv * scale; vec2 id = floor(p); vec2 f = fract(p) - 0.5;
        vec2 o = (hash22(id) - 0.5) * 0.7;
        float life = fract(t * 0.05 + hash12(id + 4.0));
        float r = mix(0.06, 0.2, hash12(id + 9.0)) * smoothstep(1.0, 0.85, life) * step(hash12(id + 2.0), uAmount * 0.9);
        vec2 d = f - o;
        float m = smoothstep(r, r * 0.6, length(d * vec2(1.0, 0.9)));
        return vec3(d / max(r, 1e-3), m);
      }
      vec3 runningDrops(vec2 uv, float t){
        vec2 p = uv * vec2(9.0, 1.0);
        float col = floor(p.x); float fx = fract(p.x) - 0.5;
        float h = hash12(vec2(col, 7.0));
        float speed = 0.06 + h * 0.08;
        float y = fract(uv.y + t * speed + h * 3.0);
        float wob = sin(uv.y * 30.0 + h * 20.0) * 0.08 + (vnoise(vec2(col, uv.y * 8.0)) - 0.5) * 0.2;
        float x = fx - wob;
        float headY = 0.15;
        vec2 dd = vec2(x * 1.0, (y - headY) * 9.0);
        float head = smoothstep(0.16, 0.08, length(dd)) * step(h, uAmount * 0.8);
        // trail of tiny droplets above the head
        float trailZone = smoothstep(headY, headY + 0.4, y) * (1.0 - smoothstep(headY + 0.4, headY + 0.9, y));
        vec2 tp = vec2(x, fract(y * 40.0) - 0.5);
        float trail = smoothstep(0.06, 0.03, length(tp * vec2(1.0, 0.6))) * trailZone * step(h, uAmount * 0.8) * step(0.5, hash12(vec2(col, floor(y * 40.0))));
        return vec3(dd * 3.0, max(head, trail * 0.7));
      }
      void main(){
        vec2 uv = vUv * vec2(1.25, 1.0);
        vec3 a = staticDrops(uv, uTime, 34.0);
        vec3 b = staticDrops(uv + 0.37, uTime * 1.3, 58.0);
        vec3 c = runningDrops(uv, uTime);
        float m = clamp(a.z + b.z * 0.8 + c.z, 0.0, 1.0);
        vec2 n = a.xy * a.z + b.xy * b.z + c.xy * c.z;
        float mist = uWet * 0.12 * (0.6 + 0.4 * fbm2(vUv * 8.0));
        // drops: dark rim + bright refracted sky + specular glint
        float rim = smoothstep(0.4, 1.0, length(n)) * m;
        float spec = pow(clamp(dot(normalize(vec3(n, 1.0)), normalize(vec3(-0.4, 0.6, 0.7))), 0.0, 1.0), 30.0) * m;
        vec3 col = mix(uSky * 1.1, uSky * 0.35, rim) + uLight * spec * 1.5;
        float alpha = (m * (0.55 + 0.25 * rim) + spec * 0.5 + mist) * (1.0 - uOpen);
        gl_FragColor = vec4(col, alpha);
        #include <logdepthbuf_fragment>
      }`,
  });
  return { material: mat, uniforms: U };
}

export function makeFogBank() {
  const U = { uTime: { value: 0 }, uAmount: { value: 0 }, uColor: { value: new THREE.Color(0.8, 0.82, 0.85) }, uSunCol: { value: new THREE.Color(1, 0.9, 0.8) } };
  const mat = new THREE.ShaderMaterial({
    uniforms: U, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `${logV}
      varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uTime; uniform float uAmount; uniform vec3 uColor; uniform vec3 uSunCol; varying vec3 vW;
      ${GLSL_NOISE}
      void main(){
        vec2 p = vW.xz * 0.0018 + vec2(uTime * 0.004, uTime * 0.002);
        float n = fbm2(p) * 0.7 + fbm2(p * 3.1 - uTime * 0.003) * 0.4;
        float d = length(vW.xz);
        float a = smoothstep(0.45, 0.9, n + uAmount * 0.3 - 0.2) * uAmount * smoothstep(900.0, 3500.0, d) * (1.0 - smoothstep(12000.0, 20000.0, d));
        vec3 col = mix(uColor * 1.05, uSunCol, n * 0.25);
        gl_FragColor = vec4(col, a * 0.6);
        #include <logdepthbuf_fragment>
      }`,
  });
  const g = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(36000, 36000), mat);
    m.rotation.x = -Math.PI / 2; m.position.y = 8 + i * 22;
    m.renderOrder = 3;
    m.frustumCulled = false;
    g.add(m);
  }
  return { group: g, uniforms: U };
}
