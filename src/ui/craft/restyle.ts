// RESTYLE: put any model (live UI objects, studio icon bakes) into the house look: the shared style layer (painted
// light terminator, matte floor, pixel-art albedo: gfx/style.ts stylize) plus a thin coloured ink hull per mesh (the
// post-composite ink never reaches offscreen UI renders). Idempotent per mesh; cheap to call every shot.
import * as THREE from 'three';
import { stylize } from '../../gfx/style';
import { hullGeo, inkMat } from './geo';

const _b = new THREE.Box3(), _s = new THREE.Sphere(), _c = new THREE.Color();
/** a deep shade of the material's own colour (never flat black) */
function inkOf(m: THREE.Material | THREE.Material[]): number {
  const mm = (Array.isArray(m) ? m[0] : m) as THREE.MeshStandardMaterial; if (!mm?.color) return 0x1a0e10;
  _c.copy(mm.color); const l = _c.r * 0.3 + _c.g * 0.59 + _c.b * 0.11; if (l > 0.82 || mm.map) return 0x1c1012;
  _c.multiplyScalar(0.22 / Math.max(0.05, l)).lerp(new THREE.Color(0x140a10), 0.55); return _c.getHex();
}
/** stylize + ink every mesh under root that has not been crafted yet (t = hull width as a fraction of the model size) */
export function craftify(root: THREE.Object3D, t = 0.011) {
  let todo = false; root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !m.userData.crafted && !m.userData.hull) todo = true; }); if (!todo) return;
  root.updateMatrixWorld(true); _b.setFromObject(root); const r = _b.isEmpty() ? 1 : _b.getBoundingSphere(_s).radius;
  stylize(root);
  const list: THREE.Mesh[] = [];
  root.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || m.userData.crafted || m.userData.hull) return; m.userData.crafted = true; if ((m as any).isInstancedMesh || (m as any).isSkinnedMesh || m.userData.noInk) return; const mt = m.material as THREE.Material; if (mt && (mt.transparent || (mt as any).userData?.glass)) return; list.push(m); });
  for (const m of list) {
    const ws = m.getWorldScale(new THREE.Vector3()); const k = Math.max(1e-6, (ws.x + ws.y + ws.z) / 3);
    const hull = new THREE.Mesh(hullGeo(m.geometry, (r * t) / k), inkMat(inkOf(m.material))); hull.userData.hull = true; hull.userData.crafted = true; hull.raycast = () => {};
    m.add(hull);
  }
}
