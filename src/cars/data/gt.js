// GT race cars: road-car shapes with a race kit (wing, splitter, number boards).
const kit = { splitter: true, board: true, ride: 0.07, rimStyle: 'ten', g: 1.6, df: 3, drv: 'rwd', gears: 6 };
export default [
  { id: 'g01', t: 'coupe', ...kit, L: 4.56, W: 2.04, H: 1.25, wb: 2.51, paint: 0xf4f4f2, v: 300, t0: 3.0, hp: 515, kg: 1245, snd: 'flat6', wing: 'big', wingH: 1.32, wingCol: 0x16171a, lower: 0xc8102e, stripe: 0xc8102e, rim: 'dark', vents: true, exhaust: 'dual' },
  { id: 'g02', t: 'hyper', ...kit, L: 4.63, W: 2.05, H: 1.2, wb: 2.71, paint: 0xc8102e, v: 300, t0: 3.0, hp: 550, kg: 1260, snd: 'v8', wing: 'big', wingH: 1.24, wingCol: 0x16171a, lower: 0x16171a, rim: 'gold', tail: 'round2', noseW: 0.74 },
  { id: 'g03', t: 'gt', ...kit, L: 4.75, W: 2.05, H: 1.24, wb: 2.67, paint: 0x9aa3ad, v: 295, t0: 3.2, hp: 550, kg: 1285, snd: 'v8', wing: 'big', wingH: 1.26, wingCol: 0x16171a, lower: 0x16171a, stripe: 0xf2c200, rim: 'dark', cowlF: 0.45, roofF: 0.55, roofR: 0.7, exhaust: 'dual', exhaustY: 0.3 },
  { id: 'g04', t: 'gt', ...kit, L: 4.7, W: 2.05, H: 1.27, wb: 2.7, paint: 0x1b7a3a, v: 298, t0: 3.2, hp: 535, kg: 1245, snd: 'v8', wing: 'big', wingH: 1.28, wingCol: 0x16171a, lower: 0xc7e21a, rim: 'dark', lights: 'tall', tail: 'slit', grille: 0.6, grilleW: 0.62 },
  { id: 'g05', t: 'hyper', ...kit, L: 4.63, W: 2.05, H: 1.15, wb: 2.72, paint: 0xf2c200, v: 300, t0: 3.0, hp: 500, kg: 1240, snd: 'v8', wing: 'big', wingH: 1.2, wingCol: 0x16171a, lower: 0x16171a, stripe: 0x16171a, rim: 'black', tail: 'slit', exhaust: 'centre', crown: 0.01, noseW: 0.8 },
];
