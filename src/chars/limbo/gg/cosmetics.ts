// Stand-in for Limbo Phobia's cosmetics catalogue (src/game/cosmetics.ts): SALTCROWN has no prison jumpsuit
// cosmetics, so the spec's suit-dye lookup always misses and the hazmat suit keeps its own colour.
export interface CosmeticDef { key: string; slot: 'suit' | 'hat' | 'eyes' | 'face' | 'neck' | 'back'; color: number }
export const COSMETIC = new Map<string, CosmeticDef>();
