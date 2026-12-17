import * as THREE from 'three';
import { fxOnly } from './look.js';

// Wingtip vapour: a soft white ribbon off each wingtip that shows when the
// plane is pulling a turn, climbing hard, dashing or swooping, and thins out
// to nothing behind it. Each ribbon is a strip of quads that always turns its
// flat side to the camera. Points carry their own strength, so a trail fades
// in and out along its length instead of popping.
const N = 26, LIFE = 0.55;
const mat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  vertexShader: 'attribute float a; varying float vA; void main(){ vA = a; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(vec3(1., 1., 1.) * vA, 1.); }',
});

export class Trail {
  constructor(width = 0.05) {
    this.w = width; this.pts = [];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
    g.setAttribute('a', new THREE.BufferAttribute(new Float32Array(N * 2), 1));
    const idx = [];
    for (let k = 0; k < N - 1; k++) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
    g.setIndex(idx); g.setDrawRange(0, 0);
    this.mesh = fxOnly(new THREE.Mesh(g, mat)); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
    this.acc = 0;
  }
  clear() { this.pts.length = 0; this.mesh.geometry.setDrawRange(0, 0); }
  // p: where the wingtip is now; strength 0..1; camera: for facing
  update(dt, p, strength, camera) {
    const pts = this.pts;
    for (const q of pts) q.age += dt;
    while (pts.length && pts[pts.length - 1].age > LIFE) pts.pop();
    // a new point every 60th of a second or so; the head always rides the tip
    this.acc += dt;
    if (!pts.length || this.acc > 0.016) { this.acc = 0; pts.unshift({ p: p.clone(), s: strength, age: 0 }); if (pts.length > N) pts.pop(); }
    else { pts[0].p.copy(p); pts[0].s = Math.max(pts[0].s, strength); }
    const g = this.mesh.geometry, pos = g.attributes.position.array, al = g.attributes.a.array;
    const side = _s, dir = _d, view = _v;
    for (let k = 0; k < pts.length; k++) {
      const q = pts[k], a = pts[Math.max(0, k - 1)].p, b = pts[Math.min(pts.length - 1, k + 1)].p;
      dir.subVectors(b, a); view.subVectors(camera.position, q.p);
      side.crossVectors(dir, view); if (side.lengthSq() < 1e-10) side.set(0, 1, 0); side.normalize();
      const u = q.age / LIFE, w = this.w * (0.5 + u * 1.6);
      pos[k * 6] = q.p.x + side.x * w; pos[k * 6 + 1] = q.p.y + side.y * w; pos[k * 6 + 2] = q.p.z + side.z * w;
      pos[k * 6 + 3] = q.p.x - side.x * w; pos[k * 6 + 4] = q.p.y - side.y * w; pos[k * 6 + 5] = q.p.z - side.z * w;
      // strongest a little way back from the tip, gone by the end
      al[k * 2] = al[k * 2 + 1] = q.s * (1 - u) * (1 - u) * Math.min(1, k / 2) * 0.55;
    }
    g.attributes.position.needsUpdate = true; g.attributes.a.needsUpdate = true;
    g.setDrawRange(0, Math.max(0, (pts.length - 1) * 6));
  }
}
const _s = new THREE.Vector3(), _d = new THREE.Vector3(), _v = new THREE.Vector3();
