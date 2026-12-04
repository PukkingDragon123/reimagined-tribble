// Birds over the Ledgerstone clearing (main menu). A pair of scarlet Cradle macaws and a straggler thread long loops
// between the trunks (a few seconds in view, then gone round the canopy), and a loose wheel of dark birds rides the
// dusk high behind the stone. Model: art/menu/src/parrot.py (lowpix kitbash of the owner's bird specs), loaded once;
// every rigid part is merged onto bones, so a bird is one skinned draw. Flight is physical: the bird's up axis
// follows lift (path acceleration minus gravity), so it banks into every turn; it beats its wings climbing and glides
// down. Squawks when the pair comes into view, a wing rush when one passes close, distant caws from the wheel.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';
import { audio } from '../../core/audio';
import { Rng } from '../../core/util';

export interface BirdsOpts {
  /** trunk feet (x, z): flight lanes keep clear of them */
  trees: THREE.Vector3[];
  /** the menu camera's rest position + flat forward: lanes are authored in that frame so birds cross the view */
  view: { pos: THREE.Vector3; fwd: THREE.Vector3 };
  /** centre of the high wheel of dark birds (default: 72 m out along the view, 36 m up) */
  center?: THREE.Vector3;
  seed?: number;
}

const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
const DIR = `${BASE.replace(/\/$/, '')}/models/menu/`;
const UNIT = 0.026; // lowpix units -> metres: a 0.82 m macaw, 1.3 m across the wings
const GRAV = 9.81;

interface Template { root: THREE.Object3D; clips: THREE.AnimationClip[]; bright: THREE.Material; dark: THREE.Material; centre: THREE.Vector3 }
let template: Promise<Template | null> | null = null;

function prep(t: THREE.Texture, srgb: boolean) {
  t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

/** parrot.glb -> one skinned mesh on a bone per lowpix part (+ its clips, track targets renamed to the raw part ids) */
async function buildTemplate(): Promise<Template | null> {
  const tl = new THREE.TextureLoader();
  const [gltf, nrm, orm] = await Promise.all([
    new GLTFLoader().loadAsync(DIR + 'parrot.glb'),
    tl.loadAsync(DIR + 'parrot_n.jpg').catch(() => null),
    tl.loadAsync(DIR + 'parrot_orm.jpg').catch(() => null),
  ]);
  const json = gltf.parser.json as { nodes: { name: string }[] };
  const assoc = gltf.parser.associations as Map<THREE.Object3D, { nodes?: number }>;
  const src = gltf.scene; src.updateMatrixWorld(true);
  const nodeOf = new Map<THREE.Object3D, number>();
  src.traverse((o) => { const a = assoc.get(o); if (a && a.nodes !== undefined) nodeOf.set(o, a.nodes); });
  const root = new THREE.Object3D(); root.name = 'parrot';
  const bones: THREE.Bone[] = []; const boneOf = new Map<THREE.Object3D, THREE.Bone>(); const rename = new Map<string, string>();
  src.traverse((o) => {
    const ni = nodeOf.get(o); if (ni === undefined) return;
    const b = new THREE.Bone(); b.name = json.nodes[ni].name; rename.set(o.name, b.name);
    b.position.copy(o.position); b.quaternion.copy(o.quaternion); b.scale.copy(o.scale);
    let p = o.parent; while (p && !nodeOf.has(p)) p = p.parent;
    (p ? boneOf.get(p)! : root).add(b); boneOf.set(o, b); bones.push(b);
  });
  root.updateMatrixWorld(true);
  const index = new Map(bones.map((b, i) => [b, i] as [THREE.Bone, number]));
  const geos: THREE.BufferGeometry[] = [];
  const m4 = new THREE.Matrix4();
  let atlas: THREE.Texture | null = null;
  src.traverse((o) => {
    const mesh = o as THREE.Mesh; if (!mesh.isMesh) return;
    let owner: THREE.Object3D | null = mesh; while (owner && !nodeOf.has(owner)) owner = owner.parent;
    if (!owner) return;
    const mm = mesh.material as THREE.MeshBasicMaterial; if (!atlas && mm.map) atlas = mm.map;
    const g = mesh.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    g.applyMatrix4(m4.copy(mesh.matrixWorld));
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
    if (m4.determinant() < 0) { const ix = g.index!.array as Uint16Array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } }
    const n = g.attributes.position.count, bi = index.get(boneOf.get(owner)!)!;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    geos.push(g);
  });
  if (!atlas || !geos.length) return null;
  const geo = mergeGeometries(geos, false); geos.forEach((g) => g.dispose());
  if (!geo) return null;
  geo.computeBoundingSphere();
  prep(atlas, true); if (nrm) prep(nrm, false); if (orm) prep(orm, false);
  // rain-wet plumage: a soft feather sheen over the baked per-texel roughness
  const bright = new THREE.MeshPhysicalMaterial({ map: atlas, roughness: 0.82, metalness: 0, alphaTest: 0.5, sheen: 0.55, sheenRoughness: 0.45, sheenColor: new THREE.Color('#ffd8c4') });
  // the high wheel: dark crow-like silhouettes against the dusk
  const dark = new THREE.MeshStandardMaterial({ map: atlas, color: new THREE.Color(0.075, 0.075, 0.085), roughness: 0.9, metalness: 0, alphaTest: 0.5 });
  for (const m of [bright, dark]) {
    if (nrm) { m.normalMap = nrm; m.normalScale.set(1.2, -1.2); }
    if (orm) { m.roughnessMap = orm; m.aoMap = orm; }
  }
  const sm = new THREE.SkinnedMesh(geo, bright); sm.name = 'parrot_skin';
  root.add(sm); root.updateMatrixWorld(true);
  sm.bind(new THREE.Skeleton(bones));
  sm.boundingSphere = geo.boundingSphere!.clone(); sm.boundingSphere.radius *= 1.35; // flapping wings reach past the bind pose
  const centre = new THREE.Vector3();
  bones.find((b) => b.name === 'body')?.getWorldPosition(centre);
  const clips = gltf.animations.map((a) => new THREE.AnimationClip(a.name, a.duration, a.tracks.map((t) => {
    const dot = t.name.lastIndexOf('.'); const c = t.clone(); const nn = t.name.slice(0, dot);
    c.name = (rename.get(nn) ?? nn) + t.name.slice(dot); return c;
  })));
  src.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
  return { root, clips, bright, dark, centre };
}

interface Bird {
  root: THREE.Group; mixer: THREE.AnimationMixer; fly: THREE.AnimationAction | null; glide: THREE.AnimationAction | null;
  curve: THREE.CatmullRomCurve3; len: number; s: number; v: number; phase: number;
  side: THREE.Vector2; up: THREE.Vector3; flapping: boolean; nextSwitch: number; flapRate: number;
  kind: 'parrot' | 'wheel'; lead: boolean; unseen: number; whoosh: number;
}

const _p = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _f = new THREE.Vector3(), _acc = new THREE.Vector3();
const _r = new THREE.Vector3(), _u = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3();

export class Birds {
  readonly group = new THREE.Group();
  readonly ready: Promise<void>;
  private birds: Bird[] = [];
  private t = 0;
  private nextCaw = 9;
  private rng: Rng;

  constructor(scene: THREE.Scene, private o: BirdsOpts) {
    this.group.name = 'menuBirds';
    this.rng = new Rng(o.seed ?? 23);
    scene.add(this.group);
    if (!template) template = buildTemplate().catch((e) => { console.warn('[menu] birds: no parrot model', e); return null; });
    this.ready = template.then((t) => { if (t) this.spawn(t); });
  }

  private lane(pts: [number, number, number][], tension = 0.5): THREE.CatmullRomCurve3 {
    const { pos, fwd } = this.o.view;
    const right = _r.set(-fwd.z, 0, fwd.x);
    const out = pts.map(([f, r, y]) => {
      const p = pos.clone().addScaledVector(fwd, f).addScaledVector(right, r); p.y = y;
      // keep clear of the trunks (wings are 1.3 m across, bark is wide)
      for (const tr of this.o.trees) {
        const dx = p.x - tr.x, dz = p.z - tr.z, d = Math.hypot(dx, dz), clear = 4.2;
        if (d < clear) { const k = d > 1e-3 ? clear / d : 1; p.x = tr.x + dx * k + (d > 1e-3 ? 0 : clear); p.z = tr.z + dz * k; }
      }
      return p;
    });
    return new THREE.CatmullRomCurve3(out, true, 'catmullrom', tension);
  }

  private spawn(t: Template) {
    const R = this.rng;
    // lanes in the camera frame: [forward m, right m, height m]. Each dips through the view for a few seconds.
    const pair = this.lane([[15, -30, 9], [14, -12, 8.2], [16.5, 2, 9.4], [21, 15, 11], [17, 34, 12.5], [-4, 40, 13.5], [-16, 8, 15], [-8, -34, 12]]);
    const high = this.lane([[40, 28, 22], [33, 9, 23.5], [35, -9, 22.5], [44, -30, 20], [72, -38, 27], [92, 0, 31], [74, 34, 26]]);
    const low = this.lane([[9.5, 11, 4.6], [13, 3, 5.4], [19, -6, 6.6], [27, -3, 7.5], [36, 18, 9], [24, 46, 9], [4, 44, 7]]);
    const add = (curve: THREE.CatmullRomCurve3, kind: Bird['kind'], s: number, v: number, side: THREE.Vector2, lead: boolean) => {
      const root = cloneRig(t.root) as THREE.Object3D;
      const holder = new THREE.Group(); holder.name = kind;
      root.scale.setScalar(UNIT * (kind === 'wheel' ? 0.82 : 1));
      root.position.copy(t.centre).multiplyScalar(-UNIT * (kind === 'wheel' ? 0.82 : 1));
      root.traverse((o) => {
        const m = o as THREE.SkinnedMesh;
        if (m.isSkinnedMesh) { m.material = kind === 'wheel' ? t.dark : t.bright; m.castShadow = false; m.receiveShadow = kind === 'parrot'; }
      });
      holder.add(root); this.group.add(holder);
      const mixer = new THREE.AnimationMixer(root);
      const clip = (n: string) => { const c = t.clips.find((x) => x.name === n); return c ? mixer.clipAction(c) : null; };
      const fly = clip('fly'), glide = clip('glide');
      const len = curve.getLength();
      const b: Bird = { root: holder, mixer, fly, glide, curve, len, s: s * len, v, phase: R.range(0, 6.28), side, up: new THREE.Vector3(0, 1, 0),
        flapping: true, nextSwitch: R.range(1, 3), flapRate: R.range(0.92, 1.1) * (kind === 'wheel' ? 1.25 : 1), kind, lead, unseen: 99, whoosh: 0 };
      if (fly) { fly.play(); fly.setEffectiveTimeScale(b.flapRate); fly.time = R.range(0, 0.6); }
      if (glide) { glide.play(); glide.setEffectiveWeight(0); glide.time = R.range(0, 3); }
      this.birds.push(b);
      this.place(b, 0);
    };
    // the pair (macaws fly as couples): the second one a wing's length off the first one's shoulder
    add(pair, 'parrot', 0.08, 9.2, new THREE.Vector2(0, 0), true);
    add(pair, 'parrot', 0.08 - 2.4 / pair.getLength(), 9.2, new THREE.Vector2(1.3, 0.35), false);
    add(high, 'parrot', 0.55, 10.5, new THREE.Vector2(0, 0), true);
    add(low, 'parrot', 0.7, 8.4, new THREE.Vector2(0, 0), true);
    // the wheel: dark birds riding a thermal behind the stone
    const { pos, fwd } = this.o.view;
    const c = this.o.center ?? pos.clone().addScaledVector(fwd, 72).addScaledVector(_r.set(-fwd.z, 0, fwd.x), 6).setY(36);
    for (let i = 0; i < 7; i++) {
      const rad = R.range(11, 24), y0 = c.y + R.range(-4, 5), pts: [number, number, number][] = [];
      const ox = R.range(-5, 5), oz = R.range(-5, 5);
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * Math.PI * 2, rr = rad * (1 + Math.sin(a * 2 + i) * 0.12);
        pts.push([c.x + ox + Math.cos(a) * rr, y0 + Math.sin(a * 3 + i * 1.7) * 2.2, c.z + oz + Math.sin(a) * rr]);
      }
      const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)), true, 'catmullrom', 0.5);
      add(curve, 'wheel', R.next(), R.range(7, 9), new THREE.Vector2(0, 0), false);
    }
  }

  /** put a bird on its lane at arc length s: position, banked orientation from lift */
  private place(b: Bird, dt: number) {
    const L = b.len, u = ((b.s % L) + L) % L / L, du = 1.6 / L;
    b.curve.getPointAt(u, _p);
    b.curve.getPointAt((u + du) % 1, _a);
    b.curve.getPointAt((u - du + 1) % 1, _b);
    _f.subVectors(_a, _b).normalize();
    // centripetal acceleration at speed v, lift = acc + g (clamped bank)
    _acc.copy(_a).add(_b).addScaledVector(_p, -2).multiplyScalar((b.v * b.v) / (1.6 * 1.6));
    const lat = _acc.length(); if (lat > 16) _acc.multiplyScalar(16 / lat);
    _u.copy(_acc).add(_v.set(0, GRAV, 0)).normalize();
    b.up.lerp(_u, dt > 0 ? 1 - Math.exp(-dt * 5) : 1).normalize();
    _r.crossVectors(b.up, _f).normalize();
    _u.crossVectors(_f, _r);
    _m.makeBasis(_r, _u, _f); _q.setFromRotationMatrix(_m);
    const h = b.root;
    if (dt > 0) h.quaternion.slerp(_q, 1 - Math.exp(-dt * 7)); else h.quaternion.copy(_q);
    h.position.copy(_p).addScaledVector(_r, b.side.x).addScaledVector(_u, b.side.y);
    // a little life in the follower: drifting off the leader's shoulder
    if (b.side.x) h.position.addScaledVector(_r, Math.sin(this.t * 0.9 + b.phase) * 0.35).addScaledVector(_u, Math.sin(this.t * 1.3 + b.phase) * 0.2);
  }

  update(dt: number, camera: THREE.Camera) {
    if (!this.birds.length) return;
    this.t += dt;
    const camPos = camera.position;
    for (const b of this.birds) {
      const v = b.v * (1 + Math.sin(this.t * 0.37 + b.phase) * 0.05);
      b.s += v * dt;
      this.place(b, dt);
      // flap climbing, glide falling, and a mood of its own in between
      const climb = _f.y;
      b.nextSwitch -= dt;
      let want = b.flapping;
      if (climb > 0.06) want = true;
      else if (climb < -0.1) want = false;
      else if (b.nextSwitch <= 0) { want = !b.flapping; b.nextSwitch = this.rng.range(b.kind === 'wheel' ? 2.5 : 1.2, b.kind === 'wheel' ? 6 : 3.2); }
      if (want !== b.flapping) {
        b.flapping = want;
        if (b.fly && b.glide) {
          const from = want ? b.glide : b.fly, to = want ? b.fly : b.glide;
          to.enabled = true; to.setEffectiveWeight(1); to.crossFadeFrom(from, 0.45, false);
        }
      }
      if (b.fly) b.fly.setEffectiveTimeScale(b.flapRate * (climb > 0.1 ? 1.15 : 1));
      // only animate what can be seen (or is about to be)
      _v.copy(b.root.position).applyMatrix4(camera.matrixWorldInverse);
      const ahead = _v.z < -0.5;
      let inView = false;
      if (ahead) { _v.applyMatrix4(camera.projectionMatrix); inView = Math.abs(_v.x) < 1.15 && Math.abs(_v.y) < 1.15; }
      if (inView || b.root.position.distanceToSquared(camPos) < 400) b.mixer.update(dt);
      // sound: the pair squawks coming into view; a rush of wings close by
      if (b.kind === 'parrot') {
        if (inView) {
          if (b.lead && b.unseen > 6 && this.rng.chance(0.8)) {
            audio.sfx('crow', { vol: 0.42, rate: 1.32, pos: b.root.position, range: 70 });
            if (b.side.x === 0 && this.rng.chance(0.5)) audio.sfx('bird', { vol: 0.3, rate: 0.8, pos: b.root.position, delay: 0.35, range: 70 });
          }
          b.unseen = 0;
        } else b.unseen += dt;
        b.whoosh -= dt;
        if (b.whoosh <= 0 && b.root.position.distanceToSquared(camPos) < 70) { audio.sfx('wing_flutter', { vol: 0.55, pos: b.root.position, range: 20 }); b.whoosh = 3; }
      }
    }
    // the wheel: now and then a caw from somewhere up there
    this.nextCaw -= dt;
    if (this.nextCaw <= 0) {
      this.nextCaw = this.rng.range(11, 24);
      const wheel = this.birds.filter((b) => b.kind === 'wheel');
      if (wheel.length) audio.sfx('crow', { vol: 0.5, rate: this.rng.range(0.86, 0.98), pos: this.rng.pick(wheel).root.position, range: 170 });
    }
  }

  dispose() {
    for (const b of this.birds) { b.mixer.stopAllAction(); b.mixer.uncacheRoot(b.mixer.getRoot()); }
    this.birds = [];
    this.group.removeFromParent();
  }
}
