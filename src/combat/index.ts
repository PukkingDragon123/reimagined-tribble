// SALTCROWN combat: real-time crew battles (prologue, boarding, island fights, Clawhold arena). See README.md.
export { startBattle, Battle, type BattleOpts, type BattleResult } from './battle';
export { Director } from './director';
export { SCRIPTS, type BattleScript } from './scripts';
export { CardHand, type CardHandHost, type CardTarget } from './cards';
export { Sim, type Party } from './sim/sim';
export type { Unit, Outcome, SimEvent, OrderKind, Telegraph, Prop } from './sim/types';
export { ENCOUNTERS, ENCOUNTER_IDS, FOES, FOE_SKILLS, type EncounterDef } from '../data/encounters';
