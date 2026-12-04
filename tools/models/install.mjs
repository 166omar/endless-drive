// node install.mjs id [id ...]  -> copies built models into ../../models and lists them in models/index.json
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url)), models = path.join(here, '..', '..', 'models');
const idxFile = path.join(models, 'index.json');
const index = JSON.parse(fs.readFileSync(idxFile, 'utf8'));
for (const id of process.argv.slice(2)) {
  const cfg = JSON.parse(fs.readFileSync(path.join(here, 'cfg', id + '.json'), 'utf8'));
  fs.copyFileSync(cfg.out, path.join(models, id + '.glb'));
  index[id] = { file: id + '.glb', flip: false, repaint: true, paint: ['Body'], finish: {}, credit: cfg.credit + ' (reduced, badges removed)', ...(cfg.manifest || {}) }; // cfg.manifest: per-car overrides for the game's loader
  console.log(id, (fs.statSync(cfg.out).size / 1048576).toFixed(2), 'MB');
}
fs.writeFileSync(idxFile, '{\n' + Object.keys(index).sort().map((k) => '  ' + JSON.stringify(k) + ': ' + JSON.stringify(index[k])).join(',\n') + '\n}\n');
