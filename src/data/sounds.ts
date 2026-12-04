// Sound manifest. Files live in public/sfx, public/music, public/amb (copied from the owner's projects; see CREDITS-AUDIO.md).
// id -> variations. Paths are relative to site root ("./sfx/...").
export interface SoundDef { files: string[]; vol?: number; pitchVar?: number; minGap?: number; bus?: 'sfx' | 'voice' | 'ambience' | 'music' }
export const SOUNDS: Record<string, SoundDef> = {};
export const MUSIC: Record<string, { file: string; vol?: number }> = {};
export const AMBIENCE: Record<string, { file: string; vol?: number }> = {};
