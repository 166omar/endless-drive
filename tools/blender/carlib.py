"""Shared helpers for building game-ready car models in Blender (run headless).

Coordinates (Blender): +X = the car's LEFT, -Y = nose (glTF +Z after export), +Z = up.
`s` is the distance from the nose in metres; blender y = s - L/2.

Pipeline: body = lofted cage from profile tables (build_body) -> wheel-arch cut (cut_arches)
-> surface "decals" projected onto the body by ray casting (decal / ribbon: lamps, glass, vents,
cut lines) -> separate parts (wheels, mirrors, wing, exhaust) -> export_glb.
Never name an object or mesh with: logo badge emblem brand trim (matches "rim") unless meant.
"""
import bpy, bmesh, math, bisect, sys, os
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

# ---------------------------------------------------------------- scene / materials
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)

_mats = {}
def mat(name, color=(0.5, 0.5, 0.5), metal=0.0, rough=0.5, alpha=1.0, emit=None, emit_k=0.0, clearcoat=0.0):
    if name in _mats and _mats[name].name in bpy.data.materials:
        return _mats[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        try: m.blend_method = 'BLEND'
        except Exception: pass
    if emit is not None:
        for k in ('Emission Color', 'Emission'):
            if k in b.inputs: b.inputs[k].default_value = (*emit, 1); break
        if 'Emission Strength' in b.inputs: b.inputs['Emission Strength'].default_value = emit_k
    if clearcoat:
        for k in ('Coat Weight', 'Clearcoat'):
            if k in b.inputs: b.inputs[k].default_value = clearcoat; break
    _mats[name] = m
    return m

def std_materials(paint=(0.62, 0.02, 0.04)):
    mat('CarPaint', paint, metal=0.55, rough=0.28, clearcoat=1.0)
    mat('Glass', (0.02, 0.03, 0.04), metal=0.0, rough=0.05, alpha=0.82)
    mat('Trim', (0.015, 0.015, 0.017), metal=0.0, rough=0.55)
    mat('Chrome', (0.8, 0.8, 0.82), metal=1.0, rough=0.12)
    mat('LampWhite', (0.9, 0.93, 1.0), metal=0.0, rough=0.1, emit=(0.8, 0.88, 1.0), emit_k=0.6)
    mat('LampRed', (0.5, 0.0, 0.0), metal=0.0, rough=0.15, emit=(1.0, 0.04, 0.02), emit_k=2.0)
    mat('LampAmber', (0.8, 0.35, 0.0), metal=0.0, rough=0.2, emit=(1.0, 0.45, 0.05), emit_k=0.8)
    mat('Tyre', (0.02, 0.02, 0.02), metal=0.0, rough=0.85)
    mat('Rim', (0.55, 0.56, 0.58), metal=1.0, rough=0.25)
    mat('Interior', (0.03, 0.03, 0.035), metal=0.0, rough=0.7)
    mat('Metal', (0.25, 0.25, 0.27), metal=0.9, rough=0.4)
    mat('BrakeRed', (0.7, 0.02, 0.02), metal=0.2, rough=0.4)

def new_obj(name, me, mats=()):
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    for m in mats:
        me.materials.append(m if not isinstance(m, str) else _mats[m])
    return o

def mat_index(o, name):
    for i, s in enumerate(o.material_slots):
        if s.material and s.material.name == name:
            return i
    o.data.materials.append(_mats[name])
    return len(o.data.materials) - 1

def smooth(o, angle=38):
    bpy.context.view_layer.objects.active = o
    for x in bpy.context.selected_objects: x.select_set(False)
    o.select_set(True)
    bpy.ops.object.shade_smooth()
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
    except Exception:
        try: o.data.use_auto_smooth = True; o.data.auto_smooth_angle = math.radians(angle)
        except Exception: pass

# ---------------------------------------------------------------- profile tables
def pchip(pts):
    """Monotone cubic through [(x, y), ...]; returns f(x). Smooth, never overshoots."""
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    n = len(xs)
    h = [xs[i + 1] - xs[i] for i in range(n - 1)]
    d = [(ys[i + 1] - ys[i]) / h[i] for i in range(n - 1)]
    if n == 2: m = [d[0], d[0]]
    else:
        m = [0.0] * n
        for i in range(1, n - 1):
            if d[i - 1] * d[i] > 0:
                w1 = 2 * h[i] + h[i - 1]; w2 = h[i] + 2 * h[i - 1]
                m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
        def end(h0, h1, d0, d1):
            v = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1)
            if v * d0 <= 0: return 0.0
            if d0 * d1 <= 0 and abs(v) > 3 * abs(d0): return 3 * d0
            return v
        m[0] = end(h[0], h[1], d[0], d[1]); m[-1] = end(h[-1], h[-2], d[-1], d[-2])
    def f(x):
        if x <= xs[0]: return ys[0]
        if x >= xs[-1]: return ys[-1]
        i = bisect.bisect_right(xs, x) - 1
        t = (x - xs[i]) / h[i]
        t2 = t * t; t3 = t2 * t
        return ((2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i]
                + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1])
    return f

# ---------------------------------------------------------------- body loft
def _ring(zb, zt, zte, w, wt, zbl, wbl, fw, a1=0.12, b1=0.10, a2=0.14, b2=0.08, bowl=0.0):
    """Right half of a cross-section, bottom centre -> top centre, list of (x, z)."""
    zmw = zb + fw * (zte - zb)
    zmw = max(zb + 0.02, min(zmw, zbl - 0.01 if zbl - 0.01 > zb + 0.02 else zmw))
    a1 = min(a1, 0.3 * w); b1 = min(b1, 0.6 * (zmw - zb))
    a2 = min(a2, 0.4 * wt); b2 = min(b2, 0.45 * max(zte - zbl, 0.001))
    pts = [(0.0, zb), (0.5 * (w - a1), zb)]
    for i in range(6):                       # lower corner (rocker)
        th = -math.pi / 2 + i * (math.pi / 2) / 5
        pts.append((w - a1 + a1 * math.cos(th), zb + b1 + b1 * math.sin(th)))
    if zmw > zb + b1 + 1e-4: pts.append((w, zmw))
    for t in (1 / 3, 2 / 3):                 # belly -> belt
        pts.append((w + (wbl - w) * t + bowl * math.sin(math.pi * t), zmw + (zbl - zmw) * t))
    pts.append((wbl, zbl))
    sx, sz = wt, zte - b2
    for t in (1 / 3, 2 / 3):                 # belt -> top corner
        pts.append((wbl + (sx - wbl) * t, zbl + (sz - zbl) * t))
    for i in range(6):                       # upper corner
        th = i * (math.pi / 2) / 5
        pts.append((wt - a2 + a2 * math.cos(th), zte - b2 + b2 * math.sin(th)))
    xs = wt - a2
    for k in range(1, 5):                    # crown to centre
        x = xs * (1 - k / 4)
        pts.append((x, zte + (zt - zte) * (1 - (x / xs) ** 2 if xs > 1e-6 else 1)))
    return pts

def build_body(name, L, T, ds=0.03, e_front=0.30, e_rear=0.20, p_front=2.4, p_rear=3.0,
               s0=None, extra_stations=()):
    """T: dict of profile functions of s (use pchip): zb, zt, zte, w, wt, zbl, wbl, fw (+ optional bowl).
    Returns the body object (one CarPaint slot + Trim)."""
    n = int(L / ds)
    ss = sorted(set([i * L / n for i in range(n + 1)] + list(extra_stations)))
    bm = bmesh.new()
    rings = []
    for s in ss:
        v = {k: f(s) for k, f in T.items()}
        zc = 0.5 * (v['zb'] + v['zt'])
        r = 1.0
        if s < e_front: r = (1 - (1 - s / e_front) ** p_front) ** (1 / p_front)
        if L - s < e_rear: r = min(r, (1 - (1 - (L - s) / e_rear) ** p_rear) ** (1 / p_rear))
        r = max(r, 0.035)
        rw = r ** 0.85
        sc = lambda z: zc + (z - zc) * r
        half = _ring(sc(v['zb']), sc(v['zt']), sc(v['zte']), v['w'] * rw, v['wt'] * rw,
                     sc(v['zbl']), v['wbl'] * rw, v['fw'], a1=0.12 * r, b1=0.10 * r, a2=0.14 * r, b2=0.08 * r,
                     bowl=v.get('bowl', 0.0) * r)
        y = s - L / 2
        verts = [bm.verts.new((x, y, z)) for (x, z) in half]
        left = [bm.verts.new((-x, y, z)) for (x, z) in half[1:-1]]
        rings.append(verts + left[::-1])
    m = len(rings[0])
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        for j in range(m):
            k = (j + 1) % m
            try: bm.faces.new((a[j], a[k], b[k], b[j]))
            except ValueError: pass
    try: bm.faces.new(rings[0])
    except ValueError: pass
    try: bm.faces.new(rings[-1][::-1])
    except ValueError: pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    o = new_obj(name, me, ['CarPaint', 'Trim'])
    return o

def mark_underside(o, zmax_fn=None, ny=-0.55):
    """Faces looking down become Trim (dark floor)."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    ti = mat_index(o, 'Trim')
    for f in bm.faces:
        if f.normal.z < ny: f.material_index = ti
    bm.to_mesh(o.data); bm.free()

def bvh_of(o):
    dg = bpy.context.evaluated_depsgraph_get()
    bm = bmesh.new(); bm.from_mesh(o.evaluated_get(dg).to_mesh() if False else o.data)
    bm.transform(o.matrix_world)
    t = BVHTree.FromBMesh(bm); bm.free()
    return t

# ---------------------------------------------------------------- wheel arches
def cut_arches(o, wheels, extra_in=0.18):
    """wheels: list of dict(x, y, z, R (arch radius), w (tyre width)). Cuts an arch drum for each,
    open to the outside and bottom, and paints the drum faces Trim (dark wheel well)."""
    ti = mat_index(o, 'Trim')
    for i, wh in enumerate(wheels):
        sx = 1 if wh['x'] > 0 else -1
        inner = wh['w'] / 2 + extra_in            # drum reaches this far inboard of the wheel centre
        outer = 0.45                              # and well beyond the body side
        depth = inner + outer
        bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=wh['R'], depth=depth,
                                            rotation=(0, math.pi / 2, 0),
                                            location=(wh['x'] + sx * (outer - inner) / 2, wh['y'], wh['z']))
        c = bpy.context.active_object
        # stretch down to the ground so the arch is open underneath
        bpy.ops.mesh.primitive_cube_add(size=1, location=(c.location.x, wh['y'], wh['z'] - 0.35))
        cb = bpy.context.active_object
        cb.scale = (depth, 2 * wh['R'], 0.7)
        cb.name = 'cutbox'
        mod = o.modifiers.new('arch', 'BOOLEAN'); mod.operation = 'DIFFERENCE'; mod.object = c; mod.solver = 'EXACT'
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier='arch')
        mod = o.modifiers.new('arch2', 'BOOLEAN'); mod.operation = 'DIFFERENCE'; mod.object = cb; mod.solver = 'EXACT'
        bpy.ops.object.modifier_apply(modifier='arch2')
        bpy.data.objects.remove(c); bpy.data.objects.remove(cb)
    # paint the drum interiors dark: faces whose vertices all lie within the drum radius
    bm = bmesh.new(); bm.from_mesh(o.data)
    for f in bm.faces:
        for wh in wheels:
            sx = 1 if wh['x'] > 0 else -1
            ok = True
            for v in f.verts:
                d = math.hypot(v.co.y - wh['y'], v.co.z - wh['z'])
                if d > wh['R'] * 1.03 or (v.co.x * sx) < abs(wh['x']) - wh['w'] / 2 - 0.45 or (v.co.x * sx) > abs(wh['x']) + 0.3:
                    ok = False; break
            if ok: f.material_index = ti; break
    bm.to_mesh(o.data); bm.free()

# ---------------------------------------------------------------- surface decals
def _cast(bvh, mode, u, v, side=1):
    if mode == 'front': org, dr = Vector((u, -20, v)), Vector((0, 1, 0))
    elif mode == 'rear': org, dr = Vector((u, 20, v)), Vector((0, -1, 0))
    elif mode == 'side': org, dr = Vector((side * 20, u, v)), Vector((-side, 0, 0))
    elif mode == 'top': org, dr = Vector((u, v, 20)), Vector((0, 0, -1))
    elif mode == 'bottom': org, dr = Vector((u, v, -20)), Vector((0, 0, 1))
    else: raise ValueError(mode)
    loc, nor, idx, dist = bvh.ray_cast(org, dr)
    return loc, nor

def resample(poly, step=0.03):
    out = []
    N = len(poly)
    for i in range(N):
        a, b = poly[i], poly[(i + 1) % N]
        n = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / step))
        for k in range(n):
            out.append((a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n))
    return out

def _poly_rings(poly, K):
    cx = sum(p[0] for p in poly) / len(poly); cy = sum(p[1] for p in poly) / len(poly)
    return (cx, cy), [[(cx + (p[0] - cx) * k / K, cy + (p[1] - cy) * k / K) for p in poly] for k in range(1, K + 1)]

def smooth_poly(pts, n=8):
    """Closed Catmull-Rom subdivision of a coarse outline -> smooth outline."""
    out = []
    N = len(pts)
    for i in range(N):
        p0, p1, p2, p3 = pts[(i - 1) % N], pts[i], pts[(i + 1) % N], pts[(i + 2) % N]
        for k in range(n):
            t = k / n
            out.append(tuple(0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t
                                    + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t ** 3) for j in range(2)))
    return out

def decal(body_bvh, name, material, outline, mode, offset=0.008, depth=0.012, mirror=False, side=1, K=5, smooth_n=0):
    """Star-shaped outline (list of (u, v)) projected onto the body along `mode`. For 'side' u=y,v=z and
    `mirror` repeats it on the other flank; for front/rear/top u=x, `mirror` repeats it at -x.
    A thin raised plate with a short skirt, so it reads as an inset lens or panel."""
    poly = smooth_poly(outline, smooth_n) if smooth_n else outline
    poly = resample(poly, 0.03)
    cx0 = sum(p[0] for p in poly) / len(poly); cy0 = sum(p[1] for p in poly) / len(poly)
    K = max(2, int(max(math.hypot(p[0] - cx0, p[1] - cy0) for p in poly) / 0.03))
    objs = []
    variants = [(1, False)] + ([(-1, True)] if mirror else [])
    for sgn, flipped in variants:
        bm = bmesh.new()
        p2 = [((-u if (flipped and mode != 'side') else u), v) for (u, v) in poly]
        cside = side * (sgn if mode == 'side' else 1)
        cen, rings = _poly_rings(p2, K)
        vmap = {}
        def pt(u, v, off):
            loc, nor = _cast(body_bvh, mode, u, v, cside)
            if loc is None: return None
            return bm.verts.new(loc + nor * off), nor
        c = pt(cen[0], cen[1], offset)
        if c is None: bm.free(); continue
        grid = []
        for r in rings:
            row = [pt(u, v, offset) for (u, v) in r]
            grid.append(row)
        N = len(poly)
        def F(*vs):
            if any(v is None for v in vs): return
            vv = [v[0] for v in vs]
            try:
                f = bm.faces.new(vv)
            except ValueError: return
            nn = sum((v[1] for v in vs), Vector()) / len(vs)
            if f.normal.dot(nn) < 0: f.normal_flip()
        for j in range(N):
            F(c, grid[0][j], grid[0][(j + 1) % N]) if True else None
        for k in range(len(rings) - 1):
            for j in range(N):
                F(grid[k][j], grid[k + 1][j], grid[k + 1][(j + 1) % N], grid[k][(j + 1) % N])
        # skirt
        last = grid[-1]
        lower = [pt(u, v, offset - depth) for (u, v) in rings[-1]]
        for j in range(N):
            F(last[j], lower[j], lower[(j + 1) % N], last[(j + 1) % N])
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        o = new_obj(name + ('_l' if flipped else ''), me, [material])
        objs.append(o)
    return objs

def resample_open(pts, step):
    out = []
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        n = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / step))
        for k in range(n): out.append((a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n))
    out.append(pts[-1])
    return out

def ribbon(body_bvh, name, material, path, mode, width=0.006, offset=0.004, mirror=False, side=1, closed=False):
    """Thin strip following a 2D path projected on the body (panel gaps, window frames, trim lines)."""
    objs = []
    for sgn, flipped in [(1, False)] + ([(-1, True)] if mirror else []):
        bm = bmesh.new()
        pts = [((-u if (flipped and mode != 'side') else u), v) for (u, v) in path]
        cside = side * (sgn if mode == 'side' else 1)
        pts = resample_open(pts, 0.03)
        N = len(pts)
        left, right = [], []
        for i, (u, v) in enumerate(pts):
            a = pts[(i - 1) % N] if (closed or i > 0) else pts[i]
            b = pts[(i + 1) % N] if (closed or i < N - 1) else pts[i]
            tx, ty = b[0] - a[0], b[1] - a[1]
            ln = math.hypot(tx, ty) or 1
            nx, ny = -ty / ln, tx / ln
            hw = width / 2
            for lst, sg in ((left, 1), (right, -1)):
                loc, nor = _cast(body_bvh, mode, u + nx * hw * sg, v + ny * hw * sg, cside)
                lst.append((bm.verts.new(loc + nor * offset), nor) if loc is not None else None)
        rng = range(N) if closed else range(N - 1)
        for i in rng:
            j = (i + 1) % N
            q = [left[i], left[j], right[j], right[i]]
            if any(x is None for x in q): continue
            try: f = bm.faces.new([x[0] for x in q])
            except ValueError: continue
            nn = sum((x[1] for x in q), Vector()) / 4
            if f.normal.dot(nn) < 0: f.normal_flip()
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        objs.append(new_obj(name + ('_l' if flipped else ''), me, [material]))
    return objs

# ---------------------------------------------------------------- primitive parts
def prism_x(name, material, poly_yz, x0, x1, bevel=0.0):
    """Extrude a (y, z) polygon along X from x0 to x1."""
    bm = bmesh.new()
    a = [bm.verts.new((x0, y, z)) for (y, z) in poly_yz]
    b = [bm.verts.new((x1, y, z)) for (y, z) in poly_yz]
    try: bm.faces.new(a)
    except ValueError: pass
    try: bm.faces.new(b[::-1])
    except ValueError: pass
    N = len(a)
    for i in range(N):
        j = (i + 1) % N
        bm.faces.new((a[i], b[i], b[j], a[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = new_obj(name, me, [material])
    if bevel: bevel_obj(o, bevel)
    return o

def prism_z(name, material, poly_xy, z0, z1, bevel=0.0):
    bm = bmesh.new()
    a = [bm.verts.new((x, y, z0)) for (x, y) in poly_xy]
    b = [bm.verts.new((x, y, z1)) for (x, y) in poly_xy]
    try: bm.faces.new(a)
    except ValueError: pass
    try: bm.faces.new(b[::-1])
    except ValueError: pass
    N = len(a)
    for i in range(N):
        j = (i + 1) % N
        bm.faces.new((a[i], b[i], b[j], a[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = new_obj(name, me, [material])
    if bevel: bevel_obj(o, bevel)
    return o

def box(name, material, center, size, bevel=0.0, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=center, rotation=rot)
    o = bpy.context.active_object
    o.scale = size
    bpy.ops.object.transform_apply(scale=True, rotation=False)
    o.name = name; o.data.name = name
    o.data.materials.append(_mats[material] if isinstance(material, str) else material)
    if bevel: bevel_obj(o, bevel)
    return o

def cyl(name, material, center, radius, depth, axis='y', verts=32, rot=None):
    rotv = {'x': (0, math.pi / 2, 0), 'y': (math.pi / 2, 0, 0), 'z': (0, 0, 0)}[axis]
    if rot: rotv = rot
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=center, rotation=rotv)
    o = bpy.context.active_object
    o.name = name; o.data.name = name
    o.data.materials.append(_mats[material] if isinstance(material, str) else material)
    return o

def bevel_obj(o, w, seg=2):
    bpy.context.view_layer.objects.active = o
    m = o.modifiers.new('bv', 'BEVEL'); m.width = w; m.segments = seg; m.limit_method = 'ANGLE'
    bpy.ops.object.modifier_apply(modifier='bv')

def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name; o.data.name = name
    return o

def set_origin(o, point):
    me = o.data
    me.transform(Matrix.Translation(-Vector(point)))
    o.location = point

# ---------------------------------------------------------------- wheels
def lathe(name, profile, material, segs=56, axis_x=True):
    """Revolve [(x, r), ...] about the X axis. Open profile ends are fine."""
    bm = bmesh.new()
    rings = []
    for (x, r) in profile:
        rings.append([bm.verts.new((x, r * math.cos(2 * math.pi * i / segs), r * math.sin(2 * math.pi * i / segs))) for i in range(segs)])
    for k in range(len(rings) - 1):
        for i in range(segs):
            j = (i + 1) % segs
            try: bm.faces.new((rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]))
            except ValueError: pass
    # close if first/last r == 0 handled by caller
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    return new_obj(name, me, [material])

def make_wheel(name, R, width, rim_r, rim_w, spokes=5, twin=True, spoke_w=0.028, dish=0.04,
               hub_r=0.05, centerlock=False, rim_mat='Rim', outward=1, lip=0.012, mesh_style=False):
    """One wheel (tyre + rim) centred on the origin, outer face toward +X (outward=1) or -X (outward=-1).
    Returns a single object with Tyre and Rim materials."""
    hw = width / 2
    sw = (R - rim_r)                       # sidewall height
    # tyre profile, inner bead -> inner shoulder -> tread -> outer shoulder -> outer bead
    prof = [(-hw * 0.78, rim_r), (-hw * 0.92, rim_r + sw * 0.25), (-hw, rim_r + sw * 0.55)]
    for a in range(0, 6):
        th = math.pi / 2 * a / 5
        prof.append((-hw * 0.84 + hw * 0.84 * (1 - math.cos(th)) * 0 + (-hw + hw * 0.16 * 0) * 0, 0))
    prof = [(-hw * 0.78, rim_r), (-hw * 0.93, rim_r + sw * 0.22), (-hw * 0.99, rim_r + sw * 0.55)]
    rs = sw * 0.38
    cxs = -hw * 0.80
    for a in range(1, 6):                  # shoulder radius -> tread
        th = math.pi / 2 * a / 5
        prof.append((-hw * 0.99 + (cxs + hw * 0.99) * (1 - math.cos(th)) , R - rs + rs * math.sin(th)))
    prof += [(-hw * 0.35, R), (0, R * 1.0003), (hw * 0.35, R)]
    prof += [(-x, r) for (x, r) in prof[:-3][::-1]][0:0]
    left = [(x, r) for (x, r) in prof if x < -1e-9]
    full = left + [(0, R)] + [(-x, r) for (x, r) in left[::-1]]
    # build in -X..+X then flip if needed
    t = lathe(name + '_tyre', full, 'Tyre', segs=64)
    parts = [t]
    # rim barrel and lip
    bar = [(-rim_w / 2, rim_r + lip), (-rim_w / 2 + 0.006, rim_r - 0.004), (rim_w / 2 - 0.006, rim_r - 0.004), (rim_w / 2, rim_r + lip)]
    b = lathe(name + '_barrel', bar, rim_mat, segs=64)
    parts.append(b)
    # face: dished disc ring (dark gaps are formed by leaving spokes only; back plate is dark Trim-like Tyre)
    fx = rim_w / 2 - dish                  # x of the face plane (toward outside)
    back = lathe(name + '_back', [(fx - 0.03, hub_r), (fx - 0.03, rim_r - 0.002)], 'Tyre', segs=64)
    parts.append(back)
    # spokes: tapered bars radiating from the hub
    bm = bmesh.new()
    n = spokes
    def spoke(ang, tw=spoke_w, off=0.0):
        r0, r1 = hub_r * 0.8, rim_r - 0.005
        c, s = math.cos(ang), math.sin(ang)
        px, pz = -s, c                     # perpendicular in the YZ plane
        d0, d1 = rim_w * 0.30, rim_w * 0.10   # thickness along x at hub / at rim (taper)
        x0 = fx - 0.02
        vs = []
        for (r, wd, th) in ((r0, tw * 1.2, d0), (r1, tw * 0.85, d1)):
            for (sg, xo) in ((-1, 0), (1, 0)):
                for xx in (x0 + 0.0, x0 + th):
                    vs.append(bm.verts.new((xx, r * c + sg * wd / 2 * px + off * px, r * s + sg * wd / 2 * pz + off * pz)))
        # vs index: r-major: [r0:(-,x0),(-,x1),(+,x0),(+,x1)] [r1: ...]
        q = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        for f in q:
            try: bm.faces.new([vs[i] for i in f])
            except ValueError: pass
    for i in range(n):
        a = 2 * math.pi * i / n
        if twin:
            spoke(a, spoke_w * 0.62, spoke_w * 0.62 * 1.1)
            spoke(a, spoke_w * 0.62, -spoke_w * 0.62 * 1.1)
        else:
            spoke(a)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name + '_spk'); bm.to_mesh(me); bm.free()
    parts.append(new_obj(name + '_spk', me, [rim_mat]))
    # hub cap / centre lock
    hub = lathe(name + '_hub', [(fx - 0.03, 0.0001), (fx - 0.03, hub_r * 1.1), (fx + 0.012, hub_r * 1.0), (fx + 0.02, hub_r * 0.7), (fx + 0.022, 0.0001)],
                'Chrome' if centerlock else rim_mat, segs=40)
    parts.append(hub)
    # lip ring on the face edge for a clean rim edge
    lp = lathe(name + '_lip', [(rim_w / 2 - 0.01, rim_r - 0.002), (rim_w / 2 - 0.004, rim_r + lip * 1.2), (rim_w / 2 + 0.002, rim_r + lip * 0.6)], rim_mat, segs=64)
    parts.append(lp)
    o = join(parts, name)
    if outward < 0:
        o.scale.x = -1
        bpy.ops.object.transform_apply(scale=True)
        bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.reverse_faces(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()
    smooth(o, 50)
    return o

def make_disc(name, rim_r, rw, outward=1, caliper=True, pos=(0, 0, 0)):
    R = rim_r * 0.92
    x = pos[0]
    prof = [(-0.016, R * 0.38), (-0.016, R * 0.5), (-0.008, R * 0.52), (-0.008, R), (0.008, R), (0.008, R * 0.52), (0.016, R * 0.5), (0.016, R * 0.38)]
    prof = [(-0.012, R * 0.42), (-0.012, R), (0.012, R), (0.012, R * 0.42)]
    d = lathe(name, prof, 'Metal', segs=48)
    return d

# ---------------------------------------------------------------- export + preview
def export_glb(path, objs=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.data.objects:
        if o.type == 'MESH': o.select_set(True)
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
              export_image_format='NONE', export_materials='EXPORT', export_cameras=False, export_lights=False)
    try:
        bpy.ops.export_scene.gltf(export_draco_mesh_compression_enable=False, **kw)
    except TypeError:
        bpy.ops.export_scene.gltf(**kw)

def tri_count():
    dg = bpy.context.evaluated_depsgraph_get()
    n = 0
    for o in bpy.data.objects:
        if o.type == 'MESH':
            me = o.evaluated_get(dg).to_mesh()
            n += sum(len(p.vertices) - 2 for p in me.polygons)
    return n

def render_views(outdir, prefix, L, views=None, only=None, res=(800, 450), samples=10, ground=True, engine='CYCLES'):
    os.makedirs(outdir, exist_ok=True)
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.image_settings.file_format = 'PNG'
    if engine == 'CYCLES':
        sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.device = 'CPU'
        try: sc.cycles.use_denoising = False
        except Exception: pass
    else:
        sc.render.engine = engine
    w = bpy.data.worlds.new('w'); w.use_nodes = True
    bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.55, 0.62, 0.72, 1); bg.inputs[1].default_value = 1.0
    sc.world = w
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0))
        g = bpy.context.active_object; g.name = 'pv_ground'
        gm = bpy.data.materials.new('pvg'); gm.diffuse_color = (0.25, 0.25, 0.27, 1)
        gm.use_nodes = True; gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.28, 0.28, 0.3, 1)
        gm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.8
        g.data.materials.append(gm)
    bpy.ops.object.light_add(type='SUN', location=(5, -5, 10))
    sun = bpy.context.active_object; sun.data.energy = 3.5; sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(-35))
    bpy.ops.object.light_add(type='SUN', location=(-5, 5, 10))
    s2 = bpy.context.active_object; s2.data.energy = 1.2; s2.rotation_euler = (math.radians(60), 0, math.radians(140))
    bpy.ops.object.camera_add()
    cam = bpy.context.active_object; sc.camera = cam
    views = views or {
        'front34': ((-0.95, -1.15, 0.30), 0.0, 55),
        'rear34': ((0.95, 1.2, 0.34), 0.0, 55),
        'side': ((1.0, 0.0, 0.1), 0.0, 60),
        'top': ((0.0, -0.001, 1.0), 0.0, 55),
        'rwheel': ((1.0, 0.2, 0.1), (0.8, 1.4, 0.35), 50, 3.0),
        'fwheel': ((1.0, -0.3, 0.1), (0.8, -1.27, 0.35), 50, 3.0),
        'front': ((0.0, -1.0, 0.1), 0.0, 60),
        'rear': ((0.0, 1.0, 0.1), 0.0, 60),
    }
    for nm, vv in views.items():
        dirv, tg, lens = vv[:3]
        if only and nm not in only: continue
        d = Vector(dirv).normalized()
        dist = L * (1.9 if nm in ('front', 'rear') else 1.9) * (lens / 50)
        tgt = Vector(tg) if tg else Vector((0, 0, 0.55))
        if len(vv) > 3: dist = vv[3]
        cam.location = tgt + d * dist
        direction = tgt - cam.location
        cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
        cam.data.lens = lens
        sc.render.filepath = os.path.join(outdir, f'{prefix}_{nm}.png')
        bpy.ops.render.render(write_still=True)
