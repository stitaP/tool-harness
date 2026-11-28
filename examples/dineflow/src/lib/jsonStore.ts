// US0401: JSON/JSONL data store with atomic writes under the configured data folder.

import * as fs from 'fs';
import * as path from 'path';

export const DEFAULT_DATA_DIR = 'data';

export function getDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const dir = env.CC_DATA || env.DATA_DIR || DEFAULT_DATA_DIR;
  return dir;
}

export function ensureDataDir(dir: string): string {
  const resolved = path.resolve(dir);
  fs.mkdirSync(resolved, { recursive: true });
  return resolved;
}

export function filePathFor(dir: string, name: string): string {
  return path.join(ensureDataDir(dir), name);
}

export function readJson<T>(dir: string, name: string, fallback: T): T {
  const full = filePathFor(dir, name);
  try {
    const raw = fs.readFileSync(full, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw) as T;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return fallback;
    throw err;
  }
}

export function writeJsonAtomic(dir: string, name: string, value: unknown): void {
  const full = filePathFor(dir, name);
  const tmp = `${full}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  fs.renameSync(tmp, full);
}

export function appendJsonlAtomic(dir: string, name: string, value: unknown): void {
  const full = filePathFor(dir, name);
  const tmp = `${full}.tmp-${process.pid}-${Date.now()}`;
  const existing = fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : '';
  fs.writeFileSync(tmp, existing ? existing.replace(/\s*$/, '') + '\n' : '');
  fs.appendFileSync(tmp, JSON.stringify(value) + '\n');
  fs.renameSync(tmp, full);
}
