import * as THREE from 'three';
import * as G from './grid.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import planeUrl from './models/plane.glb?url';
import { PAL, paint } from './look.js';

// The plane is a seaplane modelled in Blender (art/plane.py → models/plane.glb):
// a smooth fuselage, tapered wings with ailerons, a tail with elevators and a
// rudder, two engines, floats and a pilot. Every moving part is its own object
// with its pivot on the hinge, and Pilot.update moves them from the flight
// itself. The model only names its materials; the colours are made here, so
// plane colours, team colours and the hit flash all still work. Faces +Z so
// Object3D.lookAt points the nose. If the file fails to load, the old plane
// built from boxes stands in.
let template = null;
try { template = (await new GLTFLoader().loadAsync(planeUrl)).scene; } catch (e) { console.warn('plane model missing, using the simple plane', e); }

export function buildShip(accent = PAL.teal, ring = PAL.glow, canopy = PAL.glass) {
  if (!template) return buildSimpleShip(accent, ring, canopy);
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const mats = {
    hull: paint(PAL.hull, { roughness: 0.32, rim: 0.45 }), trim: paint(accent, { roughness: 0.32, rim: 0.42 }),
    glass: paint(canopy, { roughness: 0.08, rim: 0.9, rimColor: 0x9fe8ff, transparent: true, opacity: 0.5, depthWrite: false }),
    dark: paint(0x1b2540, { roughness: 0.5, rim: 0.3 }), skin: paint(0xf4c39c, { roughness: 0.6, rim: 0.25 }),
  };
  const model = template.clone(true);
  model.traverse(o => {
    if (!o.isMesh) return;
    o.material = mats[o.material.name] || mats.hull;
    o.castShadow = o.material !== mats.glass;
    if (o.material === mats.glass) o.renderOrder = 2;
  });
  body.add(model);
  const part = n => model.getObjectByName(n);
  // the model's -X is the plane's right-hand side
  const props = [part('prop_L'), part('prop_R')];
  const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(ring).multiplyScalar(1.6) });
  const discMat = new THREE.MeshBasicMaterial({ color: ring, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
  const discs = [];
  for (const p of props) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.325, 0.028, 10, 44), glowMat); r.position.copy(p.position); r.position.z += 0.02; body.add(r);
    const d = new THREE.Mesh(new THREE.CircleGeometry(0.31, 32), discMat); d.position.copy(r.position); d.renderOrder = 3; body.add(d); discs.push(d);
  }
  root.scale.setScalar(0.86);
  root.userData = { body, props, mats: Object.values(mats), discs,
    ailR: part('aileron_L'), ailL: part('aileron_R'), elev: [part('elevator_L'), part('elevator_R')], rudder: part('rudder'), pilot: part('pilot'),
    // wingtips in body space, for the trails
    tips: [new THREE.Vector3(1.2, 0.05, -0.1), new THREE.Vector3(-1.2, 0.05, -0.1)] };
  return root;
}

// The first plane: white hull, teal trim, straight wings with two engine
// pods whose prop rings glow. Kept as the stand-in.
function buildSimpleShip(accent = PAL.teal, ring = PAL.glow, canopy = PAL.glass) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const hull = paint(PAL.hull, { roughness: 0.35, rim: 0.45 }), trim = paint(accent, { roughness: 0.35, rim: 0.4 });
  const glass = paint(canopy, { roughness: 0.12, rim: 0.7, rimColor: 0x9fe8ff });
  const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(ring).multiplyScalar(1.6) });
  const discMat = new THREE.MeshBasicMaterial({ color: ring, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
  const add = (geo, mat, p, r, s, shadow = true) => {
    const m = new THREE.Mesh(geo, mat);
    if (p) m.position.set(...p); if (r) m.rotation.set(...r); if (s) m.scale.set(...s);
    m.castShadow = shadow; body.add(m); return m;
  };
  // fuselage: long, tapered, a teal belly stripe
  add(new THREE.CapsuleGeometry(0.27, 1.05, 8, 18), hull, [0, 0, 0], [Math.PI / 2, 0, 0], [1, 1, 1.05]);
  add(new THREE.CapsuleGeometry(0.2, 0.9, 6, 14), trim, [0, -0.1, -0.05], [Math.PI / 2, 0, 0], [1.02, 0.7, 1]);
  add(new THREE.SphereGeometry(0.2, 20, 14), glass, [0, 0.17, 0.3], null, [0.95, 0.8, 1.7]);
  // wings + tailplane
  add(new THREE.BoxGeometry(2.3, 0.07, 0.42), hull, [0, -0.02, 0.05]);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.34, 0.075, 0.43), trim, [s * 1.0, -0.02, 0.05]);
  add(new THREE.BoxGeometry(0.9, 0.05, 0.26), hull, [0, 0.02, -0.68]);
  add(new THREE.BoxGeometry(0.06, 0.38, 0.32), trim, [0, 0.2, -0.7], [-0.25, 0, 0]);
  // engine pods with glowing prop rings
  const props = [];
  for (const s of [-1, 1]) {
    add(new THREE.CapsuleGeometry(0.12, 0.42, 6, 14), hull, [s * 0.62, 0.02, 0.12], [Math.PI / 2, 0, 0]);
    add(new THREE.TorusGeometry(0.3, 0.035, 10, 40), glowMat, [s * 0.62, 0.02, 0.48], null, null, false);
    const prop = new THREE.Group(); prop.position.set(s * 0.62, 0.02, 0.47);
    prop.add(new THREE.Mesh(new THREE.CircleGeometry(0.29, 32), discMat));
    for (let k = 0; k < 2; k++) {
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.54, 0.02), hull);
      bl.rotation.z = k * Math.PI / 2; prop.add(bl);
    }
    body.add(prop); props.push(prop);
  }
  root.scale.setScalar(0.92);
  root.userData = { body, props, mats: [hull, trim, glass] };
  return root;
}

// Hit flash: the whole plane goes white for a beat, then fades back.
const flashing = new Map();
export function flashShip(mesh, dur = 0.12) { flashing.set(mesh, Math.max(flashing.get(mesh) || 0, dur)); }
export function updateFlashes(dt) {
  for (const [mesh, t] of flashing) {
    const k = Math.max(0, t / 0.12);
    for (const m of mesh.userData.mats) { m.emissive.setRGB(1, 1, 1); m.emissiveIntensity = Math.min(1, k) * 1.4; }
    if (t <= 0) flashing.delete(mesh); else flashing.set(mesh, t - dt);
  }
}

// Dash: two charges that refill one at a time. A dash throws the plane hard
// in one direction with a barrel roll, and nothing can stun you mid-dash.
export const DASH = { charges: 2, recharge: 1.9, speed: 40, time: 0.22 };

// Swoop: an arc round the core to the next face over, on a dash charge.
// Fast off the mark, then it eases onto the face; the plane barrel-rolls.
export const SWOOP = { time: 0.55, bulge: 1.4 };
const easeSwoop = u => 1 - (1 - u) ** 3;

const RADIUS = 0.62, MAX_R = 46;

export class Pilot {
  constructor(mesh) {
    this.mesh = mesh;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.fwd = new THREE.Vector3(0, 0, -1);
    this.stun = 0; this.roll = 0; this.spin = 0; this.boost = 1;
    this.dashN = DASH.charges; this.dashCD = 0; this.dashT = 0; this.dashRoll = 1; this.sw = null;
    // small motions layered on the flight: nose lead, climb tilt, gun kick, stretch
    this.lead = 0; this.tilt = 0; this.kick = 0; this.kickV = 0; this.stretch = 0; this.ail = 0; this.elv = 0; this.rud = 0; this.look = 0; this.idle = Math.random() * 6;
  }
  // the guns push the plane back a little; k is how hard
  recoil(k = 1) { this.kickV -= 2.2 * k; }
  reset(p, fwd) {
    this.pos.copy(p); this.vel.set(0, 0, 0); this.fwd.copy(fwd); this.stun = 0; this.boost = 1;
    this.dashN = DASH.charges; this.dashCD = 0; this.dashT = 0; this.sw = null;
  }
  get dashing() { return this.dashT > 0; }
  get swooping() { return !!this.sw; }
  // how far through the swoop, eased (the camera turns on the same curve)
  get swoopK() { return this.sw ? easeSwoop(Math.min(1, this.sw.t / SWOOP.time)) : 1; }
  // from, to: unit directions out from the core centre; r0 → r1 is the radius
  trySwoop(from, to, r0, r1, roll) {
    const axis = new THREE.Vector3().crossVectors(from, to);
    if (this.stun > 0 || this.dashN < 1 || axis.lengthSq() < 1e-8) return false;
    this.dashN--;
    this.sw = { from: from.clone(), axis: axis.normalize(), angle: from.angleTo(to), r0, r1, roll, t: 0 };
    return true;
  }
  swoopStep(dt) {
    const w = this.sw;
    w.t += dt;
    const u = Math.min(1, w.t / SWOOP.time), k = easeSwoop(u);
    const next = w.from.clone().applyAxisAngle(w.axis, w.angle * k).multiplyScalar(w.r0 + (w.r1 - w.r0) * k + SWOOP.bulge * Math.sin(Math.PI * u));
    this.vel.copy(next).sub(this.pos).divideScalar(dt);
    this.pos.copy(next);
    if (u >= 1) this.sw = null;
  }
  // dir: world direction, any length
  tryDash(dir, right) {
    if (this.stun > 0 || this.dashN < 1 || dir.lengthSq() < 1e-6) return false;
    this.dashN--; this.dashT = DASH.time;
    this.vel.copy(dir).normalize().multiplyScalar(DASH.speed * this.boost);
    // roll toward the side you dash to; straight dashes roll right
    const side = right ? dir.dot(right) : 0;
    this.dashRoll = side < -0.2 ? 1 : -1;
    return true;
  }

  // wish: desired direction (world, length<=1). Snappy: high accel, quick damping.
  update(dt, wish, aimFwd, right) {
    const accel = this.stun > 0 ? 0 : 70 * this.boost;
    this.dashT = Math.max(0, this.dashT - dt);
    if (this.dashN < DASH.charges && (this.dashCD += dt) >= DASH.recharge) { this.dashN++; this.dashCD = 0; }
    // a hit knocks you out of a swoop
    if (this.sw && this.stun > 0) this.sw = null;
    if (this.sw) { if (dt > 0) this.swoopStep(dt); } else {
      this.vel.addScaledVector(wish, accel * dt);
      if (!this.dashing) this.vel.multiplyScalar(Math.exp(-(this.stun > 0 ? 2 : 5.5) * dt));
      // over the cap (after a dash) bleeds off smoothly instead of snapping
      const max = (this.dashing ? DASH.speed : 17) * this.boost, sp = this.vel.length();
      if (sp > max) this.vel.setLength(max + (sp - max) * Math.exp(-9 * dt));
      this.pos.addScaledVector(this.vel, dt);
    }
    this.collide();
    const r = this.pos.length();
    if (r > MAX_R) { this.pos.setLength(MAX_R); this.vel.addScaledVector(this.pos.clone().normalize(), -this.vel.dot(this.pos) / r); }

    this.stun = Math.max(0, this.stun - dt);
    this.fwd.lerp(aimFwd, 1 - Math.exp(-20 * dt)).normalize();
    const lateral = right ? this.vel.dot(right) : 0;
    this.roll += (THREE.MathUtils.clamp(-lateral * 0.05, -0.6, 0.6) - this.roll) * (1 - Math.exp(-10 * dt));
    this.spin += dt * (this.stun > 0 ? 14 : 0);

    const m = this.mesh;
    m.position.copy(this.pos);
    m.lookAt(this.pos.clone().add(this.fwd));
    const { body, props } = m.userData;
    const barrel = this.dashing ? this.dashRoll * Math.PI * 2 * (1 - this.dashT / DASH.time) ** 0.7 : this.sw ? this.sw.roll * Math.PI * 2 * this.swoopK : 0;
    // The plane always points where you aim, so on its own it would slide
    // sideways like a cursor. These make it fly: the nose leads into a turn,
    // tips up in a climb and down in a dive, and the control surfaces, the
    // pilot's head and the props all answer what the plane is doing.
    const k10 = 1 - Math.exp(-10 * dt), k6 = 1 - Math.exp(-6 * dt), sp = this.vel.length();
    const climb = this.vel.y - this.vel.dot(this.fwd) * this.fwd.y;
    const leadT = this.stun > 0 ? 0 : THREE.MathUtils.clamp(-lateral * 0.03, -0.42, 0.42);
    const tiltT = this.stun > 0 ? 0 : THREE.MathUtils.clamp(-climb * 0.028, -0.4, 0.4);
    const rollT = THREE.MathUtils.clamp(-lateral * 0.05, -0.6, 0.6);
    // surfaces show the change being asked for, so they flick on a new input and ease off as the plane gets there
    this.ail += (THREE.MathUtils.clamp((rollT - this.roll) * 2.4, -0.55, 0.55) - this.ail) * k10 * 1.6;
    this.elv += (THREE.MathUtils.clamp((tiltT - this.tilt) * 3 + tiltT * 0.5, -0.5, 0.5) - this.elv) * k10 * 1.6;
    this.rud += (THREE.MathUtils.clamp((leadT - this.lead) * 3 + leadT * 0.6, -0.5, 0.5) - this.rud) * k10 * 1.6;
    this.lead += (leadT - this.lead) * k6; this.tilt += (tiltT - this.tilt) * k6;
    this.look += (THREE.MathUtils.clamp(-lateral * 0.07, -0.9, 0.9) - this.look) * k6;
    // gun kick: a damped spring along the nose
    this.kickV += (-this.kick * 260 - this.kickV * 22) * dt; this.kick = THREE.MathUtils.clamp(this.kick + this.kickV * dt, -0.22, 0.1);
    // a dash or swoop stretches the plane along its length for a moment
    const strT = this.dashing ? 0.22 : this.sw ? 0.1 * Math.sin(Math.PI * Math.min(1, this.sw.t / SWOOP.time)) : 0;
    this.stretch += (strT - this.stretch) * (1 - Math.exp(-(strT > this.stretch ? 30 : 9) * dt));
    this.idle += dt;
    const still = Math.max(0, 1 - sp / 6), sway = Math.sin(this.idle * 1.7) * 0.035 * still;
    body.rotation.set(this.tilt + Math.sin(this.idle * 1.3) * 0.02 * still, this.lead, this.roll + barrel + sway + (this.stun > 0 ? this.spin : 0), 'YXZ');
    body.position.set(0, Math.sin(this.idle * 2.4) * (0.03 + 0.03 * still), this.kick);
    body.scale.set(1 - this.stretch * 0.4, 1 - this.stretch * 0.4, 1 + this.stretch);
    const ud = m.userData;
    if (ud.ailL) { ud.ailL.rotation.x = this.ail; ud.ailR.rotation.x = -this.ail; }
    if (ud.elev) for (const e of ud.elev) e.rotation.x = -this.elv;
    if (ud.rudder) ud.rudder.rotation.y = -this.rud;
    if (ud.pilot) { ud.pilot.rotation.y = this.look; ud.pilot.rotation.z = -this.roll * 0.35; }
    // props spin up with speed, and the blurred disc brightens as they do
    const rev = this.stun > 0 ? 6 : 20 + sp * 2.4 + (this.dashing ? 40 : 0);
    for (const p of props) p.rotation.z += dt * rev;
    if (ud.discs) for (const d of ud.discs) d.material.opacity = 0.14 + Math.min(0.3, sp * 0.012);
  }

  // sphere vs voxel AABBs, push out along the shortest axis of contact
  collide() {
    const p = this.pos;
    const x0 = Math.floor(p.x + 0.5), y0 = Math.floor(p.y + 0.5), z0 = Math.floor(p.z + 0.5);
    for (let x = x0 - 1; x <= x0 + 1; x++) for (let y = y0 - 1; y <= y0 + 1; y++) for (let z = z0 - 1; z <= z0 + 1; z++) {
      if (!G.solid(x, y, z)) continue;
      const qx = THREE.MathUtils.clamp(p.x, x - 0.5, x + 0.5), qy = THREE.MathUtils.clamp(p.y, y - 0.5, y + 0.5), qz = THREE.MathUtils.clamp(p.z, z - 0.5, z + 0.5);
      let dx = p.x - qx, dy = p.y - qy, dz = p.z - qz;
      let d = Math.hypot(dx, dy, dz);
      if (d >= RADIUS) continue;
      if (d < 1e-4) { dx = p.x - x; dy = p.y - y; dz = p.z - z; d = Math.hypot(dx, dy, dz) || 1; }
      const nx = dx / d, ny = dy / d, nz = dz / d, push = RADIUS - Math.min(d, RADIUS);
      p.x += nx * push; p.y += ny * push; p.z += nz * push;
      const vn = this.vel.x * nx + this.vel.y * ny + this.vel.z * nz;
      if (vn < 0) { this.vel.x -= vn * nx; this.vel.y -= vn * ny; this.vel.z -= vn * nz; }
    }
  }
  nose() { return this.pos.clone().addScaledVector(this.fwd, 0.7); }
}
