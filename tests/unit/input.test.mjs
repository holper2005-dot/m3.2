import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../../web/src/input/input.js';
import { bindKeyboard } from '../../web/src/input/keyboard.js';
import { bindTouch } from '../../web/src/input/touch.js';

// ---- minimal DOM shims (the real DOM is exercised in tools/e2e*.py) ----
const winHandlers = {};
globalThis.addEventListener = (t, f) => (winHandlers[t] ||= []).push(f);
globalThis.document = { pointerLockElement: null, elements: {}, getElementById(id) { return this.elements[id] ||= makeEl(); } };
function makeEl() {
  const h = {}, cls = new Set();
  return { h, style: {}, classList: { add: c => cls.add(c), remove: c => cls.delete(c), toggle: (c, on) => (on ?? !cls.has(c)) ? cls.add(c) : cls.delete(c), has: c => cls.has(c) },
    addEventListener(t, f) { (h[t] ||= []).push(f); }, setPointerCapture() {},
    fire(t, e = {}) { for (const f of h[t] || []) f({ preventDefault() {}, pointerType: 'touch', pointerId: 1, clientX: 0, clientY: 0, ...e }); } };
}
const fireWin = (t, e = {}) => (winHandlers[t] || []).forEach(f => f({ repeat: false, ...e }));
const key = (code, extra) => { fireWin('keydown', { code, ...extra }); };
const up = code => fireWin('keyup', { code });

const kbInput = new Input(), calls = { use: 0, bag: 0, esc: 0 }; let consume = false;
bindKeyboard(kbInput, makeEl(), () => {}, { onUse: () => { calls.use++; return consume; }, onBag: () => calls.bag++, onEscape: () => calls.esc++ });

test('E key sends exactly one Use pulse', () => {
  key('KeyE'); assert.equal(kbInput.sample().interact, true); assert.equal(kbInput.sample().interact, false);
});
test('E key held down (auto-repeat) does not spam Use', () => {
  key('KeyE'); kbInput.sample(); fireWin('keydown', { code: 'KeyE', repeat: true }); assert.equal(kbInput.sample().interact, false); up('KeyE');
});
test('E key is swallowed when a menu consumes it (note/inventory open)', () => {
  consume = true; key('KeyE'); assert.equal(kbInput.sample().interact, false); consume = false; up('KeyE');
});
test('I toggles the bag hook, Escape calls the close hook', () => {
  const b = calls.bag, e = calls.esc; key('KeyI'); key('Escape'); assert.equal(calls.bag, b + 1); assert.equal(calls.esc, e + 1);
});
test('WASD + Shift map to movement and sprint; releasing clears them; blur clears all', () => {
  key('KeyW'); key('ShiftLeft'); let c = kbInput.sample(); assert.equal(c.moveZ, 1); assert.equal(c.sprint, true);
  key('KeyD'); c = kbInput.sample(); assert.equal(c.moveX, 1); up('KeyW'); up('KeyD'); up('ShiftLeft');
  c = kbInput.sample(); assert.deepEqual([c.moveX, c.moveZ, c.sprint], [0, 0, false]);
  key('KeyW'); fireWin('blur'); assert.equal(kbInput.sample().moveZ, 0);
});
test('C toggles crouch; F sends one flashlight pulse', () => {
  key('KeyC'); assert.equal(kbInput.sample().crouch, true); key('KeyC'); assert.equal(kbInput.sample().crouch, false);
  key('KeyF'); assert.equal(kbInput.sample().flashlight, true); assert.equal(kbInput.sample().flashlight, false);
});
test('while a menu is open sample(true) is neutral and discards pending pulses and look', () => {
  key('KeyE'); kbInput.addLook(50, 50, 0.01); const c = kbInput.sample(true);
  assert.deepEqual([c.interact, c.lookYaw, c.lookPitch, c.moveX, c.moveZ], [false, 0, 0, 0, 0]);
  const d = kbInput.sample(); assert.equal(d.interact, false); assert.equal(d.lookYaw, 0); up('KeyE');
});

// ---- touch ----
const tInput = new Input(), tCalls = { use: 0, bag: 0 }; let tConsume = false;
bindTouch(tInput, { onUse: () => { tCalls.use++; return tConsume; }, onBag: () => tCalls.bag++ });
const E = id => document.elements[id];

test('mobile Use button sends exactly one Use pulse per tap', () => {
  E('btn-interact').fire('pointerdown'); assert.equal(tInput.sample().interact, true); assert.equal(tInput.sample().interact, false);
});
test('mobile Use button closes menus instead of interacting when one is open', () => {
  tConsume = true; E('btn-interact').fire('pointerdown'); assert.equal(tInput.sample().interact, false); tConsume = false;
});
test('Bag button calls the bag hook; Light sends one pulse; Crouch toggles; Sprint is hold-to-run', () => {
  E('btn-bag').fire('pointerdown'); assert.equal(tCalls.bag, 1);
  E('btn-light').fire('pointerdown'); assert.equal(tInput.sample().flashlight, true); assert.equal(tInput.sample().flashlight, false);
  E('btn-crouch').fire('pointerdown'); assert.equal(tInput.sample().crouch, true); E('btn-crouch').fire('pointerdown'); assert.equal(tInput.sample().crouch, false);
  E('btn-sprint').fire('pointerdown'); assert.equal(tInput.sample().sprint, true); E('btn-sprint').fire('pointerup'); assert.equal(tInput.sample().sprint, false);
});
test('multi-touch: stick + look + Use pressed at the same time all register', () => {
  const m = E('zone-move'), l = E('zone-look');
  m.fire('pointerdown', { pointerId: 1, clientX: 100, clientY: 300 }); m.fire('pointermove', { pointerId: 1, clientX: 100, clientY: 236 });
  l.fire('pointerdown', { pointerId: 2, clientX: 600, clientY: 200 }); l.fire('pointermove', { pointerId: 2, clientX: 700, clientY: 200 });
  E('btn-interact').fire('pointerdown', { pointerId: 3 });
  const c = tInput.sample();
  assert.ok(c.moveZ > 0.99, 'stick forward: ' + c.moveZ); assert.ok(Math.abs(c.lookYaw + 0.42) < 0.01, 'look: ' + c.lookYaw); assert.equal(c.interact, true);
  m.fire('pointerup', { pointerId: 1 }); assert.equal(tInput.sample().moveZ, 0);
  l.fire('pointerup', { pointerId: 2 });
});
test('a second finger cannot hijack the stick; a mouse pointer is ignored by touch zones', () => {
  const m = E('zone-move');
  m.fire('pointerdown', { pointerId: 1, clientX: 100, clientY: 300 }); m.fire('pointerdown', { pointerId: 9, clientX: 150, clientY: 100 });
  m.fire('pointermove', { pointerId: 9, clientX: 150, clientY: 0 }); assert.equal(tInput.sample().moveZ, 0);
  m.fire('pointerup', { pointerId: 1 });
  m.fire('pointerdown', { pointerId: 5, pointerType: 'mouse', clientX: 100, clientY: 300 }); m.fire('pointermove', { pointerId: 5, pointerType: 'mouse', clientX: 100, clientY: 200 });
  assert.equal(tInput.sample().moveZ, 0);
});
