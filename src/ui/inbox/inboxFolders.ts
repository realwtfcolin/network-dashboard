// V1.5.84: Colin's own Inbox folders. Names only; which message sits in which folder is the item state (`folder`, inboxModel.ts). Kept in the window's storage with try/catch,
// like the rest of the Inbox state, so deleting or renaming a folder never touches a file.
import { useSyncExternalStore } from 'react';
import { cleanName } from './inboxorg';

export interface FolderDef { id: string; name: string }
const KEY = 'nd-inbox-folders';
let defs: FolderDef[] | null = null;
let version = 0;
const subs = new Set<() => void>();
const clean = (l: unknown): FolderDef[] => (Array.isArray(l) ? l.filter((x) => x && typeof x.id === 'string' && /^[a-z0-9]{3,12}$/.test(x.id) && typeof x.name === 'string' && x.name.trim()).map((x) => ({ id: x.id, name: String(x.name).slice(0, 30) })).slice(0, 50) : []);
function load(): FolderDef[] {
  if (defs) return defs;
  defs = [];
  try { defs = clean(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch { /* start empty */ }
  return defs;
}
function save(next: FolderDef[]) {
  defs = next;
  try { localStorage.setItem(KEY, JSON.stringify(defs)); } catch { /* kept in memory only */ }
  version++; subs.forEach((f) => f());
}
const newId = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);

export function useFolderDefs(): FolderDef[] {
  useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => version);
  return load();
}
/** Add a folder. Returns it, or null when the name is empty, taken or a built-in name. */
export function addFolder(name: string): FolderDef | null {
  const cur = load(), n = cleanName(name, cur.map((d) => d.name));
  if (!n) return null;
  const d = { id: newId(), name: n };
  save([...cur, d]);
  return d;
}
export function renameFolder(id: string, name: string): boolean {
  const cur = load(), n = cleanName(name, cur.filter((d) => d.id !== id).map((d) => d.name));
  if (!n || !cur.some((d) => d.id === id)) return false;
  save(cur.map((d) => (d.id === id ? { ...d, name: n } : d)));
  return true;
}
export function removeFolder(id: string) { save(load().filter((d) => d.id !== id)); }
