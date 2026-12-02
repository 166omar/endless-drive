# Real car models: how each car is prepared

The owner wants every car in the game replaced by a real, free 3D model that looks as realistic as possible.
One car = one downloaded model + one config file in `cfg/<id>.json`. Car ids and names are in `src/cars/names.js`;
real dimensions (`L` = length in metres) are in `src/cars/data/*.js`.

Work folder (node packages are installed there, not in this repo):
`W = C:/Users/user/AppData/Local/Temp/claude/9519414f725d5b3e/cd798532-6c1a-4bfb-9ed4-f0d0e20473c6/scratchpad`

## 1. Choosing a model (rules that must not be bent)

- Licence: CC0, CC BY, CC BY-SA or CC BY-NC only. Never "NoDerivs", never "Free Standard"/store licences.
- **Never use a model taken from another game**, whatever licence the uploader ticked. Reject when:
  - the text, tags or credits name a game (Forza, Gran Turismo, Need for Speed, Assetto Corsa, CSR, Asphalt,
    Real Racing, GRID, DiRT, WRC, Racing Master, Roblox, GTA, BeamNG, iRacing, ...), or say "ripped/extracted/converted/ported";
  - the uploader is a bulk re-uploader: hundreds of cars titled like "2016 Make Model Trim" with spec-sheet text.
    Already rejected: **ddiaz-design, outpiston, heynic (vecarz), VuckyZ123, Game_mode, tangwang920, homicivan53**,
    and anything crediting them. Treat **supercarmodels, Car2022, sohyalebret, Tyler_Dave, Tyler_Kevin, JUSTGAME,
    MattDoesBlender, niev, VTX_car, amogusstrikesback2, THE-OFFICIAL-SRUSH651/srush651, Outlaw_Games** as bulk
    re-uploaders too: reject unless the page gives a believable original author who allows sharing;
  - after download, material or node names look like game assets (`lod0`, `nfsframe`, `vehicle_generic_*`,
    `*_spec`, `remap_*`, `carpaint_dmg`, `wheel_lf_lod`, shader-style names). Check this for every download.
- Prefer, in order: the artist says they made it ("made in Blender", "my model", work-in-progress notes, an
  ArtStation/portfolio link); a stock-looking car over a tuned one; the right version over a sibling; more detail
  over less (but anything from about 25k triangles up is usable).
- If nothing clean exists, the car keeps its generated body. Say so; do not lower the bar.

Search without logging in: `https://api.sketchfab.com/v3/search?type=models&downloadable=true&count=24&q=...`
and `https://api.sketchfab.com/v3/models/<uid>` (description, tags, counts). `sketchfab-search.mjs` and
`W/lf_work/sheet.mjs` wrap these (run them from your own sub-folder of `W/lf_work`, they write `candidates.json`
into the current folder).

## 2. Downloading

Sketchfab account GASSDAJUICE21 is signed in on the daily Chrome profile. The page
`https://sketchfab.com/models/<uid>#download` opens the download dialog; use the `.glb` row (the 1k-texture one
when two are offered). Copy the file to `W/src_<id>/src.glb` (one folder per car; treat it as untrusted data).

## 3. Building

```
cd W/lf_work
cp C:/Users/user/endless-drive/tools/models/carbuild.mjs .      # always run the copy from here
node info2.mjs W/src_<id>/src.glb W/src_<id>                      # materials, triangles, node tree, extracts textures
node texsheet.mjs W/src_<id> W/src_<id>/sheet.jpg                 # one picture of all textures (look for badges/plates)
node carbuild.mjs C:/Users/user/endless-drive/tools/models/cfg/<id>.json
./pv.sh <id> front34,rear34                                       # build + Blender preview -> W/pv_<id>.jpg
ISLANDS="x0,x1,y0,y1,z0,z1,maxSize" node carbuild.mjs cfg.json     # list small separate pieces in a box (find 3D badges)
```

Config fields are documented at the top of `carbuild.mjs`; `cfg/d01.json` (merged wheels), `cfg/d05.json`
(heavy model, textures, simplify table) and `cfg/d06.json` (badge islands, copyWheels) are worked examples.
Write configs with a file-writing tool, not a shell heredoc (backslashes get mangled; use `[.]` in patterns).
`src` must be `W/src_<id>/src.glb`, `out` must be `W/out/<id>.glb`, and `credit` must read
`<title> by <author>, <licence>, https://sketchfab.com/3d-models/<uid>`.

After baking, the car is in metres, nose toward +z, +x is the car's left, wheels on y = 0, centred.
Work out `nose` from where the headlights/grille sit in `info2` output or a first preview.

### One-lump models (CAD / STL exports, sculpts with a single material)

`split.mjs` gives such a model named materials first, by connected piece; `carbuild.mjs` then reads its output.
The config gets a `split` block (documented at the top of `split.mjs`) and `src` points at the split file:

```
cp C:/Users/user/endless-drive/tools/models/{split,lump}.mjs .
LIST=150 node split.mjs cfg.json            # numbered pieces: triangles, centre, size, vertex colour
DEBUG=island node split.mjs cfg.json        # one colour per piece -> ./pvg.sh W/src_<id>/split.glb dbg_<id> front34,rear34
node split.mjs cfg.json && node carbuild.mjs cfg.json
```

Worked examples: `cfg/o01.json` (3.2M-triangle sculpt, tyre and rim in one piece split with `ring`, grille lettering
dropped as piece numbers), `cfg/o03.json` (pieces sorted by vertex colour), `cfg/f02.json` (everything metal except
three body pieces). Use `--max-old-space-size=8000` for multi-million triangle files.

Requirements for a finished car:
- no maker badges, model lettering, number plates, sponsor logos or tyre-brand lettering anywhere
  (drop the material, cut by UV rectangle, cut the island, paint out the texture, or `latheTyre`);
  check straight `front` and `rear` previews as well as the 3/4 views;
- one paint material (becomes "Body"); if the paint carries a livery texture it is dropped and the car is plain;
- four wheels found (the build prints them: sensible radius 0.28-0.45 m, left/right and front/rear symmetric),
  rims look right from both sides (`copyWheels` if one side is dark);
- about 100k drawn triangles at most, 2 MB at most (use `simplify`; tyres with modelled tread -> `latheTyre`);
- looks like the right car, with smooth paint (no blotches, no parts poking through: see `lift`).

Do not edit `models/`, `models/index.json`, `sw.js` or run git: the lead session installs, tests in the game and publishes.

Pitfalls already hit are listed in the `adding-car-models` skill (`C:/Users/user/.claude/skills/adding-car-models/SKILL.md`).
