// where the synth render worker is (src/synthworker.js; dist/synthworker.js in the build: this module sits at the
// same level as the worker in both, so the relative URL holds after bundling)
export const synthWorkerURL = () => new URL('./synthworker.js', import.meta.url);
