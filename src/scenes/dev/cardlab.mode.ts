// Dev stage for the 3D combat cards (CARDS): a sunlit deck with the crew and a few Bluecoats, the card hand over it.
//   #dev=cardlab                      the hand (mock combat host: energy refills, cooldowns tick, the crew performs)
//   &view=hand|gallery|one|deck       gallery: one card per type in two rows · one: a single big card (&id=) · deck: deck view
//   &type=fire                        gallery / one: that type's cards only
//   &cards=a,b,c,d                    hand contents (skill ids)        &energy=<n>   start energy
//   &cd=<slot>:<frac>                 start a slot on cooldown         &slow=<k>     play-transition speed (0.1 = 10x slower)
//   &play=<slot>&at=<sec>             auto-play a slot after <sec>     &hover=<slot> force hover   &arm=<slot> force targeting
//   &size=<px> &tilt=<rad> &spin=1 &back=1 &time=<hour>
// window.__cardlab: { hand, host, cards, play(slot), hover(slot) }
import * as THREE from 'three';
import type { Mode } from '../../core/modes';
import { engine } from '../../core/engine';
import { createSky, type Sky } from '../../gfx/sky';
import { SKILLS } from '../../data/skills';
import type { SkillType } from '../../data/types';
import { overlay } from '../../cards/overlay';
import { cardMesh, type Card } from '../../cards/card';
import { preloadTypes, TYPES } from '../../cards/assets';
import { createCardHand } from '../../cards/hand';
import { deckView } from '../../cards/deck';
import { MockHost } from '../../cards/mock';
import type { CardHand, DeckView } from '../../cards/types';

export const MODE_ID = 'cardlab';

const PICK: Record<SkillType, string> = { sword: 'cutlass_flurry', gun: 'flintlock_snap', fist: 'tusk_rush', animal: 'barnacle_bash', ship: 'anchor_drop', fire: 'big_belch', water: 'tideshot', support: 'rally_cry' };

class CardLab implements Mode {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 900);
  sky!: Sky;
  cards: Card[] = [];
  hand: CardHand | null = null;
  host: MockHost | null = null;
  deckv: DeckView | null = null;
  private p: Record<string, string> = {};
  private t = 0; private autoPlayed = false;

  async enter(p: Record<string, string> = {}) {
    this.p = p; this.t = 0;
    this.scene.clear();
    this.sky = createSky(this.scene, { shadows: true, fog: true, time: p.time ? +p.time : 15.5, environment: true });
    this.deck();
    this.camera.position.set(0, 7.5, 11); this.camera.lookAt(0, 0.8, 0);
    overlay.retain();
    await preloadTypes();
    const view = p.view || 'hand';
    if (view === 'gallery' || view === 'one') this.gallery(view, p);
    else if (view === 'deck') this.deckv = deckView({ title: 'The Deck', ids: p.cards ? p.cards.split(',') : undefined });
    else this.handView(p);
    (window as unknown as Record<string, unknown>).__cardlab = this;
  }

  /** the hand over a small deck fight (mock host) */
  private handView(p: Record<string, string>) {
    const ids = (p.cards || 'cutlass_flurry,flintlock_snap,big_belch,tideshot').split(',').filter((id) => SKILLS[id]).slice(0, 4);
    this.camera.fov = 40; this.camera.position.set(0, 7.2, 10.4); this.camera.lookAt(0, 0.4, -0.2); this.camera.updateProjectionMatrix();
    this.host = new MockHost(this.scene, ids, this.camera, p.energy ? +p.energy : 100);
    if (p.cd) for (const part of p.cd.split(',')) { const [i, f] = part.split(':'); const id = ids[+i]; if (id) this.host.setCooldown(id, +f); }
    this.hand = createCardHand(this.host, { camera: this.camera, transitionScale: p.slow ? +p.slow : 1 });
    const dev = this.hand as unknown as { forceHover: number };
    if (p.hover) dev.forceHover = +p.hover;
    if (p.arm) setTimeout(() => this.hand?.press(+p.arm), 2500);
  }

  /** dev: play a slot now (targeted cards quick-cast at the host's aim) */
  play(slot: number) { const h = this.hand; if (!h) return; h.press(slot); if (h.armed) h.press(slot); }
  hover(slot: number) { if (this.hand) (this.hand as unknown as { forceHover: number }).forceHover = slot; }

  private deck() {
    const L = new THREE.TextureLoader();
    const tx = (f: string, srgb: boolean) => { const t = L.load('models/ship/' + f); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(14, 14); t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; };
    const arm = tx('wood_floor_deck_arm.jpg', false);
    const mat = new THREE.MeshStandardMaterial({ map: tx('wood_floor_deck_diff.jpg', true), normalMap: tx('wood_floor_deck_nor.jpg', false), aoMap: arm, roughnessMap: arm, roughness: 1, metalness: 0 });
    const g = new THREE.CircleGeometry(40, 64); g.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(g, mat); ground.receiveShadow = true; this.scene.add(ground);
  }

  private gallery(view: string, p: Record<string, string>) {
    let ids: string[];
    if (view === 'one') ids = [p.id || PICK[(p.type as SkillType) || 'sword']];
    else if (p.type) ids = Object.values(SKILLS).filter((s) => s.type === p.type).map((s) => s.id);
    else ids = TYPES.map((t) => PICK[t]);
    const H = engine.height, W = engine.width;
    const cols = view === 'one' ? 1 : Math.min(4, ids.length), rows = Math.ceil(ids.length / cols);
    const size = p.size ? +p.size : view === 'one' ? H * 0.5 : Math.min((W * 0.86) / cols / 1.12, (H * 0.9) / rows / 1.4 / 1.08);
    ids.forEach((id, i) => {
      const c = cardMesh(id, { live: p.live !== '0' });
      const col = i % cols, row = Math.floor(i / cols);
      c.root.position.set((col - (cols - 1) / 2) * size * 1.12, ((rows - 1) / 2 - row) * size * 1.4 * 1.08, 0);
      c.root.scale.setScalar(size);
      c.tilt.rotation.set(p.tilt ? +p.tilt : -0.12, p.back === '1' ? Math.PI : 0.18 * (col - (cols - 1) / 2) / Math.max(1, cols / 2), 0);
      overlay.scene.add(c.root);
      if (c.live) c.live.visible = true;
      this.cards.push(c);
    });
  }

  exit() {
    for (const c of this.cards) c.dispose();
    this.cards = [];
    this.hand?.dispose(); this.hand = null; this.host?.dispose(); this.host = null; this.deckv?.dispose(); this.deckv = null;
    overlay.release();
    this.sky?.dispose();
  }

  update(dt: number, realDt: number) {
    this.t += realDt;
    this.sky.update(dt, this.camera);
    this.host?.update(dt); this.hand?.update(realDt); this.deckv?.update(realDt);
    if (this.p.play && !this.autoPlayed && this.t >= (this.p.at ? +this.p.at : 4)) { this.autoPlayed = true; this.play(+this.p.play); }
    for (const c of this.cards) {
      if (this.p.spin === '1') c.tilt.rotation.y += realDt * 0.6;
      c.update(realDt);
    }
  }
}

export default () => new CardLab();
