// The chunk shaders patched for far detail (src/lod/fardraw.js: the 1:1 far structures and the real-block surface
// ring). Vertex: drawn in the LOD pass with the LOD projection (so far terrain hides what stands behind a hill),
// hidden per chunk where the real chunk is shown (fc: the quad's chunk x, z, against the LOD chunk mask, red), and
// for structures also where the surface ring shows it (green: the ring holds the same blocks). farFade (a per-mesh
// uniform) drives the dither: > 0 dithering in since that time (s), < 0 dithering out since -farFade, 0 steady.
// Fragment: the chunk's 4x4 ordered dither-in plus its complement for dithering out, so an old mesh and its
// replacement cross-fade pixel by pixel (never both, never neither). Pure, so tools/glcheck.mjs checks them.
export const FAR_DECL = `
attribute vec2 fc;
uniform mat4 lodProj;
uniform highp sampler2D farMask;
uniform vec3 farMaskInfo;
uniform float farFade;
bool farHidden() {
  ivec2 c = ivec2(fc) - ivec2(farMaskInfo.xy);
  int n = int(farMaskInfo.z);
  if (c.x < 0 || c.y < 0 || c.x >= n || c.y >= n) return false;
  vec4 m = texelFetch(farMask, c, 0);
#ifdef FAR_UNDER_SURF
  return m.r > 0.999 || m.g > 0.999;
#else
  return m.r > 0.999;
#endif
}
`;
const A = 'gl_Position = projectionMatrix * mv;', B = 'vBorn = born;';
// -> the patched source, or null when the chunk shader no longer has the lines this relies on
export function farVertex(vs) {
  if (!vs.includes(A) || !vs.includes('void main() {') || !vs.includes(B)) return null;
  return vs.replace('void main() {', FAR_DECL + 'void main() {').replace(A, 'gl_Position = farHidden() ? vec4(2.0, 2.0, 2.0, 1.0) : lodProj * mv;').replace(B, 'vBorn = farFade;');
}
const F = 'if (vBorn > 0.0) {';
const OUT = `if (vBorn < 0.0) {
    float fo = (time + vBorn) / fadeS;
    ivec2 q = ivec2(gl_FragCoord.xy) & 3;
    int bi = q.x + q.y * 4;
    float th = (float((bi == 0 ? 0 : bi == 1 ? 8 : bi == 2 ? 2 : bi == 3 ? 10 : bi == 4 ? 12 : bi == 5 ? 4 : bi == 6 ? 14 : bi == 7 ? 6 : bi == 8 ? 3 : bi == 9 ? 11 : bi == 10 ? 1 : bi == 11 ? 9 : bi == 12 ? 15 : bi == 13 ? 7 : bi == 14 ? 13 : 5)) + 0.5) / 16.0;
    if (fo >= th) discard;
  }
  `;
// -> the fragment source with the dither-out branch (FADE builds only), or null when the dither block moved
export function farFragment(fs) {
  if (!fs.includes(F)) return null;
  return fs.replace(F, OUT + F);
}
const SKY_DECL = `uniform sampler2D farSkyTex; uniform float farSkyOn;
vec3 farSkyAt(vec3 d) {
  if (farSkyOn > 0.5) {
    vec3 u = normalize(vec3(d.x, max(d.y, 0.0), d.z));
    return texture2D(farSkyTex, vec2(atan(u.z, u.x) / 6.2831853 + 0.5, asin(clamp(u.y, -1.0, 1.0)) / 3.14159265 + 0.5)).rgb;
  }
  return skyAtW(d);
}
`;
const SKY_A = 'fc = mix(fc, skyAtW(V), fogSky);';
// -> opaque / cutout fragment source sampling baked skyTex for horizon fog (matches LOD mountains at dusk/dawn)
export function farSkyFragment(fs) {
  if (!fs.includes(SKY_A) || !fs.includes('void main()')) return fs;
  return fs.replace('void main()', SKY_DECL + 'void main()').replace(SKY_A, 'fc = mix(fc, farSkyAt(V), fogSky);');
}
