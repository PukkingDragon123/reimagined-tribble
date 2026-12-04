// Ported from OddWorld (automatic-disco src/game/daylight.ts), the owner's own project: the creature engine, kept as written.
// The current light level, for anything that reacts to it (pupils, nocturnal behaviour, lamps): 0 = deepest night,
// 1 = full day. game.ts writes it every frame from the sun's elevation.
export const daylight = { k: 1 };
