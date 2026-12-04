// The Ledger board at a save zone (Lighthouse Shrine, Harbour Shrine...): the Ledger King's pages are bounty
// posters. Your current page (portrait, bounty, place, day) can be pinned (core/save.ts makePoster); the pages
// already pinned hang beside it, clean, torn or stitched. Rewinding happens elsewhere (after a death).
import { G } from '../core/state';
import { save } from '../core/save';
import { audio } from '../core/audio';
import { panel, button, h, glyph, poster, toast, type Panel, ui } from '../ui';
import { portrait } from '../chars/portrait';
import { ISLAND } from '../data/islands';
import { hints } from './bits';
import { saveLand } from './state';
import type { LandCtx } from './ctx';

const LINES = ['Every debt is paid. Every page can be torn.', 'The ink is still wet. So are you.', 'A page for the ledger. The ledger is patient.'];

export async function openSaveBoard(ctx: LandCtx): Promise<void> {
  ctx.hold(true);
  let resolve!: () => void; const done = new Promise<void>((r) => (resolve = r));
  const zone = ISLAND[ctx.id]?.saveZone ?? ctx.areaName();
  const P: Panel = panel({ title: 'The Ledger', icon: 'save', skin: 'dark', width: 1180, height: Math.min(720, ui.height - 64), close: () => close(), veil: true, cls: 'land-ledger' });
  const B = P.body;
  const cols = h('div', 'll-cols', B);
  const left = h('div', 'll-now', cols);
  const right = h('div', 'll-pages', cols);
  h('div', 'll-quote', left, `"${LINES[G.day % LINES.length]}"`);
  let face: HTMLCanvasElement | null = null; try { face = portrait(G.captain.look, { pose: 'bust', size: 200, bg: null, expression: 'grin' }); } catch { face = null; }
  const mine = poster({ name: G.captain.name, reward: G.bounty, portrait: face, title: 'WANTED', label: `${zone} · Day ${G.day}`, size: 'lg', seed: G.day * 13 + 5 });
  left.appendChild(mine.el);
  const pin = button('Pin this page', () => void doPin(), { style: 'brass', icon: 'save', glyph: 'confirm' }) as HTMLButtonElement;
  left.appendChild(pin);
  h('h3', '', right, 'Pages in the ledger');
  const list = h('div', 'll-list', right);
  const draw = () => {
    list.replaceChildren();
    const all = save.list();
    if (!all.length) h('div', 'll-empty', list, 'No pages yet. The Ledger King has never heard of you. Change that.');
    for (const p of all) {
      const st = p.tear === 0 ? 'clean' : p.repaired || p.tear === 2 ? 'stitched' : 'torn';
      const ps = poster({ name: p.captainName, reward: p.bounty, portrait: p.thumb ?? null, label: `${p.locationName} · Day ${p.day}`, size: 'sm', state: st, seed: p.created % 997, focusable: true });
      ps.el.classList.add('ll-page');
      ps.el.title = `${p.label}\n${p.crewNames.join(', ')}\n${p.gold} G aboard ${p.shipName}`;
      list.appendChild(ps.el);
    }
  };
  draw();
  hints(B, [[[glyph('confirm')], 'Pin the page'], [[glyph('cancel')], 'Leave the shrine']]);
  P.footer(button('Leave', () => close(), { style: 'wood', icon: 'back', glyph: 'cancel' }));
  audio.sfx('bell', { vol: 0.25, rate: 0.7 });
  await P.open();

  async function doPin() {
    if (pin.disabled) return; pin.disabled = true;
    saveLand();
    let thumb: string | undefined; try { thumb = portrait(G.captain.look, { pose: 'bust', size: 128, bg: '#d9c49a', expression: 'grin' }).toDataURL('image/webp', 0.8); } catch { thumb = undefined; }
    save.makePoster(`${G.captain.name}, ${zone}`, zone, thumb);
    audio.sfx('poster_pin', { vol: 0.9 }); audio.sfx('stamp', { vol: 0.8, delay: 0.35 });
    mine.setStamp('PAGE PINNED');
    toast(`The Ledger King notes your page: ${zone}.`, 'codex', { icon: 'save' });
    ctx.party.captain.play('salute', { loop: false });
    setTimeout(draw, 500);
  }
  async function close() { await P.close(); ctx.hold(false); resolve(); }
  return done;
}
