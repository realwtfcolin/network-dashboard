'use strict';
// Central vault state store (main process). One parsed copy of the vault is shared by every IPC handler for a short
// time instead of each handler calling loadVault() (which re-reads every TWEAKS.md and asks git) on every click.
// Plain Node, no Electron. `fresh()` always re-reads and replaces the copy; `invalidate()` drops it (file watchers,
// own writes). Callers must treat the returned object as read-only.
const vault = require('../core/vault');

const TTL_MS = 1500;
let entry = null;          // { path, at, data }
let loader = vault.loadVault;

function fresh(vaultPath) {
  const data = loader(vaultPath);
  entry = { path: vaultPath, at: Date.now(), data };
  return data;
}
// Cached read: same vault, younger than TTL_MS.
function loadVault(vaultPath) {
  if (entry && entry.path === vaultPath && Date.now() - entry.at < TTL_MS) return entry.data;
  return fresh(vaultPath);
}
function invalidate() { entry = null; }
// The last copy whatever its age (null before the first load): for read-only views that must never block.
function peek() { return entry ? entry.data : null; }

function selfTest() {
  const f = [];
  const keepLoader = loader, keepEntry = entry;
  try {
    let n = 0;
    loader = (p) => ({ vaultPath: p, n: ++n });
    entry = null;
    if (peek() !== null) f.push('peek before load');
    const a = loadVault('X'), b = loadVault('X');
    if (a !== b || n !== 1) f.push('second read inside the TTL was not cached');
    if (loadVault('Y').n !== 2) f.push('another vault path must reload');
    if (fresh('Y').n !== 3 || loadVault('Y').n !== 3) f.push('fresh must replace the cached copy');
    invalidate();
    if (loadVault('Y').n !== 4) f.push('invalidate did not drop the copy');
    entry.at = Date.now() - TTL_MS - 1;
    if (loadVault('Y').n !== 5) f.push('expired copy was reused');
    if (!peek() || peek().n !== 5) f.push('peek');
  } catch (e) { f.push('vaultstore threw ' + e.message); }
  loader = keepLoader; entry = keepEntry;
  return f;
}

module.exports = { loadVault, fresh, invalidate, peek, TTL_MS, selfTest };
