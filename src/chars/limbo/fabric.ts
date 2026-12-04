// SALTCROWN / CHARS - real-fabric detail for the painted Limbo bodies (fidelity pass).
//
// One shared 1024^2 x 8 array texture (tools/chars/fabrics.py -> public/models/chars/fabric/fabrics.webp, CC0 Poly
// Haven / ambientCG scans): per layer the weave's normal (RG), an albedo detail (B, 0.5 = x1) and roughness (A). The
// painter stores which fabric each page texel is (paint.ts FAB -> the page alpha); rigMaterial picks the layer per
// pixel and tiles it on the face's metric coordinates (gg/mesh.ts aDet). The painted page keeps the colours, seams,
// trims, wear and dirt; the layers add the cloth under the light: linen, wool, leather, canvas, brocade, felt, straw,
// and scratched metal for buttons, buckles and plates.
import * as THREE from 'three';

const URL_ = 'models/chars/fabric/fabrics.webp';
export const FABRIC_LAYERS = ['linen', 'wool', 'leather', 'canvas', 'brocade', 'felt', 'straw', 'metal'] as const;
/** metres per tile, per layer */
export const FABRIC_TILE = [0.14, 0.2, 0.3, 0.16, 0.26, 0.22, 0.12, 0.24];

function placeholder(): THREE.DataArrayTexture {
  const n = FABRIC_LAYERS.length, d = new Uint8Array(4 * n);
  for (let i = 0; i < n; i++) d.set([128, 128, 128, 200], i * 4);
  const t = new THREE.DataArrayTexture(d, 1, 1, n);
  t.needsUpdate = true;
  return t;
}

/** shared uniforms: the array texture (a flat placeholder until the strip is in) and 0/1 while it loads */
export const fabricUniforms = { fabArr: { value: placeholder() as THREE.DataArrayTexture }, fabOn: { value: 0 } };
let started = false;

/** start loading the fabric layers (idempotent; materials pick them up through fabricUniforms) */
export function loadFabrics(): void {
  if (started || typeof document === 'undefined') return;
  started = true;
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    const w = img.naturalWidth, h = img.naturalHeight, n = FABRIC_LAYERS.length;
    if (!w || h !== w * n) return;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d', { willReadFrequently: true });
    if (!g) return;
    g.drawImage(img, 0, 0);
    // the alpha (roughness) must come back unpremultiplied: it never reaches 0, so getImageData is exact enough
    const data = new Uint8Array(g.getImageData(0, 0, w, h).data.buffer);
    const t = new THREE.DataArrayTexture(data, w, w, n);
    t.format = THREE.RGBAFormat;
    t.type = THREE.UnsignedByteType;
    t.colorSpace = THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    fabricUniforms.fabArr.value.dispose();
    fabricUniforms.fabArr.value = t;
    fabricUniforms.fabOn.value = 1;
  };
  img.src = URL_;
}

/** GLSL: declarations (fragment) */
export const FABRIC_PARS = /* glsl */`
precision highp sampler2DArray;
uniform sampler2DArray fabArr; uniform float fabOn;
varying vec2 vDet;
const float FAB_TILE[8] = float[8](${FABRIC_TILE.map((v) => (1 / v).toFixed(4)).join(', ')});
`;
/** GLSL: after map_fragment (needs sampledDiffuseColor): picks the layer from the page alpha, modulates the albedo.
 * Derivatives are taken outside the branches (fabric borders are not uniform control flow). */
export const FABRIC_MAP = /* glsl */`
  float fabId = fabOn * floor( ( 1.0 - sampledDiffuseColor.a ) * 21.25 + 0.5 );
  int fabL = int( fabId ) - 1;
  vec2 fDx = dFdx( vDet ), fDy = dFdy( vDet );
  vec3 fq0 = dFdx( - vViewPosition ), fq1 = dFdy( - vViewPosition );
  vec4 fab = vec4( 0.5, 0.5, 0.5, 0.8 );
  float fT = 1.0;
  if ( fabL >= 0 && fabL < 8 ) {
    fT = FAB_TILE[ fabL ];
    fab = textureGrad( fabArr, vec3( vDet * fT, float( fabL ) ), fDx * fT, fDy * fT );
    diffuseColor.rgb *= clamp( fab.b * 2.0, 0.35, 1.8 );
  }
`;
/** GLSL: after roughnessmap_fragment / metalnessmap_fragment */
export const FABRIC_ROUGH = /* glsl */`
  if ( fabL >= 0 && fabL < 8 ) roughnessFactor = mix( roughnessFactor, fab.a, 0.85 );
  if ( fabL == 7 ) { metalnessFactor = 0.85; roughnessFactor = clamp( fab.a, 0.25, 0.6 ); }
`;
/** GLSL: after normal_fragment_maps: the weave's normal on a derivative tangent frame of the face's metric coords */
export const FABRIC_NORMAL = /* glsl */`
  if ( fabL >= 0 && fabL < 8 ) {
    vec2 st0 = fDx * fT, st1 = fDy * fT;
    vec3 N0 = normal;
    vec3 q1perp = cross( fq1, N0 ), q0perp = cross( N0, fq0 );
    vec3 T = q1perp * st0.x + q0perp * st1.x, B = q1perp * st0.y + q0perp * st1.y;
    float dt = max( dot( T, T ), dot( B, B ) );
    float sc = dt == 0.0 ? 0.0 : inversesqrt( dt );
    vec3 mN = vec3( fab.rg * 2.0 - 1.0, 0.0 );
    mN.z = sqrt( max( 0.0, 1.0 - dot( mN.xy, mN.xy ) ) );
    normal = normalize( T * ( mN.x * sc ) + B * ( mN.y * sc ) + N0 * mN.z );
  }
`;
