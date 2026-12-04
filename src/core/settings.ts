// Persistent player settings (separate from run saves).
const KEY = 'saltcrown.settings.v1';
const defaults = {
  master: 0.9, music: 0.7, sfx: 0.9, ambience: 0.8, voice: 0.9,
  renderScale: 1, shadows: 2 as 0 | 1 | 2, bloom: true, filmGrain: true, screenShake: true, shakeScale: 1,
  damageNumbers: true, subtitles: true, textSpeed: 1, fullscreen: false, showFps: false,
  glyphs: 'auto' as 'auto' | 'kbm' | 'xbox' | 'ps',
};
export type Settings = typeof defaults;
class SettingsStore {
  data: Settings = { ...defaults };
  private subs: ((s: Settings) => void)[] = [];
  load() { try { Object.assign(this.data, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* fresh */ } }
  save() { localStorage.setItem(KEY, JSON.stringify(this.data)); this.subs.forEach((f) => f(this.data)); }
  set<K extends keyof Settings>(k: K, v: Settings[K]) { this.data[k] = v; this.save(); }
  onChange(f: (s: Settings) => void) { this.subs.push(f); }
}
export const settings = new SettingsStore();
settings.load();
