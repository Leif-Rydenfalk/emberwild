// The probe grid's shared constants and lookup GLSL (no three.js / postprocessing imports: world.js and node tests load it)
export const PX = 32, PY = 16, PZ = 32, PS = 2.0;
// shared GLSL: the probe grid lookup (also used by world.js)
export const PROBE_GLSL = `
uniform sampler2D probeTex; uniform vec3 probeMin;   // probeMin = world probe coordinate of the window's corner
const vec3 PD = vec3(${PX}.0, ${PY}.0, ${PZ}.0);
vec3 probeFetch(ivec3 w){ ivec3 s = ivec3(mod(vec3(w), PD)); return texelFetch(probeTex, ivec2(s.x + s.z * ${PX}, s.y), 0).rgb; }
`;
