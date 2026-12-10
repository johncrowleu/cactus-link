// Explicit allow-list. Never evaluate arbitrary method names or forward to GAS.
// Register ported modules only after server-side permissions and parity tests exist.
export function makeRegistry(entries=[]) {
  const handlers = new Map();
  for(const [name,handler] of entries) {
    if(!/^[a-zA-Z][a-zA-Z0-9_.]{0,95}$/.test(name)||typeof handler !== 'function'||handlers.has(name)) throw new Error('Invalid RPC registration');
    handlers.set(name,handler);
  }
  return Object.freeze({get:name=>handlers.get(name),names:()=>Array.from(handlers.keys())});
}
export const registry = makeRegistry();
