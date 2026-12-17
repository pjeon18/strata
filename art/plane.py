# Core Zone seaplane. Run:
#   /Applications/Blender.app/Contents/MacOS/Blender -b -P art/plane.py -- [preview]
# Writes src/models/plane.glb (and art/plane-preview.png with `preview`).
#
# Blender axes: nose toward -Y, up +Z, right wing toward -X... the glTF
# exporter turns that into three.js's +Z forward, +Y up. Sizes are in game
# units: span 2.5, length about 2.
#
# Every part that moves in the game is its own object with its origin on the
# hinge: aileron_L/R, elevator_L/R, rudder, prop_L/R, pilot.
# Materials are only names here (hull, trim, glass, dark, skin); the game
# swaps in its own, so plane colours and the hit flash keep working.
import bpy, bmesh, math, sys, os
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'src', 'models', 'plane.glb')
PREVIEW = 'preview' in sys.argv

bpy.ops.wm.read_factory_settings(use_empty=True)

MATS = {}
COL = {'hull': (0.93, 0.95, 0.97, 1), 'trim': (0.05, 0.55, 0.66, 1), 'glass': (0.07, 0.2, 0.42, 1),
       'dark': (0.08, 0.1, 0.16, 1), 'skin': (0.95, 0.72, 0.55, 1)}
for n, c in COL.items():
    m = bpy.data.materials.new(n); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = c
    b.inputs['Roughness'].default_value = 0.15 if n == 'glass' else 0.4
    m.diffuse_color = c
    MATS[n] = m
ORDER = list(COL)


def make(name, verts, faces, mats, origin=(0, 0, 0)):
    """mats: one material name per face. Vertices are world; origin is the pivot."""
    o = Vector(origin)
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(Vector(v) - o) for v in verts], [], faces)
    used = [n for n in ORDER if n in set(mats)]
    for n in used: me.materials.append(MATS[n])
    for p, n in zip(me.polygons, mats):
        p.material_index = used.index(n); p.use_smooth = True
    me.update()
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); ob.location = o
    bpy.context.collection.objects.link(ob)
    return ob


def lathe(name, prof, segs=24, axis='y', squash=(1, 1), mat='hull', matfn=None, origin=(0, 0, 0), centre=None):
    """prof: [(along, radius)], revolved round `axis`. centre(along) -> (a, b)
    shifts each ring; matfn(along, angle) -> material name."""
    verts, faces, mats = [], [], []
    def put(a, ang, r):
        ca, cb = centre(a) if centre else (0, 0)
        u, v = math.cos(ang) * r * squash[0] + ca, math.sin(ang) * r * squash[1] + cb
        return (u, a, v) if axis == 'y' else (u, v, a) if axis == 'z' else (a, u, v)
    for a, r in prof:
        for s in range(segs): verts.append(put(a, s / segs * math.tau, max(r, 1e-4)))
    for i in range(len(prof) - 1):
        for s in range(segs):
            a, b = i * segs + s, i * segs + (s + 1) % segs
            faces.append((a, b, b + segs, a + segs))
            am = (prof[i][0] + prof[i + 1][0]) / 2
            mats.append(matfn(am, (s + 0.5) / segs * math.tau) if matfn else mat)
    return make(name, verts, faces, mats, origin)


def foil(n=14, thick=0.12):
    """A fat symmetric airfoil, chord 0 (leading) to 1 (trailing), as (c, t)."""
    pts = []
    for k in range(n):
        a = k / n * math.tau
        c = 0.5 - 0.5 * math.cos(a)
        t = thick * math.sin(a) * (1 - 0.55 * c) * 1.25
        pts.append((c, t))
    return pts


def wing(name, stations, mat='hull', matfn=None, vertical=False, origin=(0, 0, 0), thick=0.12, n=14):
    """stations: [(span, lead_y, chord, lift)]. span runs along X (or Z when
    vertical); the leading edge sits at lead_y and the chord runs back (+Y)."""
    f = foil(n, thick)
    verts, faces, mats = [], [], []
    for sp, ly, ch, lift in stations:
        for c, t in f:
            verts.append((lift + t * ch, ly + c * ch, sp) if vertical else (sp, ly + c * ch, lift + t * ch))
    for i in range(len(stations) - 1):
        for s in range(n):
            a, b = i * n + s, i * n + (s + 1) % n
            faces.append((a, b, b + n, a + n))
            mats.append(matfn((stations[i][0] + stations[i + 1][0]) / 2, f[s][0]) if matfn else mat)
    # close both ends
    for base in (0, (len(stations) - 1) * n):
        faces.append(tuple(range(base, base + n)))
        mats.append(matfn(stations[0 if base == 0 else -1][0], 0.5) if matfn else mat)
    return make(name, verts, faces, mats, origin)


def rounded(span0, span1, lead, chord, lift0, lift1, steps=7, sweep=0.0, cut=0.0):
    """Stations from span0 out to span1 whose last few shrink to a round tip.
    cut trims the trailing part of the chord (room for a control surface)."""
    out = []
    for k in range(steps + 1):
        u = k / steps
        e = math.sin(u * math.pi / 2)           # bunch stations toward the tip
        sp = span0 + (span1 - span0) * e
        k2 = math.sqrt(max(0.0, 1 - (max(0, u - 0.55) / 0.45) ** 2)) if u > 0.55 else 1
        ch = chord * (1 - 0.32 * e) * (0.25 + 0.75 * k2)
        ly = lead + sweep * e + (chord * (1 - 0.32 * e) - ch) * 0.45
        out.append((sp, ly, ch * (1 - cut), lift0 + (lift1 - lift0) * e))
    return out


# ---------- fuselage ----------
def fus_r(y):
    pts = [(-1.02, 0.0), (-1.0, 0.07), (-0.95, 0.13), (-0.88, 0.18), (-0.78, 0.23), (-0.55, 0.285), (-0.25, 0.3), (0.05, 0.285),
           (0.35, 0.235), (0.6, 0.175), (0.8, 0.12), (0.93, 0.085), (1.0, 0.05), (1.03, 0.0)]
    return pts
spine = lambda y: (0, 0.06 * max(0, y) ** 2 + 0.02 * y)   # the tail lifts a little
def fus_mat(y, ang):
    if y < -0.84: return 'trim'                              # nose cap
    down = math.sin(ang)
    if down < -0.55 and y < 0.75: return 'trim'              # belly
    if -0.12 < down < 0.08 and -0.7 < y < 0.8: return 'trim'  # cheat line
    return 'hull'
lathe('fuselage', fus_r(0), segs=28, squash=(1, 1.1), matfn=fus_mat, centre=spine)
# exhaust stubs
for s in (-1, 1):
    lathe(f'exhaust{s}', [(-0.55, 0.0), (-0.55, 0.028), (-0.3, 0.03), (-0.28, 0.02), (-0.3, 0.012)], segs=10, mat='dark',
          centre=lambda a, s=s: (s * 0.27, -0.13))

# ---------- canopy and pilot ----------
lathe('canopy', [(-0.2, 0.0), (-0.17, 0.09), (-0.08, 0.16), (0.06, 0.185), (0.22, 0.165), (0.36, 0.11), (0.44, 0.04), (0.46, 0.0)],
      segs=20, squash=(0.82, 1.0), mat='glass', centre=lambda a: (0, 0.2))
lathe('canopy_frame', [(0.02, 0.19), (0.02, 0.2), (0.06, 0.2), (0.06, 0.19)], segs=20, squash=(0.82, 1.0), mat='hull', centre=lambda a: (0, 0.2))
# pilot: head, helmet, goggles. One object, pivot at the neck so it can look round.
neck = (0, 0.08, 0.22)
def ball(name, c, r, mat, sq=(1, 1), segs=14, half=None):
    prof = []
    N = 9
    for k in range(N + 1):
        a = -math.pi / 2 + math.pi * k / N
        if half == 'top' and a < -0.25: continue
        prof.append((c[2] + math.sin(a) * r, math.cos(a) * r))
    return lathe(name, prof, segs=segs, axis='z', squash=sq, mat=mat, centre=lambda a: (c[0], c[1]))
parts = [ball('p_head', (0, 0.08, 0.3), 0.085, 'skin'),
         ball('p_helmet', (0, 0.09, 0.315), 0.094, 'trim', half='top'),
         ball('p_gogL', (-0.035, 0.012, 0.31), 0.03, 'dark'), ball('p_gogR', (0.035, 0.012, 0.31), 0.03, 'dark'),
         lathe('p_body', [(0.1, 0.0), (0.12, 0.09), (0.2, 0.1), (0.235, 0.06), (0.24, 0.0)], segs=12, axis='z', mat='trim', centre=lambda a: (0, 0.09))]
bpy.ops.object.select_all(action='DESELECT')
for p in parts: p.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
pilot = bpy.context.view_layer.objects.active; pilot.name = 'pilot'
bpy.context.scene.cursor.location = neck
bpy.ops.object.origin_set(type='ORIGIN_CURSOR')

# ---------- flying surfaces ----------
# One description makes the fixed part and its control surface, so the two
# always meet: the fixed part runs from the leading edge to the hinge line, and
# the control hangs behind it over [c0, c1] of the span.
def tip_k(u):   # 1 along the span, falling to a round tip over the last 30%
    return math.sqrt(max(0.0, 1 - (max(0, u - 0.7) / 0.3) ** 2)) * 0.8 + 0.2 if u > 0.7 else 1
def surface(name, s0, s1, lead0, lead1, ch0, ch1, lift0, lift1, flap, c0, c1, side=1, vertical=False, mat='hull', matfn=None,
            thick=0.12, n=14, ctl=None, ctl_mat='trim', steps=14, mirror_ctl=False):
    def at(sp):
        u = (sp - s0) / (s1 - s0); k = tip_k(u)
        ch = (ch0 + (ch1 - ch0) * u) * k
        full = (ch0 + (ch1 - ch0) * u)
        lead = lead0 + (lead1 - lead0) * u + (full - ch) * 0.5
        return lead, ch, lift0 + (lift1 - lift0) * u
    spans = sorted(set([s0 + (s1 - s0) * math.sin(k / steps * math.pi / 2) for k in range(steps + 1)] + [c0 - 1e-3, c0 + 1e-3, c1 - 1e-3, c1 + 1e-3]))
    spans = [sp for sp in spans if s0 <= sp <= s1]
    st = []
    for sp in spans:
        lead, ch, lift = at(sp)
        st.append((side * sp, lead, ch * ((1 - flap) if c0 < sp < c1 else 1), lift))
    wing(name, st, mat=mat, matfn=matfn, vertical=vertical, thick=thick, n=n)
    if not ctl: return
    cs = []
    N = 8
    for k in range(N + 1):
        sp = c0 + 0.012 + (c1 - c0 - 0.024) * k / N
        lead, ch, lift = at(sp)
        cs.append((side * sp, lead + ch * (1 - flap) + 0.006, ch * flap, lift))
    mid = cs[N // 2]
    origin = (mid[3], mid[1], mid[0]) if vertical else (mid[0], mid[1], mid[3])
    wing(ctl, cs, mat=ctl_mat, vertical=vertical, thick=thick * (1 - flap) * 1.5, n=10, origin=origin)

# main wing: tapered, a little dihedral, accent tips and a stripe
def wing_mat(sp, c):
    a = abs(sp)
    if a > 1.05: return 'trim'
    if 0.4 < a < 0.46: return 'trim'
    return 'hull'
for s, tag in ((-1, 'L'), (1, 'R')):
    surface(f'wing_{tag}', 0.0, 1.25, -0.32, -0.22, 0.54, 0.34, -0.06, 0.07, 0.28, 0.6, 1.04, side=s, matfn=wing_mat, ctl=f'aileron_{tag}')
# tail: stabiliser + elevator halves, fin + rudder
TY, TZ = 0.6, 0.1
for s, tag in ((-1, 'L'), (1, 'R')):
    surface(f'stab_{tag}', 0.0, 0.52, TY, TY + 0.07, 0.34, 0.22, TZ, TZ + 0.02, 0.36, 0.07, 0.47, side=s, thick=0.1, n=10, ctl=f'elevator_{tag}', steps=8)
surface('fin', TZ - 0.04, TZ + 0.44, TY - 0.06, TY + 0.16, 0.44, 0.22, 0.0, 0.0, 0.36, TZ + 0.04, TZ + 0.39, vertical=True, thick=0.1, n=10, ctl='rudder', steps=8)

# ---------- engines: nacelles on the wing, spinners and three-blade props ----------
EX, EY, EZ = 0.62, -0.42, 0.02
for s, tag in ((-1, 'L'), (1, 'R')):
    lathe(f'nacelle_{tag}', [(EY - 0.02, 0.0), (EY, 0.085), (EY + 0.07, 0.125), (EY + 0.25, 0.135), (EY + 0.5, 0.105), (EY + 0.72, 0.05), (EY + 0.78, 0.0)],
          segs=18, matfn=lambda y, a: 'trim' if y < EY + 0.1 else 'hull', centre=lambda a, s=s: (s * EX, EZ))
    lathe(f'intake_{tag}', [(EY + 0.02, 0.0), (EY + 0.02, 0.05), (EY + 0.26, 0.05), (EY + 0.3, 0.0)], segs=10, mat='dark', squash=(1, 0.6),
          centre=lambda a, s=s: (s * EX, EZ - 0.115))
    # prop: spinner + blades, pivot on the shaft
    hub = (s * EX, EY - 0.03, EZ)
    sp = lathe(f'spin_{tag}', [(EY - 0.13, 0.0), (EY - 0.11, 0.035), (EY - 0.06, 0.06), (EY - 0.01, 0.07), (EY + 0.0, 0.0)], segs=14, mat='trim',
               centre=lambda a, s=s: (s * EX, EZ))
    blades = [sp]
    for b in range(3):
        ang = b * math.tau / 3
        verts, faces, mats = [], [], []
        N = 7
        for k in range(N):
            u = k / (N - 1)
            r = 0.05 + 0.25 * u
            w = 0.052 * math.sin(math.pi * (0.18 + 0.82 * u) ** 0.8) + 0.008
            tw = math.radians(34 - 20 * u)          # blade twist
            for dx, dy in ((-w, -0.008), (w, -0.008), (w, 0.008), (-w, 0.008)):
                px = dx * math.cos(tw) - 0; py = dy + dx * math.sin(tw)
                x = px * math.cos(ang) - r * math.sin(ang); z = px * math.sin(ang) + r * math.cos(ang)
                verts.append((hub[0] + x, hub[1] - 0.02 + py, hub[2] + z))
        for k in range(N - 1):
            for q in range(4):
                a, c = k * 4 + q, k * 4 + (q + 1) % 4
                faces.append((a, c, c + 4, a + 4)); mats.append('dark' if k < N - 2 else 'trim')
        faces.append((0, 1, 2, 3)); mats.append('dark'); faces.append(tuple(range((N - 1) * 4, N * 4))); mats.append('trim')
        blades.append(make(f'blade_{tag}{b}', verts, faces, mats))
    bpy.ops.object.select_all(action='DESELECT')
    for o in blades: o.select_set(True)
    bpy.context.view_layer.objects.active = sp
    bpy.ops.object.join()
    pr = bpy.context.view_layer.objects.active; pr.name = f'prop_{tag}'
    bpy.context.scene.cursor.location = hub
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')

# ---------- floats and struts: it lands on the sea ----------
FX_, FZ = 0.44, -0.44
def strut(name, a, b, r=0.02):
    a, b = Vector(a), Vector(b); d = (b - a); L = d.length
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=r, depth=L, location=(a + b) / 2)
    o = bpy.context.view_layer.objects.active; o.name = name
    o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    o.scale = (1.8, 0.7, 1)                     # flattened like a real strut
    o.data.materials.append(MATS['hull'])
    for p in o.data.polygons: p.use_smooth = True
    return o
for s, tag in ((-1, 'L'), (1, 'R')):
    lathe(f'float_{tag}', [(-0.74, 0.0), (-0.7, 0.045), (-0.56, 0.09), (-0.28, 0.108), (0.08, 0.1), (0.34, 0.075), (0.52, 0.04), (0.6, 0.0)],
          segs=16, squash=(0.9, 0.85), matfn=lambda y, a: 'trim' if math.sin(a) < -0.25 else 'hull', centre=lambda a, s=s: (s * FX_, FZ))
    strut(f'strutA_{tag}', (s * FX_, -0.42, FZ + 0.08), (s * 0.5, -0.2, -0.07))
    strut(f'strutB_{tag}', (s * FX_, 0.05, FZ + 0.08), (s * 0.5, 0.05, -0.07))
    strut(f'strutC_{tag}', (s * FX_, -0.42, FZ + 0.08), (s * 0.18, -0.3, -0.22), r=0.015)
strut('spreader', (-FX_, -0.2, FZ + 0.03), (FX_, -0.2, FZ + 0.03), r=0.014)
# antenna and a pitot on the left wing
strut('antenna', (0, 0.42, 0.26), (0, 0.5, 0.46), r=0.008)
strut('pitot', (-0.95, -0.22, 0.035), (-0.95, -0.4, 0.035), r=0.01)

# a little roundness everywhere it helps
for o in bpy.data.objects:
    if o.type != 'MESH': continue
    if o.name.startswith(('fuselage', 'canopy', 'nacelle', 'float', 'pilot', 'spin')):
        m = o.modifiers.new('sub', 'SUBSURF'); m.levels = 1; m.render_levels = 1

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True, export_materials='EXPORT',
                          export_normals=True, export_texcoords=False, export_colors=False, export_animations=False)
tris = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH')
print('WROTE', OUT, 'objects', len(bpy.data.objects), 'faces(pre-modifier)', tris)

if PREVIEW:
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'MATERIAL'
    sc.display.shading.show_cavity = True; sc.display.shading.show_shadows = True
    sc.render.resolution_x, sc.render.resolution_y = 1400, 900
    sc.render.film_transparent = False
    w = bpy.data.worlds.new('w'); sc.world = w; w.color = (0.35, 0.6, 0.9)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.lens = 50
    tgt = bpy.data.objects.new('tgt', None); sc.collection.objects.link(tgt); tgt.location = (0, 0, -0.1)
    c = cam.constraints.new('TRACK_TO'); c.target = tgt
    for name, pos in (('a', (2.6, -3.2, 1.7)), ('b', (-2.4, 3.4, 1.9)), ('c', (0.01, -0.2, 5.2)), ('d', (4.2, 0.3, -0.6))):
        cam.location = pos
        sc.render.filepath = os.path.join(HERE, f'plane-preview-{name}.png')
        bpy.ops.render.render(write_still=True)
