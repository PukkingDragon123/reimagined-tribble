// SALTCROWN: the extra bones the Wide Brine species need on top of the OddWorld vertebrate rig (morph.ts runs these
// hooks by bestiary id, before the rig is measured). Each hook only ADDS bones or re-seats the rig's own; the sculpt
// recipes (species/brine.ts) build the matching geometry and may move these bones onto the finished surfaces.
import type { Design } from '../design';
import type { Rig, RigKit } from '../morph';

type V3 = [number, number, number];
/** no legs: the body rests on (or hangs over) the ground; the gait becomes the S-wave */
function legless(rig: Rig, k: RigKit, ride: number) {
  rig.legs = [];
  const r = k.bones[rig.root];
  r.pos = [r.pos[0], ride, r.pos[2]];
  rig.rideH = ride; rig.gait = 'sprawl';
}
/** a two-bone wing on the rig's wing bone: the arm re-seated at the shoulder, a hand bone at the wrist */
function birdWing(rig: Rig, k: RigKit, at: (s: number) => V3, arm: number) {
  rig.wings.forEach((wi) => {
    const s = Math.sign(k.bones[wi].pos[0]) || 1;
    k.bones[wi].pos = at(s);
    k.bone('hand' + s, wi, [s * arm, 0, 0]);
  });
}

export const BRINE_RIG: Record<string, (d: Design, k: RigKit, rig: Rig) => void> = {
  woolwyrm: (_d, k, rig) => {
    // the tiny wings sit high on the shoulders, close in over the fleece
    const { W, H } = rig.dims;
    rig.wings.forEach((wi) => { const s = Math.sign(k.bones[wi].pos[0]) || 1; k.bones[wi].pos = [s * W * 0.3, H * 0.52, -rig.dims.T * 0.05]; });
  },
  crabbit: (_d, k, rig) => {
    // two pincer arms from under the chest: shoulder, forearm (the claw's palm hangs on it) and the movable finger
    const { W, H, T, lt } = rig.dims, chest = k.bones.findIndex((b) => b.name === 'chest'), L = rig.length;
    for (const s of [-1, 1]) {
      const a = k.bone('carm' + s, chest, [s * W * 0.34, -H * 0.12, T * 0.12]);
      const f = k.bone('cfore' + s, a, [s * W * 0.12, -H * 0.18, L * 0.2]);
      k.bone('pinch' + s, f, [0, -lt * 0.2, L * 0.17]);
    }
  },
  bellowhog: (_d, k, rig) => {
    // the bellows rides on the snout (seated on the nose plane by the sculptor), its nozzle at the far end
    const b = k.bone('bellows', rig.head, [0, 0, rig.dims.hl * 0.9]);
    k.bone('nozzle', b, [0, 0, rig.dims.hl * 0.6]);
  },
  lanternray: (_d, k, rig) => {
    const { W, H, T } = rig.dims;
    legless(rig, k, H * 0.6);
    // pectoral wings: an inner bone at the flank and an outer one at mid-span (the flap travels out along them)
    rig.wings.forEach((wi) => {
      const s = Math.sign(k.bones[wi].pos[0]) || 1;
      k.bones[wi].pos = [s * W * 0.42, -H * 0.05, -T * 0.2];
      k.bone('wingB' + s, wi, [s * W * 0.95, 0, -T * 0.1]);
    });
  },
  barnacow: () => { /* the barnacles and kelp ride the spine and head bones */ },
  gulliath: (_d, k, rig) => {
    const { W, H, T } = rig.dims;
    birdWing(rig, k, (s) => [s * W * 0.42, H * 0.32, T * 0.1], rig.length * 0.5);
  },
  puffgrouse: (_d, k, rig) => {
    const { W, H, T } = rig.dims;
    birdWing(rig, k, (s) => [s * W * 0.46, H * 0.2, T * 0.12], rig.length * 0.32);
  },
  snapjaw: (_d, k, rig) => {
    legless(rig, k, rig.dims.H * 0.52);
    // the neck is part of the body: a second neck bone lets the front third coil and strike
    void k;
  },
};
