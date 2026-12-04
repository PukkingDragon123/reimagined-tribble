// Settings controls as focusable rows, each a crafted object: slider (a tarred batten with a brass track and a forged
// rider), toggle (an iron hasp whose brass bolt shoots home), selector (< value > burned into a sawn plank) and a text field on an inked line. Left / right adjust while focused (keys, d-pad, stick).
//   slider('Music', settings.data.music, (v) => settings.set('music', v))
//   toggle('Bloom', settings.data.bloom, (v) => settings.set('bloom', v))
//   selector('Shadows', [{ v: 0, label: 'Off' }, ...], settings.data.shadows, (v) => settings.set('shadows', v))
import { ui, h } from './ui';
import { icon } from './icons';
import { onArrow } from './nav';
import { Prop } from './craft/stage';
import { rail, latch, nameplate } from './craft/things';

function row(label: string, parent?: HTMLElement) {
  const r = h('button', 'ctl focusable ui-block', parent); r.type = 'button';
  h('span', 'ctl-label', r, label);
  r.addEventListener('pointerenter', () => ui.sfx('hover', 0.35));
  return r;
}

export interface SliderOpts { min?: number; max?: number; step?: number; fmt?: (v: number) => string; parent?: HTMLElement }
/** Slider row. Returns the row; row.dataset.value holds the value. */
export function slider(label: string, value: number, onChange: (v: number) => void, o: SliderOpts = {}) {
  const min = o.min ?? 0, max = o.max ?? 1, step = o.step ?? (max - min) / 20;
  const fmt = o.fmt || ((v: number) => Math.round(((v - min) / (max - min)) * 100) + '%');
  const r = row(label, o.parent);
  const sl = h('span', 'slider', r); const gr = h('span', 'sl-groove', sl); h('span', 'sl-fill', gr); h('span', 'sl-ticks', gr); h('span', 'sl-knob', sl);
  const val = h('span', 'ctl-val', r);
  let v = value;
  new Prop(sl, rail(() => (v - min) / (max - min)), { hover: false, pad: { t: 8, r: 10, b: 12, l: 8 }, shadow: { x: 2, y: 4, blur: 3, a: 0.5 } });
  const show = () => { sl.style.setProperty('--v', String((v - min) / (max - min))); val.textContent = fmt(v); r.dataset.value = String(v); };
  const setV = (nv: number, sound = true) => {
    nv = Math.max(min, Math.min(max, Math.round(nv / step) * step)); nv = +nv.toFixed(4);
    if (nv === v) return; v = nv; show(); onChange(v); if (sound) ui.sfx('tick', 0.5, 0.8 + ((v - min) / (max - min)) * 0.5);
  };
  show();
  onArrow(r, (dx) => { if (!dx) return false; setV(v + dx * step); return true; });
  const fromX = (e: PointerEvent) => { const b = sl.getBoundingClientRect(); setV(min + ((e.clientX - b.left) / b.width) * (max - min)); };
  sl.addEventListener('pointerdown', (e) => { e.preventDefault(); sl.setPointerCapture(e.pointerId); fromX(e); const mv = (ev: PointerEvent) => fromX(ev); const up = () => { sl.removeEventListener('pointermove', mv); sl.removeEventListener('pointerup', up); }; sl.addEventListener('pointermove', mv); sl.addEventListener('pointerup', up); });
  r.addEventListener('click', (e) => { if ((e as PointerEvent).pointerType === '' || e.detail === 0) setV(v + step > max ? min : v + step); });
  (r as HTMLButtonElement & { setValue?: (n: number) => void }).setValue = (n: number) => { v = n; show(); };
  return r;
}

/** Toggle row (an inked check box). */
export function toggle(label: string, value: boolean, onChange: (v: boolean) => void, o: { parent?: HTMLElement } = {}) {
  const r = row(label, o.parent);
  const box = h('span', 'check', r); const val = h('span', 'ctl-val', r);
  let v = value;
  new Prop(box, latch(() => v), { hover: false, pad: 10, shadow: { x: 2, y: 4, blur: 3, a: 0.5 } });
  const show = () => { box.classList.toggle('on', v); val.textContent = v ? 'On' : 'Off'; r.dataset.value = String(v); };
  const setV = (nv: boolean) => { if (nv === v) return; v = nv; show(); onChange(v); ui.sfx(v ? 'confirm' : 'click', 0.6); };
  show();
  r.addEventListener('click', () => setV(!v));
  onArrow(r, (dx) => { if (!dx) return false; setV(dx > 0); return true; });
  return r;
}

export interface Choice<T> { v: T; label: string }
/** Selector row: < value >. */
export function selector<T>(label: string, choices: Choice<T>[], value: T, onChange: (v: T) => void, o: { parent?: HTMLElement } = {}) {
  const r = row(label, o.parent);
  const s = h('span', 'selector', r);
  new Prop(s, nameplate('plank', { seed: 31 }), { hover: false, pad: { t: 8, r: 10, b: 12, l: 8 }, shadow: { x: 2, y: 4, blur: 3, a: 0.5 } });
  const L = h('span', 'sel-arrow', s); L.appendChild(icon('arrowL', 16));
  const val = h('span', 'sel-val', s);
  const Rr = h('span', 'sel-arrow', s); Rr.appendChild(icon('arrowR', 16));
  let i = Math.max(0, choices.findIndex((c) => c.v === value));
  const show = () => { val.textContent = choices[i].label; r.dataset.value = String(choices[i].v); };
  const step = (d: number) => { i = (i + d + choices.length) % choices.length; show(); onChange(choices[i].v); ui.sfx('tick', 0.6); };
  show();
  L.addEventListener('click', (e) => { e.stopPropagation(); step(-1); });
  Rr.addEventListener('click', (e) => { e.stopPropagation(); step(1); });
  r.addEventListener('click', () => step(1));
  onArrow(r, (dx) => { if (!dx) return false; step(dx); return true; });
  return r;
}

/** Text field on an inked line (Alagard 32). Returns { el, input }. */
export function field(o: { value?: string; placeholder?: string; max?: number; parent?: HTMLElement; onInput?: (v: string) => void } = {}) {
  const el = h('div', 'field ui-block', o.parent);
  const inp = h('input', '', el); inp.type = 'text'; inp.spellcheck = false; inp.autocomplete = 'off';
  inp.value = o.value || ''; inp.placeholder = o.placeholder || ''; if (o.max) inp.maxLength = o.max;
  const cnt = o.max ? h('span', 'field-count', el) : null;
  const upd = () => { if (cnt) cnt.textContent = `${inp.value.length}/${o.max}`; o.onInput?.(inp.value); };
  inp.addEventListener('input', () => { ui.sfx('tick', 0.4, 0.9 + Math.random() * 0.3); upd(); }); upd();
  return { el, input: inp };
}
