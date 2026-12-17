import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import * as G from './grid.js';
import { PAL, paint } from './look.js';

// Three instanced meshes:
//   core    – cemented, flat boxes, so a sealed layer reads as one carved mass
//   bare    – core still reachable by outside air; breathes softly
//   loose   – your placed blocks, rounded like toy bricks
const MAX_CORE = 40000, MAX_LOOSE = 12000;
const box = new THREE.BoxGeometry(1, 1, 1);
const brick = new RoundedBoxGeometry(0.98, 0.98, 0.98, 2, 0.12);

// Contact shading: each block knows which of its 12 edge-neighbours (the
// cells diagonal to it across an edge) are solid, as a 12-bit mask. Where one
// is, the face beside that edge darkens toward it, so steps and inside
// corners read as depth instead of one flat colour. The bit order here and in
// the shader is: xy pairs 0-3, xz 4-7, yz 8-11; within a pair the first
// axis's sign is the 2 bit and the second's is the 1 bit.
const EDGES = [];
for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
  const o = [0, 0, 0]; o[a] = sa; o[b] = sb; EDGES.push(o);
}
const aoVert = [
  ['#include <common>', '#include <common>\nattribute float aoMask; varying float vAoMask; varying vec3 vLoc; varying vec3 vNrmO;'],
  ['#include <begin_vertex>', '#include <begin_vertex>\nvAoMask = aoMask; vLoc = position; vNrmO = normal;'],
];
const aoFrag = [
  ['#include <common>', `#include <common>
    varying float vAoMask; varying vec3 vLoc; varying vec3 vNrmO;
    float aoEdge(vec3 n, vec3 e) {
      vec3 o = n + e; int idx;
      if (o.z == 0.) idx = (o.x > 0. ? 2 : 0) + (o.y > 0. ? 1 : 0);
      else if (o.y == 0.) idx = 4 + (o.x > 0. ? 2 : 0) + (o.z > 0. ? 1 : 0);
      else idx = 8 + (o.y > 0. ? 2 : 0) + (o.z > 0. ? 1 : 0);
      if (((int(vAoMask + .5) >> idx) & 1) == 0) return 1.;
      return mix(.52, 1., smoothstep(0., .45, .5 - dot(vLoc, e)));
    }`],
  ['#include <color_fragment>', `#include <color_fragment>
    vec3 an = abs(vNrmO);
    vec3 fn = an.x > an.y && an.x > an.z ? vec3(sign(vNrmO.x), 0., 0.) : an.y > an.z ? vec3(0., sign(vNrmO.y), 0.) : vec3(0., 0., sign(vNrmO.z));
    vec3 t1 = fn.x != 0. ? vec3(0., 1., 0.) : vec3(1., 0., 0.), t2 = fn.z != 0. ? vec3(0., 1., 0.) : vec3(0., 0., 1.);
    diffuseColor.rgb *= aoEdge(fn, t1) * aoEdge(fn, -t1) * aoEdge(fn, t2) * aoEdge(fn, -t2);`],
];
// Loose bricks get a moulded face: a shallow panel set into each side with a
// thin groove round it, lit along its top edge. Sealed core stays one clean mass.
const panelFrag = `
    vec2 pq = fn.x != 0. ? vLoc.zy : fn.y != 0. ? vLoc.xz : vLoc.xy;
    float pd = max(abs(pq.x), abs(pq.y));
    float groove = smoothstep(.325, .345, pd) * (1. - smoothstep(.365, .385, pd));
    float lip = smoothstep(.3, .33, pq.y) * (1. - smoothstep(.33, .36, pd)) * step(abs(fn.y), .5);
    diffuseColor.rgb *= (1. - groove * .2) * mix(1.05, 1., smoothstep(.31, .35, pd)) * (1. + lip * .12);`;
function withAO(mat, panel = false) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = sh => {
    prev(sh);
    for (const [a, b] of aoVert) sh.vertexShader = sh.vertexShader.replace(a, b);
    for (const [a, b] of aoFrag) sh.fragmentShader = sh.fragmentShader.replace(a, b + (a === '#include <color_fragment>' && panel ? panelFrag : ''));
  };
  mat.customProgramCacheKey = () => `ao${panel ? 'p' : ''}${key}`;
  return mat;
}
function aoMaskOf(i) {
  const x = G.cx(i), y = G.cy(i), z = G.cz(i);
  let m = 0;
  for (let k = 0; k < 12; k++) { const o = EDGES[k]; if (G.solid(x + o[0], y + o[1], z + o[2])) m |= 1 << k; }
  return m;
}

const mk = (geo, mat, max, panel = false) => {
  geo.setAttribute('aoMask', new THREE.InstancedBufferAttribute(new Float32Array(max), 1));
  const m = new THREE.InstancedMesh(geo, withAO(mat, panel), max);
  m.count = 0; m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.setColorAt(0, new THREE.Color());
  return m;
};

// core is matte stone with a soft sheen; loose bricks are glossy toy plastic
export const core = mk(box, paint(0xffffff, { roughness: 0.8, rim: 0.22 }), MAX_CORE);
const bareMat = paint(0xffffff, { roughness: 0.8, rim: 0.22, emissive: new THREE.Color(0xfff2c0), emissiveIntensity: 0 });
export const bare = mk(box.clone(), bareMat, MAX_CORE);
export const loose = mk(brick, paint(0xffffff, { roughness: 0.28, rim: 0.5 }), MAX_LOOSE, true);
export const group = new THREE.Group();
group.add(core, bare, loose);

// Merged core: settled sealed blocks are drawn as one mesh of only their
// outside faces, with corner shading baked into the vertex colours. No inner
// faces means no seam ticks between blocks, and far fewer triangles once the
// core is big. Blocks still animating from a seal stay instanced until done.
const solidMat = paint(0xffffff, { roughness: 0.8, rim: 0.22, vertexColors: true });
const solid = new THREE.Mesh(new THREE.BufferGeometry(), solidMat);
solid.castShadow = solid.receiveShadow = true; solid.frustumCulled = false;
group.add(solid);
let mergeDirty = true;
const AOL = [0.56, 0.7, 0.85, 1];
function buildSolid() {
  mergeDirty = false;
  const pos = [], nor = [], col = [], idxs = [];
  const c = new THREE.Color();
  const S = (x, y, z) => G.solid(x, y, z) ? 1 : 0;
  for (let i = 0; i < which.length; i++) {
    if (which[i] !== 4) continue;
    const x = G.cx(i), y = G.cy(i), z = G.cz(i);
    baseColor(i, 1, c);
    for (let d = 0; d < 6; d++) {
      const n = G.D6[d];
      if (S(x + n[0], y + n[1], z + n[2])) continue;
      // the two axes along the face
      const U = n[0] ? [0, 1, 0] : [1, 0, 0], V = n[2] ? [0, 1, 0] : [0, 0, 1];
      const base = pos.length / 3, ao = [];
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const cx = x + n[0] + su * U[0], cy = y + n[1] + su * U[1], cz = z + n[2] + su * U[2];
        const s1 = S(cx, cy, cz), s2 = S(x + n[0] + sv * V[0], y + n[1] + sv * V[1], z + n[2] + sv * V[2]);
        const cr = S(cx + sv * V[0], cy + sv * V[1], cz + sv * V[2]);
        const k = s1 && s2 ? 0 : 3 - (s1 + s2 + cr);
        ao.push(k);
        pos.push(x + (n[0] + su * U[0] + sv * V[0]) * 0.5, y + (n[1] + su * U[1] + sv * V[1]) * 0.5, z + (n[2] + su * U[2] + sv * V[2]) * 0.5);
        nor.push(...n);
        col.push(c.r * AOL[k], c.g * AOL[k], c.b * AOL[k]);
      }
      // wind each face outward, and split along the brighter diagonal
      const flip = ao[0] + ao[2] < ao[1] + ao[3];
      const cw = (U[1] * V[2] - U[2] * V[1]) * n[0] + (U[2] * V[0] - U[0] * V[2]) * n[1] + (U[0] * V[1] - U[1] * V[0]) * n[2] > 0;
      const q = flip ? [1, 2, 3, 1, 3, 0] : [0, 1, 2, 0, 2, 3];
      for (let k = 0; k < 6; k += 3) idxs.push(base + q[k], base + q[cw ? k + 1 : k + 2], base + q[cw ? k + 2 : k + 1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idxs);
  solid.geometry.dispose(); solid.geometry = g;
}

const which = new Uint8Array(G.N ** 3);      // 0 none, 1 core (animating), 2 bare, 3 loose, 4 merged core
const slot = new Int32Array(G.N ** 3);
const meshOf = [null, core, bare, loose];

const hash = i => { let h = i * 2654435761 >>> 0; h ^= h >>> 15; return (h & 1023) / 1023; };
const tmpC = new THREE.Color(), tmpM = new THREE.Matrix4(), white = new THREE.Color(0xffffff);

function baseColor(i, kind, out) {
  const j = (hash(i) - 0.5) * 0.05;
  // a locked block is the same colour baked pale and hard
  if (kind === 3) { out.setHex(G.owner[i] ? PAL.bot : PAL.mine); if (G.locked[i]) out.lerp(white, 0.42); }
  else out.setHex(PAL.strata[G.stratum[i] % PAL.strata.length]);
  return out.offsetHSL(0, 0, j);
}

// ---------- cracks ----------
// A meteor that reaches bare core leaves a dark crack on the face it hit. A
// crack hides while something sits in front of it and goes for good once the
// face is sealed under a new layer, which is also when the life comes back.
const crackTex = Array.from({ length: 3 }, (_, v) => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  let s = 97 + v * 31; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.lineCap = g.lineJoin = 'round';
  const branch = (x, y, a, len, w) => {
    g.lineWidth = w; g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 5 && len > 4; k++) {
      a += (r() - 0.5) * 1.1; const step = len / 5;
      x += Math.cos(a) * step; y += Math.sin(a) * step; g.lineTo(x, y);
      if (r() < 0.35 && w > 1.6) { g.stroke(); branch(x, y, a + (r() < 0.5 ? 1 : -1) * (0.6 + r() * 0.6), len * 0.45, w * 0.6); g.lineWidth = w; g.beginPath(); g.moveTo(x, y); }
    }
    g.stroke();
  };
  // a pale rim under the dark line reads as a broken edge
  for (const [col, extra] of [['rgba(255,255,255,.6)', 4], ['#2a1a2e', 0]]) {
    g.strokeStyle = col; s = 97 + v * 31;
    const arms = 4 + Math.floor(r() * 2);
    for (let k = 0; k < arms; k++) branch(64, 64, (k / arms) * Math.PI * 2 + r() * 0.8, 50 + r() * 16, 9 + extra - k * 0.7);
  }
  g.fillStyle = '#2a1a2e'; g.beginPath(); g.arc(64, 64, 9, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
});
const crackGeo = new THREE.PlaneGeometry(0.98, 0.98);
const crackMats = crackTex.map(map => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
const cracks = [];
// f: [x, y, z, nx, ny, nz], an open face of a core cell
export function crack(f) {
  const m = new THREE.Mesh(crackGeo, crackMats[(Math.random() * 3) | 0]);
  const n = new THREE.Vector3(f[3], f[4], f[5]);
  m.position.set(f[0], f[1], f[2]).addScaledVector(n, 0.502);
  m.lookAt(m.position.clone().add(n));
  m.rotateZ(Math.random() * Math.PI * 2);
  m.renderOrder = 2;
  group.add(m);
  cracks.push({ m, front: [f[0] + f[3], f[1] + f[4], f[2] + f[5]] });
}
function pruneCracks() {
  for (let k = cracks.length - 1; k >= 0; k--) {
    const c = cracks[k], front = G.get(...c.front);
    if (front === G.CORE) { group.remove(c.m); cracks.splice(k, 1); continue; }
    c.m.visible = front === G.AIR;
  }
}
export function clearCracks() { for (const c of cracks) group.remove(c.m); cracks.length = 0; }

// cell -> animation { t0, dur, kind: 'pop' | 'seal' }
const anims = new Map();
export function pop(i, t) { anims.set(i, { t0: t, dur: 0.22, kind: 'pop' }); }
// a neighbour of a block that just landed gives a small jolt
export function bump(i, t, delay = 0) { if (!anims.has(i)) anims.set(i, { t0: t + delay, dur: 0.2, kind: 'bump' }); }
export function seal(i, t, delay) { anims.set(i, { t0: t + delay, dur: 0.6, kind: 'seal' }); }

function animScale(a, t) {
  const k = (t - a.t0) / a.dur;
  if (k < 0) return a.kind === 'pop' ? 0 : 1;
  if (k >= 1) return 1;
  if (a.kind === 'pop') { // overshoot then settle
    const s = 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2;
    return Math.max(0, s);
  }
  return 1 + Math.sin(k * Math.PI) * (a.kind === 'bump' ? 0.07 : 0.16);
}

function write(i, t) {
  const m = meshOf[which[i]], s = slot[i];
  const a = anims.get(i);
  const sc = a ? animScale(a, t) : 1;
  tmpM.makeScale(sc, sc, sc).setPosition(G.cx(i), G.cy(i), G.cz(i));
  m.setMatrixAt(s, tmpM);
  baseColor(i, which[i], tmpC);
  if (a && a.kind === 'seal') {
    const k = (t - a.t0) / a.dur;
    if (k < 1) tmpC.lerp(white, k < 0 ? 0 : Math.max(0, 1 - k * 1.4));
  }
  m.setColorAt(s, tmpC);
  m.geometry.attributes.aoMask.setX(s, aoMaskOf(i));
}

export function sync(t) {
  pruneCracks();
  core.count = bare.count = loose.count = 0;
  which.fill(0);
  const cells = G.cells, N = G.N;
  const steps = [1, -1, N, -N, N * N, -N * N];
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    if (!c) continue;
    let kind;
    if (c === G.LOOSE) kind = 3;
    else {
      let visible = false;
      for (let d = 0; d < 6; d++) if (cells[i + steps[d]] !== G.CORE) { visible = true; break; }
      if (!visible) continue;
      kind = G.exposed[i] ? 2 : anims.has(i) ? 1 : 4;
    }
    if (kind === 4) { which[i] = 4; continue; }
    const m = meshOf[kind];
    which[i] = kind; slot[i] = m.count++;
    write(i, t);
  }
  for (const m of [core, bare, loose]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.geometry.attributes.aoMask.needsUpdate = true; }
  buildSolid();
}

export function update(t) {
  bareMat.emissiveIntensity = 0.12 + 0.12 * Math.sin(t * 3.4);
  if (!anims.size) return;
  let settled = false;
  for (const [i, a] of anims) {
    if (which[i] && which[i] !== 4) write(i, t);
    if (t - a.t0 > a.dur) { anims.delete(i); if (which[i] === 1) settled = true; }
  }
  // sealed blocks that finished their wave move into the merged mesh
  if (settled) return sync(t);
  for (const m of [core, bare, loose]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
}

// Aim preview: a crisp wire cube where the next block will land.
export function ghost() {
  const g = new THREE.Group();
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.02, 1.02, 1.02)),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthTest: false }));
  const fill = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: PAL.mine, transparent: true, opacity: 0.35, depthWrite: false }));
  edges.renderOrder = 10;
  g.add(fill, edges);
  return g;
}
