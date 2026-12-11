// J07: plugins. A plugin is one small JSON file: a name, what it may do, and a script. The script runs inside a sandboxed frame
// that has no network, no storage and no access to the page; it can only ask the app for the few things it was allowed.
export type Permission = 'read' | 'write';
export interface Plugin { id: string; name: string; version: string; description: string; permissions: Permission[]; code: string }
export interface InstalledPlugin extends Plugin { enabled: boolean; addedAt: number }
export const PERMISSION_TEXT: Record<Permission, string> = { read: 'Read the note you have open (its title and text) when you run one of its commands', write: 'Add text to the note you have open, or make new notes, when you run one of its commands' };
export const MAX_CODE = 100_000;

export function parsePlugin(text: string): { plugin: Plugin } | { error: string } {
  if (text.length > MAX_CODE + 5000) return { error: 'That file is too large for a plugin.' };
  let j: Record<string, unknown>; try { j = JSON.parse(text) as Record<string, unknown>; } catch { return { error: 'That is not a plugin file (it is not valid JSON).' }; }
  if (!j || typeof j !== 'object' || j.marginaliaPlugin !== 1) return { error: 'That is not a Marginalia plugin file (it needs "marginaliaPlugin": 1).' };
  const id = j.id; if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{2,39}$/.test(id)) return { error: 'The plugin id must be 3 to 40 lowercase letters, digits or hyphens.' };
  const name = typeof j.name === 'string' ? j.name.trim().slice(0, 60) : ''; if (!name) return { error: 'The plugin needs a name.' };
  const perms = j.permissions === undefined ? [] : j.permissions; if (!Array.isArray(perms) || perms.some((p) => p !== 'read' && p !== 'write')) return { error: 'The only permissions are "read" and "write".' };
  const code = j.code; if (typeof code !== 'string' || !code.trim()) return { error: 'The plugin has no code.' }; if (code.length > MAX_CODE) return { error: 'The plugin code is larger than 100 KB.' };
  return { plugin: { id, name, version: typeof j.version === 'string' ? j.version.slice(0, 20) : '1', description: typeof j.description === 'string' ? j.description.slice(0, 300) : '', permissions: [...new Set(perms as Permission[])], code } };
}
/** What a command may hand back. Anything else is ignored. */
export interface PluginResult { toast?: string; insert?: string; newNote?: { title: string; text: string } }
export function cleanResult(v: unknown, perms: Permission[]): { result: PluginResult; denied: string[] } {
  const r: PluginResult = {}; const denied: string[] = []; const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  if (typeof o.toast === 'string') r.toast = o.toast.slice(0, 300);
  if (typeof o.insert === 'string' && o.insert) { if (perms.includes('write')) r.insert = o.insert.slice(0, 50_000); else denied.push('insert'); }
  const nn = o.newNote as Record<string, unknown> | undefined;
  if (nn && typeof nn === 'object' && typeof nn.title === 'string') { if (perms.includes('write')) r.newNote = { title: nn.title.slice(0, 300), text: typeof nn.text === 'string' ? nn.text.slice(0, 100_000) : '' }; else denied.push('newNote'); }
  return { result: r, denied };
}
export const HOST_CSP = "default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'none'; img-src 'none'; style-src 'none'; font-src 'none'; media-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";
