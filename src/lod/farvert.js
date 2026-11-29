// The chunk vertex shader patched for the 1:1 far structures (src/lod/farstruct.js): drawn in the LOD pass with the
// LOD projection (so far terrain hides what stands behind a hill), hidden per section where the real chunk is shown
// (fc: the vertex's section chunk x, z, tested against the LOD chunk mask). Pure, so tools/glcheck.mjs checks it.
export const FAR_DECL = `
attribute vec2 fc;
uniform mat4 lodProj;
uniform highp sampler2D farMask;
uniform vec3 farMaskInfo;
bool farHidden() {
  ivec2 c = ivec2(fc) - ivec2(farMaskInfo.xy);
  int n = int(farMaskInfo.z);
  if (c.x < 0 || c.y < 0 || c.x >= n || c.y >= n) return false;
  return texelFetch(farMask, c, 0).r > 0.999;
}
`;
const A = 'gl_Position = projectionMatrix * mv;';
// -> the patched source, or null when the chunk shader no longer has the lines this relies on
export function farVertex(vs) {
  if (!vs.includes(A) || !vs.includes('void main() {')) return null;
  return vs.replace('void main() {', FAR_DECL + 'void main() {').replace(A, 'gl_Position = farHidden() ? vec4(2.0, 2.0, 2.0, 1.0) : lodProj * mv;');
}
