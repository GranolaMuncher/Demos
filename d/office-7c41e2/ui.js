// STUB — replaced by the UI agent.
export function createUI({ wings, lobby, onTravel }) {
  let open = false;
  return { setLocation() {}, showPrompt() {}, openDemo(d) { location.href = d.url; }, closeDemo() { open = false; }, isDemoOpen: () => open, transition(cb) { cb(); return Promise.resolve(); } };
}
