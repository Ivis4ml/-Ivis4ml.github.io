// Seated first-person camera: drag to look (yaw/pitch with soft limits), wheel / pinch to lean,
// preset views (type, read, desk, window) with eased transitions, gentle breathing sway.
import * as THREE from 'three';
import { clamp, lerp, damp } from './util.js';

export const VIEWS = {
  type: { pos: [0, 1.2, 0.2], yaw: 0, pitch: -0.3, fov: 55 },
  read: { pos: [0, 1.17, -0.2], yaw: 0, pitch: -0.36, fov: 44 },
  desk: { pos: [0.12, 1.38, 0.62], yaw: 0.04, pitch: -0.5, fov: 54 },
  window: { pos: [0, 1.6, -0.62], yaw: 0, pitch: -0.08, fov: 58 },
};

export class CameraRig {
  constructor(camera, dom) {
    this.cam = camera; this.dom = dom;
    this.pos = new THREE.Vector3(...VIEWS.type.pos);
    this.posT = this.pos.clone();
    this.yaw = 0; this.pitch = VIEWS.type.pitch; this.yawT = 0; this.pitchT = this.pitch;
    this.lean = 0; this.leanT = 0;
    this.fov = 50; this.fovT = 50;
    this.view = 'type';
    this.dragging = false; this.moved = 0;
    this.enabled = true;
    this.t = 0;
    const pts = new Map();
    let pinch0 = 0, lean0 = 0;
    dom.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.moved = 0; this.dragging = true; this.last = { x: e.clientX, y: e.clientY };
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); lean0 = this.leanT; }
      dom.setPointerCapture(e.pointerId);
    });
    dom.addEventListener('pointermove', (e) => {
      if (!this.dragging || !pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        this.leanT = clamp(lean0 + (Math.hypot(a.x - b.x, a.y - b.y) - pinch0) * 0.002, -0.35, 0.5);
        this.moved += 10; return;
      }
      const dx = e.clientX - this.last.x, dy = e.clientY - this.last.y;
      this.last = { x: e.clientX, y: e.clientY };
      this.moved += Math.abs(dx) + Math.abs(dy);
      const k = 0.0032 * (this.fov / 50);
      this.yawT = clamp(this.yawT - dx * k, -1.9, 1.9);
      this.pitchT = clamp(this.pitchT - dy * k, -1.25, 0.75);
    });
    const up = (e) => { pts.delete(e.pointerId); if (!pts.size) this.dragging = false; };
    dom.addEventListener('pointerup', up);
    dom.addEventListener('pointercancel', up);
    dom.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      if (e.ctrlKey) { this.fovT = clamp(this.fovT + e.deltaY * 0.03, 22, 70); return; }
      this.leanT = clamp(this.leanT - e.deltaY * 0.0009, -0.35, 0.5);
    }, { passive: false });
  }

  setView(name) {
    const v = VIEWS[name]; if (!v) return;
    this.view = name;
    this.posT.set(...v.pos); this.yawT = v.yaw; this.pitchT = v.pitch; this.fovT = v.fov; this.leanT = 0;
  }

  // turn to look at a world point and lean toward it
  focus(p, lean = 0.12) {
    const d = new THREE.Vector3().subVectors(p, this.posT);
    this.yawT = Math.atan2(-d.x, -d.z);
    this.pitchT = Math.atan2(d.y, Math.hypot(d.x, d.z));
    this.leanT = lean;
  }

  update(dt) {
    this.t += dt;
    const k = 5.5;
    this.pos.x = damp(this.pos.x, this.posT.x, 3.2, dt); this.pos.y = damp(this.pos.y, this.posT.y, 3.2, dt); this.pos.z = damp(this.pos.z, this.posT.z, 3.2, dt);
    this.yaw = damp(this.yaw, this.yawT, k * 1.6, dt); this.pitch = damp(this.pitch, this.pitchT, k * 1.6, dt);
    this.lean = damp(this.lean, this.leanT, 4, dt);
    this.fov = damp(this.fov, this.fovT, 4, dt);
    const c = this.cam;
    const fwd = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    const p = this.pos.clone().addScaledVector(fwd, this.lean);
    // keep the head out of the desk, the walls and the window glass
    p.z = clamp(p.z, -0.78, 2.6); p.x = clamp(p.x, -1.9, 1.9);
    if (p.z < -0.15) p.y = Math.max(p.y, 0.98 + (-0.15 - p.z) * 0.4);
    p.y = clamp(p.y, 0.9, 2.2);
    // breathing
    const b = Math.sin(this.t * 1.35) * 0.0035, s = Math.sin(this.t * 0.37) * 0.002;
    c.position.set(p.x + s, p.y + b, p.z);
    c.rotation.order = 'YXZ';
    c.rotation.set(this.pitch + Math.sin(this.t * 1.35 + 1) * 0.0012, this.yaw + Math.sin(this.t * 0.29) * 0.0015, 0);
    if (Math.abs(c.fov - this.fov) > 0.01) { c.fov = this.fov; c.updateProjectionMatrix(); }
  }
}
