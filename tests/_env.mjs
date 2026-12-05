// Minimal browser globals so modules that touch location/localStorage at load time can be imported by node tests.
globalThis.location ??= { hostname: 'test', origin: 'http://test', pathname: '/' };
globalThis.window ??= globalThis;
const mem = new Map();
globalThis.localStorage ??= { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.sessionStorage ??= globalThis.localStorage;
