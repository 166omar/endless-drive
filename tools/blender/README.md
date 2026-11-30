# Building car models in Blender (headless)

Blender 5.x portable: `C:\Users\user\Tools\blender-5.3.0-windows-x64\blender.exe`.

Rebuild a car (about 2 minutes) and export it into the game:

    blender.exe -b -P h08.py -- --out C:/Users/user/endless-drive/models/h08.glb

Preview renders (Cycles, ~40 s per view, 800x450) into a scratch folder:

    blender.exe -b -P h08.py -- --preview C:/Temp/pv --views front34,rear34,side,top,front,rwheel

Then make sure `models/index.json` has `"h08": { "file": "h08.glb", "flip": false, "repaint": true }`.

## Files
- `carlib.py` shared library: `pchip` profile tables, `build_body` (lofted body), `cut_arches`, `decal`/`ribbon`
  (lamps, glass, vents, cut lines projected onto the body by ray casting), `make_wheel`, `make_disc`, `box/cyl/prism_*`,
  `export_glb`, `render_views`.
- `h08.py` Ferrari LaFerrari (one file per car).

## Adding a car
1. Copy `h08.py`. Change L/W/H/wheelbase/overhang, the profile tables `T` (distance `s` from the nose, metres),
   wheel sizes and positions, then the decal outlines.
2. Profile keys: `zb` underside, `zt` centre top line, `zte` side top edge (fender/roof edge), `w` max half width,
   `wt` half width at the top edge, `zbl`/`wbl` belt line height/half width, `fw` height fraction of max width.
3. Decal outlines are (u, v): `front`/`rear` = (x, z), `side` = (y, z) with `Y(s)` helper, `top` = (x, y).
   `mirror=True` repeats on the other side.
4. Render previews, fix, export, add to `models/index.json`.

## Naming rules (the game loader reads them)
- Paint is ONE material `CarPaint`; other materials: Glass Trim Chrome LampWhite LampRed Tyre Rim Interior Metal BrakeRed.
- Wheels: objects `wheel_fl/fr/rl/rr`, origin at the wheel centre. Discs/calipers are named `disc_*`/`caliper_*` (they do not spin).
- Never put logo, badge, emblem, brand in a name, and never use "trim" in an object name (the loader's wheel regex matches "rim").
- Nose = -Y in Blender (glTF +Z). Draco/meshopt OFF.
