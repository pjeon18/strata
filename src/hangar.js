import * as THREE from 'three';
import { buildShip } from './ship.js';

// The loadout screen's hangar: your plane on a slow turntable, in the colour
// you picked, with its control surfaces and props moving. Drag to turn it.
// It draws to its own small canvas over the menu, so the blurred world behind
// the cards stays as it is.
let renderer = null, ship = null, t = 0, spin = -0.6, vel = 0.45, drag = null, canvas = null, size = '';
const scene = new THREE.Scene(), holder = new THREE.Group();
const camera = new THREE.PerspectiveCamera(30, 4 / 3, 0.1, 50);
camera.position.set(0, 1.25, 6.2); camera.lookAt(0, -0.05, 0);
const sun = new THREE.DirectionalLight(0xfff6ea, 2.2); sun.position.set(3, 5, 4);
scene.add(new THREE.HemisphereLight(0xd8efff, 0xfff0d8, 1.3), sun, holder);

export function init(cv) {
  canvas = cv;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.toneMapping = THREE.NoToneMapping;
  canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, spin }; vel = 0; canvas.setPointerCapture(e.pointerId); canvas.classList.add('grab'); });
  canvas.addEventListener('pointermove', e => { if (!drag) return; const s = drag.spin + (e.clientX - drag.x) * 0.012; vel = (s - spin) * 30; spin = s; });
  const up = () => { drag = null; canvas.classList.remove('grab'); };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
}
export function setPlane(accent, ring) {
  if (ship) holder.remove(ship);
  ship = buildShip(accent, ring);
  ship.scale.multiplyScalar(1.75);
  holder.add(ship);
  // a new colour gives the turntable a push
  vel = Math.max(vel, 3.2);
}
export function update(dt, on) {
  if (!renderer || !ship || !on) return;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  if (size !== `${w}x${h}`) { size = `${w}x${h}`; renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  t += dt;
  // spins down to a slow idle turn after a drag or a push
  if (!drag) { vel += (0.45 - vel) * (1 - Math.exp(-1.6 * dt)); spin += vel * dt; }
  holder.rotation.set(0.12 + Math.sin(t * 0.9) * 0.03, spin, Math.sin(t * 0.7) * 0.05);
  holder.position.y = Math.sin(t * 1.6) * 0.05;
  const u = ship.userData, a = Math.sin(t * 1.8) * 0.35;
  if (u.ailL) { u.ailL.rotation.x = a; u.ailR.rotation.x = -a; }
  if (u.elev) for (const e of u.elev) e.rotation.x = Math.sin(t * 1.3 + 1) * 0.3;
  if (u.rudder) u.rudder.rotation.y = Math.sin(t * 1.1 + 2) * 0.35;
  if (u.pilot) u.pilot.rotation.y = Math.sin(t * 0.8) * 0.6;
  for (const p of u.props) p.rotation.z += dt * 16;
  renderer.render(scene, camera);
}
