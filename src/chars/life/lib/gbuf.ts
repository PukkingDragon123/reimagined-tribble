// OddWorld writes a second G-buffer attachment (world normal + selection flags) from every lit material
// (automatic-disco src/gfx/gbuf.ts). SALTCROWN's renderer has a single colour target, so the hook is a no-op here;
// the flag object is kept so the creature fx contract (CreatureFx.flag) stays as written.
import type * as THREE from 'three';

export type GFlag = { value: number };
export function gbuf(_mat: THREE.Material, _flag: GFlag | number) { /* single-target renderer: nothing to wire */ }
