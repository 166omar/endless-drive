// Finds free, downloadable Sketchfab candidates for each car and flags likely game rips.
import fs from 'fs';
const CARS = {
  h01: 'Koenigsegg Jesko Absolut', h02: 'Koenigsegg Jesko', h03: 'Bugatti Chiron', h04: 'Bugatti Bolide', h05: 'Bugatti Mistral',
  h06: 'Pagani Huayra', h07: 'Pagani Utopia', h09: 'McLaren P1', h10: 'Rimac Nevera',
  s01: 'Ferrari F40', s02: 'Ferrari SF90', s03: 'Ferrari 812 Superfast', s04: 'Lamborghini Aventador SVJ', s05: 'Lamborghini Huracan STO',
  s06: 'Lamborghini Countach', s07: 'Porsche 911 GT3 RS', s08: 'Porsche Carrera GT', s09: 'McLaren 720S', s10: 'Ford GT',
  r01: 'Subaru Impreza WRC', r02: 'Mitsubishi Lancer Evolution VI', r03: 'Toyota GR Yaris Rally1', r04: 'Audi Quattro S1', r05: 'Lancia Stratos',
  r06: 'Lancia Delta Integrale', r07: 'Ford Escort RS Cosworth', r08: 'Peugeot 205 T16', r09: 'Hyundai i20 Rally1', r10: 'Toyota Celica GT-Four',
  g01: 'Porsche 911 RSR', g02: 'Ferrari 488 GT3', g03: 'Mercedes AMG GT3', g04: 'Aston Martin Vantage GT3', g05: 'Corvette C8.R',
  c01: 'Porsche 919 Hybrid', c02: 'Toyota GR010', c03: 'Audi R18', c04: 'Mazda 787B', c05: 'Porsche 962',
  f01: 'Lotus 49 1967 formula', f02: 'Ferrari 312T 1976', f03: 'McLaren MP4/6 1991', f04: 'Ferrari F2004', f05: 'Red Bull RB19',
  d01: 'Nissan Skyline R34', d02: 'Mazda RX-7 FD', d03: 'Toyota Supra A80', d04: 'Nissan Silvia S15', d05: 'Toyota AE86 Trueno', d06: 'Nissan 350Z',
  o01: 'Toyota Hilux', o02: 'Land Rover Defender 110', o03: 'Jeep Wrangler Rubicon', o04: 'Ford F-150 Raptor', o05: 'Mercedes G63', o06: 'Suzuki Jimny',
};
const RIP = /forza|gran ?turismo|assetto|need for speed|nfs|csr|real racing|asphalt|gta|grand theft|the crew|project cars|driveclub|roblox|rip(ped)?\b|extracted|converted from|from the game|i do not own|not my model|beamng|car parking|fortnite|rocket league|vertex-wareh|gameloft|playground games|turn 10|polyphony|codemasters|dirt rally|wrc \d|f1 20\d\d game|iracing|rfactor/i;
const out = {};
for (const [id, q] of Object.entries(CARS)) {
  const url = 'https://api.sketchfab.com/v3/search?type=models&downloadable=true&count=24&sort_by=-likeCount&q=' + encodeURIComponent(q);
  let j;
  try { j = await (await fetch(url)).json(); } catch (e) { out[id] = { q, error: String(e) }; continue; }
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 2 && !/formula|hybrid/.test(w));
  const rows = (j.results || []).map((m) => {
    const text = (m.name + ' ' + (m.description || '') + ' ' + (m.tags || []).map((t) => t.name).join(' ')).toLowerCase();
    const hit = words.filter((w) => m.name.toLowerCase().includes(w)).length / words.length;
    return { uid: m.uid, name: m.name, user: m.user.username, lic: m.license ? m.license.label.replace('CC Attribution', 'BY') : '?', faces: m.faceCount, likes: m.likeCount, rip: RIP.test(text), hit: +hit.toFixed(2), url: m.viewerUrl, thumb: ((m.thumbnails || {}).images || []).sort((a, b) => b.width - a.width)[0]?.url };
  }).filter((r) => r.hit >= 0.5 && !/NoDerivs/.test(r.lic) && r.faces > 8000);
  out[id] = { q, clean: rows.filter((r) => !r.rip).slice(0, 5), rips: rows.filter((r) => r.rip).length };
  await new Promise((r) => setTimeout(r, 350));
}
fs.writeFileSync('candidates.json', JSON.stringify(out, null, 1));
for (const [id, o] of Object.entries(out)) {
  console.log(`\n${id} ${o.q}  (flagged rips: ${o.rips ?? '?'})`);
  for (const r of o.clean || []) console.log(`   ${String(r.faces).padStart(8)}f ${String(r.likes).padStart(4)}♥ ${r.lic.padEnd(22)} ${r.user.padEnd(22)} ${r.name.slice(0, 50)}`);
}
