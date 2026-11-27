// Headless stand-ins for the render/UI/audio modules that src/main.js imports (see hooks.js).
// hooks.js generates one stub module per real module with the same export names; every export is
// `Stub`, callable with or without `new`, returning a sink that swallows any call or property read.
export const nullSink = () => new Proxy(function () {}, {
  get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : nullSink()),
  apply: () => undefined, construct: () => nullSink(),
});
export function Stub() { return nullSink(); }
