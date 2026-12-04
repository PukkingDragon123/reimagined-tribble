// Mode 'sail': sailing the Cradle Shoals (src/sea). modes.go('sail', params?) — see src/sea/README.md.
// Dev: #dev=sail&at=mercy_rock  (+ t, w, enc, near, struck, fleet, map, spy, cam, aim, fire, dmg, sail, speed, anchor, fresh, hud)
import { SailMode } from '../sea/sail';

export const MODE_ID = 'sail';
export default () => new SailMode();
