// SALTCROWN UI: import once (main.ts: `import './ui'`) to install textures, transitions and toasts.
// Everything is also importable from here:  import { button, panel, dialogue, pauseMenu } from '../ui';
import './theme.css';
import './kit.css';
import './story.css';
import './hud.css';
import { ui } from './ui';
import { installTransitions } from './transitions';
import { installToasts } from './toast';

export { ui, h, sounds, subst, sleep, frames, SFX, LAYERS, type SfxRole, type LayerName } from './ui';
export { FocusNav, uiBlocked, topNav, setKbdNav, navHoldKeys, onArrow, type NavOpts } from './nav';
export { icon, iconURL, iconPix, itemIcon, setIcon, hasIcon, ICON_NAMES } from './icons';
export { TEX, installTextures, paperSheet, type SheetOpts } from './textures';
export { glyph, keyGlyph, padGlyph, prompt, glyphMode, refreshGlyphs, isAction, type GlyphOpts } from './glyph';
export { button, setLabel, flashPress, type ButtonOpts, type ButtonStyle } from './button';
export { panel, Panel, animEnd, type PanelOpts, type PanelSkin } from './panel';
export { tabs, Tabs, type TabItem } from './tabs';
export { list, grid, List, Grid, type ListItem, type GridItem } from './list';
export { tip, showTip, hideTip, type TipContent, type TipSource } from './tooltip';
export { bar, Bar, type BarKind, type BarOpts } from './bar';
export { slider, toggle, selector, field } from './controls';
export { ticker, NumberTicker } from './ticker';
export { toast, installToasts, type ToastKind } from './toast';
export { modal, confirm, nameEntry } from './modal';
export { dialogue, type DialogueOpts, type DialogueResult, type PortraitFn } from './dialogue';
export { scroll, Scroll } from './scroll';
export { poster, Poster, type PosterState, type PosterOpts } from './poster';
export { radial, type WheelItem, type WheelOpts } from './radial';
export { worldLabel, WorldLabel, clearWorldLabels, type WorldLabelOpts } from './worldlabel';
export { hudResources, chip, Chip, crewToken, CrewToken, cooldownOverlay, type ChipKind, type TokenOpts } from './hud';
export { transition, installTransitions, inkFlood, InkFlood } from './transitions';
export { pauseMenu } from './pause';
export { silhouette, portraitInto, type PortraitSrc } from './portrait';

let installed = false;
/** Install the UI (idempotent; runs on import). */
export function installUI() {
  if (installed) return; installed = true;
  ui.init(); installTransitions(); installToasts();
}
installUI();
