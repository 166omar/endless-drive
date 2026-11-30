"""Ferrari LaFerrari (h08). Run: blender -b -P h08.py -- [--preview DIR] [--out models/h08.glb]
Real car: L 4.702 W 1.992 H 1.116 wheelbase 2.650 m. No badges are modelled."""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from carlib import *
import carlib
_mats = carlib._mats

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default

L, W, H, WB, FO = 4.70, 1.99, 1.116, 2.65, 1.08
HW = W / 2
Y = lambda s: s - L / 2          # nose-relative distance -> blender y

reset()
std_materials(paint=(0.62, 0.02, 0.04))

T = {
    'zb':  pchip([(0, 0.10), (0.4, 0.10), (1.0, 0.12), (3.5, 0.13), (4.1, 0.15), (4.7, 0.34)]),
    'zt':  pchip([(0, 0.40), (0.25, 0.50), (0.8, 0.60), (1.25, 0.66), (1.5, 0.72), (1.75, 0.88), (2.0, 1.03), (2.25, 1.116),
                  (2.6, 1.10), (2.95, 1.01), (3.3, 0.93), (3.8, 0.90), (4.3, 0.86), (4.7, 0.80)]),
    'zte': pchip([(0, 0.46), (0.5, 0.62), (1.0, 0.76), (1.3, 0.79), (1.55, 0.80), (1.9, 0.95), (2.25, 1.04), (2.75, 1.00),
                  (3.1, 0.97), (3.5, 0.98), (3.9, 0.95), (4.3, 0.88), (4.7, 0.80)]),
    'w':   pchip([(0, 0.55), (0.5, 0.90), (1.0, 0.975), (1.5, 0.99), (3.0, 0.995), (3.6, 0.995), (4.1, 0.96), (4.5, 0.90), (4.7, 0.84)]),
    'wt':  pchip([(0, 0.45), (0.5, 0.72), (1.0, 0.80), (1.5, 0.80), (1.9, 0.72), (2.25, 0.64), (2.7, 0.62), (3.0, 0.72),
                  (3.4, 0.86), (4.0, 0.84), (4.7, 0.70)]),
    'zbl': pchip([(0, 0.44), (0.5, 0.58), (1.0, 0.72), (1.5, 0.74), (1.8, 0.77), (2.5, 0.80), (3.0, 0.85), (3.4, 0.91),
                  (3.9, 0.90), (4.3, 0.83), (4.7, 0.76)]),
    'wbl': pchip([(0, 0.50), (0.5, 0.86), (1.0, 0.95), (2.0, 0.97), (3.0, 0.98), (4.0, 0.94), (4.7, 0.82)]),
    'fw':  pchip([(0, 0.4), (4.7, 0.4)]),
}

body = build_body('car_body', L, T, ds=0.03, e_front=0.34, e_rear=0.18)
mark_underside(body)
fr = dict(y=Y(FO), z=0.321, R=0.365, w=0.265, x=0.85)
rr = dict(y=Y(FO + WB), z=0.3575, R=0.40, w=0.345, x=0.825)
cut_arches(body, [dict(fr, x=fr['x']), dict(fr, x=-fr['x']), dict(rr, x=rr['x']), dict(rr, x=-rr['x'])])
smooth(body, 40)
bvh = bvh_of(body)

# ------------------------------------------------------------------ glass (decals on the body)
G, TR, LW, LR = _mats['Glass'], _mats['Trim'], _mats['LampWhite'], _mats['LampRed']
# windscreen, plan view (x, y)
decal(bvh, 'glass_front', G, [(0.50, Y(1.70)), (0.60, Y(1.98)), (0.56, Y(2.22)), (-0.56, Y(2.22)), (-0.60, Y(1.98)), (-0.50, Y(1.70))],
      'top', offset=0.010, depth=0.02, mirror=False, K=6)
# side windows (y, z)
decal(bvh, 'glass_side', G, [(Y(1.92), 0.80), (Y(2.14), 1.00), (Y(2.62), 0.99), (Y(2.80), 0.88), (Y(2.80), 0.80)],
      'side', offset=0.010, depth=0.02, mirror=True, K=5)
# rear glass
decal(bvh, 'glass_rear', G, [(0.40, Y(2.72)), (0.44, Y(3.05)), (-0.44, Y(3.05)), (-0.40, Y(2.72))], 'top', offset=0.010, depth=0.02, K=5)

# ------------------------------------------------------------------ lamps, intakes, vents
decal(bvh, 'lamp_head', LW, [(0.50, 0.57), (0.82, 0.62), (0.86, 0.67), (0.60, 0.65)], 'front', offset=0.008, mirror=True, K=4)
decal(bvh, 'intake_front', TR, [(0.40, 0.18), (0.40, 0.30), (0.0, 0.32), (-0.40, 0.30), (-0.40, 0.18), (0.0, 0.17)], 'front', offset=0.004, K=4)
decal(bvh, 'intake_side_f', TR, [(0.55, 0.20), (0.82, 0.22), (0.83, 0.38), (0.60, 0.36)], 'front', offset=0.004, mirror=True, K=4)
decal(bvh, 'scoop_side', TR, [(Y(2.90), 0.36), (Y(3.22), 0.40), (Y(3.22), 0.64), (Y(2.98), 0.60)], 'side', offset=0.004, mirror=True, K=5)
decal(bvh, 'lamp_tail', LR, [(0.52, 0.70), (0.80, 0.72), (0.74, 0.80), (0.54, 0.78)], 'rear', offset=0.008, mirror=True, K=4)
ribbon(bvh, 'door_line', TR, [(Y(1.80), 0.22), (Y(1.84), 0.55), (Y(1.92), 0.80)], 'side', width=0.006, mirror=True)
ribbon(bvh, 'door_line_r', TR, [(Y(2.72), 0.22), (Y(2.76), 0.55), (Y(2.80), 0.80)], 'side', width=0.006, mirror=True)

# ------------------------------------------------------------------ wheels
def add_wheel(nm, spec, sgn, front):
    R, w, rim_r, rim_w = (0.321, 0.265, 0.2413, 0.22) if front else (0.3575, 0.345, 0.254, 0.30)
    o = make_wheel(nm, R, w, rim_r, rim_w, spokes=5, twin=True, spoke_w=0.032, dish=0.045, hub_r=0.045,
                   centerlock=True, outward=sgn)
    o.location = (sgn * spec['x'], spec['y'], spec['z'])
    return o
add_wheel('wheel_fl', fr, 1, True); add_wheel('wheel_fr', fr, -1, True)
add_wheel('wheel_rl', rr, 1, False); add_wheel('wheel_rr', rr, -1, False)


# ------------------------------------------------------------------ brakes
for nm, spec, sgn, front in (('fl', fr, 1, True), ('fr', fr, -1, True), ('rl', rr, 1, False), ('rr', rr, -1, False)):
    rim_r = 0.2413 if front else 0.254
    d = make_disc('disc_' + nm, rim_r, 0.2)
    d.location = (sgn * spec['x'] + sgn * 0.0, spec['y'], spec['z'])
    c = box('caliper_' + nm, 'BrakeRed', (sgn * spec['x'] + sgn * 0.0, spec['y'] - 0.0, spec['z'] + rim_r * 0.62), (0.07, 0.16, 0.09), bevel=0.012)

# ------------------------------------------------------------------ interior (visible through the tinted glass)
M = lambda n: _mats[n]
box('int_floor', 'Interior', (0, Y(2.3), 0.30), (1.1, 1.5, 0.05))
box('int_dash', 'Interior', (0, Y(1.85), 0.74), (1.1, 0.34, 0.14), bevel=0.03)
for sx in (1, -1):
    box('int_seat_%d' % sx, 'Interior', (sx * 0.32, Y(2.35), 0.42), (0.46, 0.50, 0.12), bevel=0.03)
    box('int_seatback_%d' % sx, 'Interior', (sx * 0.32, Y(2.60), 0.68), (0.46, 0.12, 0.52), bevel=0.04, rot=(math.radians(-12), 0, 0))
box('int_bulkhead', 'Interior', (0, Y(2.85), 0.65), (1.1, 0.05, 0.7))
box('int_wheel', 'Interior', (0.32, Y(1.98), 0.80), (0.36, 0.04, 0.36), bevel=0.012, rot=(math.radians(-70), 0, 0))

# ------------------------------------------------------------------ mirrors, splitter, exhaust, diffuser
for sx, nm in ((1, 'l'), (-1, 'r')):
    box('mirror_' + nm, 'CarPaint', (sx * 0.93, Y(1.98), 0.92), (0.15, 0.10, 0.07), bevel=0.025)
    box('mirror_stalk_' + nm, 'Trim', (sx * 0.86, Y(2.0), 0.86), (0.10, 0.04, 0.04), bevel=0.01)
prism_z('splitter', 'Trim', [(-0.86, Y(0.10)), (0.86, Y(0.10)), (0.95, Y(0.55)), (-0.95, Y(0.55))], 0.075, 0.105, bevel=0.01)
for sx in (1, -1):
    cyl('exhaust_pipe_%d' % sx, 'Metal', (sx * 0.17, Y(L) + 0.0, 0.44), 0.055, 0.14, axis='y')
    cyl('exhaust_hole_%d' % sx, 'Trim', (sx * 0.17, Y(L) + 0.075, 0.44), 0.040, 0.005, axis='y')
decal(bvh, 'diffuser', TR, [(0.75, 0.20), (0.75, 0.50), (-0.75, 0.50), (-0.75, 0.20)], 'rear', offset=0.004, K=5)
for i in range(-3, 4):
    box('diffuser_fin_%d' % i, 'Trim', (i * 0.2, Y(L) - 0.05, 0.19), (0.015, 0.20, 0.10))

print('TRIS', tri_count())
if arg('--preview'):
    render_views(arg('--preview'), 'h08', L, only=(arg('--views') or 'front34,rear34,side,top').split(','))
if arg('--out'):
    export_glb(arg('--out'))
