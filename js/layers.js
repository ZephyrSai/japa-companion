// Whatever is open on top (a place, the reader, a card, a dialog) closes with the phone's back gesture.
const stack = [];
export function push(close) { stack.push(close); history.pushState({ n: stack.length }, ''); }
// close the top one from a button: same road as the back gesture
export function pop() { if (stack.length) history.back(); }
export function home() { if (stack.length) history.go(-stack.length); }
export const depth = () => stack.length;
if (history.state?.n) history.replaceState({ n: 0 }, ''); // reloaded with something open: it isn't any more
// Forward has nothing to go to (what was open is closed), so it steps straight back.
addEventListener('popstate', (e) => { const n = e.state?.n || 0; if (n > stack.length) { history.go(stack.length - n); return; } while (stack.length > n) stack.pop()?.(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && stack.length) { e.preventDefault(); pop(); } });
