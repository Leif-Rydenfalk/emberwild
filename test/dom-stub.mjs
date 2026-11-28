// just enough canvas for mob textures in node (nothing is drawn): import first in headless entity tests
const ctx = { putImageData() {}, fillRect() {}, getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), drawImage() {}, fillStyle: '' };
globalThis.document ||= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx, style: {} }), body: { classList: { add() {}, remove() {} } } };
globalThis.ImageData ||= class { constructor(data, w, h) { this.data = data; this.width = w; this.height = h; } };
