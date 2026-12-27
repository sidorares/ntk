// Reach a Node builtin from ESM across Node versions.
//
// `process.getBuiltinModule(id)` is the browser-safe accessor — the string is
// a function argument, so no bundler treats it as a module specifier — but it
// only exists on Node >= 20.16, which every Node `engines` admits is. The
// `createRequire` fallback below is left from the Node 18 floor, and stands
// only for an install that ignored `engines`.
//
// The `node:module` import below is a real specifier and the one place in lib/
// allowed to statically import a builtin other than node:events — a sanctioned
// exception in test/packaging.test.js, scoped to this file. A *browser* bundle
// of the text stack must stub this one specifier, but the fallback that uses it
// never runs in a browser (guarded on process.versions.node) and ntk ships no
// browser build. It is not a top-level await, so the CJS/SEA bundle path (see
// docs/packaging.md) is unaffected.
import { createRequire } from 'node:module';

let _require;

// One createRequire bound to ntk, made lazily. Builtins ('node:*') resolve
// regardless of the base URL, so this also serves callers that resolve a
// package in ntk's own dependency graph (e.g. KaTeX's font directory).
function req() {
  return (_require ??= createRequire(import.meta.url));
}

/**
 * `process.getBuiltinModule(id)`, or `require` where a Node lacks it.
 * @param {string} id e.g. 'node:child_process'
 * @returns the builtin module, or `undefined` outside Node (a browser
 *   embedding of the text stack — supply a custom FontSource / callback there).
 */
export function builtin(id) {
  const p = globalThis.process;
  if (!p?.versions?.node) return undefined;
  if (typeof p.getBuiltinModule === 'function') return p.getBuiltinModule(id);
  return req()(id);
}

/**
 * A `require` for resolving packages in ntk's dependency graph.
 * @returns {NodeRequire|null} `null` outside Node.
 */
export function nodeRequire() {
  return globalThis.process?.versions?.node ? req() : null;
}
