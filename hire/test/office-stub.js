// A stand-in for the browser bits props.js touches (canvas textures and labels), so the whole office
// can be built in node and its colliders checked.
const ctx2d = new Proxy({}, {
  get(target, key) {
    if (key === 'measureText') return (t) => ({ width: String(t).length * 20 });
    if (key in target) return target[key];
    return () => {};
  },
  set(target, key, v) { target[key] = v; return true; },
});
if (!globalThis.document) {
  globalThis.document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d, style: {} }),
  };
}
