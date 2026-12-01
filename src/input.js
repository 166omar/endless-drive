// Keyboard, touch buttons and game controller, merged into one input state.
export const input = { steer: 0, throttle: 0, brake: 0, handbrake: false, nos: false };
const keys = new Set();
const touch = { left: false, right: false, gas: false, brake: false, hand: false, nos: false };
let steerSmooth = 0;
export let usingTouch = false;

export function initInput(onKey) {
  addEventListener('keydown', (e) => {
    if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return; // typing in a box, not driving
    if (e.repeat) return;
    keys.add(e.code);
    if (onKey) onKey(e.code);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); for (const k in touch) touch[k] = false; });
  for (const el of document.querySelectorAll('[data-ctl]')) {
    const name = el.dataset.ctl;
    const set = (on) => (e) => {
      e.preventDefault();
      touch[name] = on;
      el.classList.toggle('on', on);
      if (on && !usingTouch) { usingTouch = true; document.body.classList.add('touch'); }
    };
    el.addEventListener('pointerdown', set(true));
    el.addEventListener('pointerup', set(false));
    el.addEventListener('pointercancel', set(false));
    el.addEventListener('pointerleave', set(false));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  addEventListener('touchstart', () => { if (!usingTouch) { usingTouch = true; document.body.classList.add('touch'); } }, { passive: true });
}

export function readInput(dt) {
  let left = keys.has('ArrowLeft') || keys.has('KeyA') || touch.left;
  let right = keys.has('ArrowRight') || keys.has('KeyD') || touch.right;
  let gas = keys.has('ArrowUp') || keys.has('KeyW') || touch.gas ? 1 : 0;
  let brake = keys.has('ArrowDown') || keys.has('KeyS') || touch.brake ? 1 : 0;
  let hand = keys.has('Space') || touch.hand;
  let analog = null;
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of pads) {
    if (!p) continue;
    const ax = p.axes[0] || 0;
    if (Math.abs(ax) > 0.12) analog = -ax;
    if (p.buttons[14]?.pressed) left = true;
    if (p.buttons[15]?.pressed) right = true;
    gas = Math.max(gas, p.buttons[7]?.value || 0, p.buttons[0]?.pressed ? 1 : 0);
    brake = Math.max(brake, p.buttons[6]?.value || 0, p.buttons[2]?.pressed ? 1 : 0);
    if (p.buttons[1]?.pressed) hand = true;
    break;
  }
  // steer: +1 = left. Buttons ramp in so a tap gives a small correction.
  const want = analog != null ? analog : (left ? 1 : 0) - (right ? 1 : 0);
  if (analog != null) steerSmooth = want;
  else steerSmooth += (want - steerSmooth) * Math.min(1, dt * (want === 0 ? 9 : 5));
  input.steer = steerSmooth;
  input.throttle = gas;
  input.brake = brake;
  input.handbrake = hand;
  input.nos = keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyN') || touch.nos;
  return input;
}
