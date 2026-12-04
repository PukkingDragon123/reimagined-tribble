// WebAudio engine: buses (music/sfx/ambience/voice), cached decoding, variations, cheap 3D (pan+distance), music crossfade, ambience beds.
// Sound ids are defined in src/data/sounds.ts (real recorded files copied from the owner's projects; see CREDITS-AUDIO.md).
import * as THREE from 'three';
import { settings } from './settings';
import { SOUNDS, MUSIC, AMBIENCE } from '../data/sounds';

type Bus = 'music' | 'sfx' | 'ambience' | 'voice';
interface Loop { src: AudioBufferSourceNode; gain: GainNode; target: number; id: string }

class AudioEngine {
  ctx!: AudioContext;
  private master!: GainNode;
  private buses = {} as Record<Bus, GainNode>;
  private cache = new Map<string, Promise<AudioBuffer | null>>();
  private musicNow: Loop | null = null;
  private musicId = '';
  private beds = new Map<string, Loop>();
  private listenerPos = new THREE.Vector3();
  private listenerRight = new THREE.Vector3(1, 0, 0);
  private lastPlay = new Map<string, number>();
  ready = false;

  init() {
    const AC = (window.AudioContext || (window as any).webkitAudioContext);
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -10; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    this.master.connect(comp).connect(this.ctx.destination);
    for (const b of ['music', 'sfx', 'ambience', 'voice'] as Bus[]) { const g = this.ctx.createGain(); g.connect(this.master); this.buses[b] = g; }
    this.applyVolumes();
    settings.onChange(() => this.applyVolumes());
    const unlock = () => { if (this.ctx.state !== 'running') this.ctx.resume(); this.ready = true; };
    addEventListener('pointerdown', unlock); addEventListener('keydown', unlock);
    addEventListener('gamepadconnected', unlock);
  }
  applyVolumes() {
    const s = settings.data, t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.master, t, 0.05);
    this.buses.music.gain.setTargetAtTime(s.music * 0.55, t, 0.05);
    this.buses.sfx.gain.setTargetAtTime(s.sfx, t, 0.05);
    this.buses.ambience.gain.setTargetAtTime(s.ambience * 0.8, t, 0.05);
    this.buses.voice.gain.setTargetAtTime(s.voice, t, 0.05);
  }
  private load(url: string) {
    let p = this.cache.get(url);
    if (!p) {
      p = fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).then((ab) => this.ctx.decodeAudioData(ab)).catch(() => { console.warn('[audio] missing', url); return null; });
      this.cache.set(url, p);
    }
    return p;
  }
  /** Warm the cache so first play has no latency. */
  preload(ids: string[]) { for (const id of ids) for (const f of (SOUNDS[id]?.files || [])) this.load(f); }

  listener(pos: THREE.Vector3, camera?: THREE.Camera) {
    this.listenerPos.copy(pos);
    if (camera) this.listenerRight.set(1, 0, 0).applyQuaternion(camera.quaternion).setY(0).normalize();
  }

  /** Play a one-shot by id. pos → stereo pan + distance falloff (range ~ 40 units). */
  sfx(id: string, o: { vol?: number; rate?: number; pos?: THREE.Vector3; delay?: number; bus?: Bus; range?: number } = {}) {
    const def = SOUNDS[id];
    if (!def || !this.ctx) return;
    const now = this.ctx.currentTime;
    const last = this.lastPlay.get(id) || 0;
    if (now - last < (def.minGap ?? 0.03)) return; // anti-spam
    this.lastPlay.set(id, now);
    const file = def.files[Math.floor(Math.random() * def.files.length)];
    let vol = (o.vol ?? 1) * (def.vol ?? 1);
    let pan = 0;
    if (o.pos) {
      const d = o.pos.distanceTo(this.listenerPos), range = o.range ?? 45;
      vol *= Math.max(0, 1 - d / range) ** 1.6;
      if (vol < 0.01) return;
      const rel = o.pos.clone().sub(this.listenerPos);
      pan = Math.max(-0.85, Math.min(0.85, rel.dot(this.listenerRight) / 18));
    }
    const rate = (o.rate ?? 1) * (1 + (Math.random() - 0.5) * (def.pitchVar ?? 0.08));
    this.load(file).then((buf) => {
      if (!buf) return;
      const src = this.ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
      const g = this.ctx.createGain(); g.gain.value = vol;
      const p = this.ctx.createStereoPanner(); p.pan.value = pan;
      src.connect(g).connect(p).connect(this.buses[o.bus || def.bus || 'sfx']);
      src.start(this.ctx.currentTime + (o.delay || 0));
    });
  }

  /** Crossfade to a music track id (from MUSIC). '' = silence. */
  music(id: string, fade = 2.5) {
    if (id === this.musicId || !this.ctx) return;
    this.musicId = id;
    const old = this.musicNow;
    if (old) { old.gain.gain.setTargetAtTime(0, this.ctx.currentTime, fade / 3); setTimeout(() => { try { old.src.stop(); } catch { /* */ } }, fade * 1500); }
    this.musicNow = null;
    if (!id || !MUSIC[id]) return;
    const def = MUSIC[id];
    this.load(def.file).then((buf) => {
      if (!buf || this.musicId !== id) return;
      const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const g = this.ctx.createGain(); g.gain.value = 0;
      src.connect(g).connect(this.buses.music); src.start();
      g.gain.setTargetAtTime(def.vol ?? 1, this.ctx.currentTime, fade / 3);
      this.musicNow = { src, gain: g, target: def.vol ?? 1, id };
    });
  }
  get currentMusic() { return this.musicId; }

  /** Set a looping ambience bed's volume (0 stops it smoothly). Call every frame or on change. */
  ambience(id: string, vol: number) {
    if (!this.ctx) return;
    const def = AMBIENCE[id]; if (!def) return;
    let bed = this.beds.get(id);
    const target = vol * (def.vol ?? 1);
    if (!bed) {
      if (vol <= 0.001) return;
      const g = this.ctx.createGain(); g.gain.value = 0; g.connect(this.buses.ambience);
      bed = { src: null as any, gain: g, target, id };
      this.beds.set(id, bed);
      this.load(def.file).then((buf) => {
        if (!buf || !this.beds.has(id)) return;
        const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
        src.connect(g); src.start(0, Math.random() * buf.duration); bed!.src = src;
      });
    }
    if (Math.abs(bed.target - target) > 0.002) { bed.target = target; bed.gain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.4); }
  }
  /** Fade all ambience beds out (mode change). */
  stopAmbience() { for (const [, b] of this.beds) { b.target = 0; b.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3); const s = b.src; setTimeout(() => { try { s?.stop(); } catch { /* */ } }, 1500); } this.beds.clear(); }
  /** Duck music under dialogue/cinematics. */
  duck(on: boolean) { if (this.ctx) this.buses.music.gain.setTargetAtTime(settings.data.music * 0.55 * (on ? 0.45 : 1), this.ctx.currentTime, 0.3); }
}

export const audio = new AudioEngine();
