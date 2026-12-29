import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, '../../..');

export function loadScript(relPath, globals = {}) {
  const code = fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
  const context = vm.createContext({
    console,
    URL,
    Blob,
    setTimeout,
    clearTimeout,
    ...globals,
  });
  vm.runInContext(code, context, { filename: relPath });
  return context;
}

export function evalIn(context, expression) {
  return vm.runInContext(expression, context);
}

export function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(repoRoot, relPath), 'utf8'));
}
