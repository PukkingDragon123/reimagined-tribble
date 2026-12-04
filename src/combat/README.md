# src/combat — real-time crew battles

## CardHandHost (stable: the CARDS agent builds the 3D hand on this)

```ts
import type { CardHandHost, CardTarget, Unit } from '../combat';
// battle.cards is the host (Battle from startBattle(); also window.__combat.battle.cards in the dev lab)
interface CardHandHost {
  readonly energy: number;              // the captain's energy (every card costs it, whoever performs it)
  readonly maxEnergy: number;
  readonly hand: string[];              // card (= SkillDef) ids in slot order: captain skills, then crew / companion signatures
  cooldown(id: string): number;         // seconds left (0 = ready)
  cooldownMax(id: string): number;      // full cooldown of that card (sweep fraction = cooldown / cooldownMax)
  cost(id: string): number;             // energy cost
  canPlay(id: string): boolean;         // in hand, affordable, off cooldown, its unit able to act
  why(id: string): '' | 'energy' | 'cooldown' | 'unit' | 'locked';   // why not
  play(id: string, target?: CardTarget): boolean;   // false if it could not be played
  unitFor(id: string): Unit | null;     // who performs it (captain, a crewmate, Dumpling)
  aim(id: string): CardTarget | null;   // what play() would target right now (preview / highlight)
  onChange(fn: () => void): () => void; // energy / cooldown / hand changed (throttled to ~10 Hz); returns unsubscribe
}
type CardTarget = Unit | THREE.Vector3 | null;   // unit for 'enemy'/'ally' cards, ground point for 'area'/'line'/'cone'
```

- `play(id)` with no target aims for you: the captain's current target, else the enemy / point under the cursor, else the
  nearest sensible target (area cards: the densest enemy cluster in range).
- Data: `SKILLS[id]` (src/data/skills.ts) has name, energy, cooldown, target, range, radius, desc, flavor, anim, vfx.
- `Unit` fields a card face may use: `id, name, kind ('captain'|'crew'|'companion'|...), crewId, look (CharLook) |
  creature (id), hp, maxHp, energy, alive`. Portraits: `portrait(unit.look)` (src/chars/portrait.ts).
- Until the 3D hand exists, 1-4 / D-pad play `hand[0..3]` directly and the combat HUD draws simple slots
  (`battle.hud.showCards = false` hides them once the CARDS hand is up).

(Full API below is filled in as the system lands.)
