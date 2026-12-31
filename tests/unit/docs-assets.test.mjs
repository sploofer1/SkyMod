import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readJson, repoRoot } from './helpers/load-script.mjs';

const manifest = readJson('manifest.json');
const readme = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8');
const changelog = fs.readFileSync(path.join(repoRoot, 'CHANGELOG.md'), 'utf8');

function listFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', '_metadata'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listFiles(full, out);
    else out.push(full);
  }
  return out;
}

function pngSize(file) {
  const buf = fs.readFileSync(file);
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

test('README header uses original icon, title and TeleHypr-style grouping', () => {
  assert.match(readme, /^<div align="center">\n  <img src="icon\.png" width="160" alt="SkyMod icon">\n  <h1>SkyMod<\/h1>/);
  assert.match(readme, /badge\/Manifest-V3-/);
  assert.match(readme, /badge\/license-MIT-/);
  assert.match(readme, /for-the-badge/);
});

test('README badge version matches manifest and changelog', () => {
  const badge = readme.match(/badge\/version-([0-9.]+)-/);
  assert.ok(badge, 'version badge missing');
  assert.equal(badge[1], manifest.version);
  assert.match(changelog, new RegExp(`^## ${manifest.version.replace(/\./g, '\\.')}\\b`, 'm'));
});

test('repository contains no GIF assets and README embeds no GIFs', () => {
  const gifs = listFiles(repoRoot).filter(file => /\.gif$/i.test(file));
  assert.deepEqual(gifs, []);
  assert.equal(/<img[^>]+src=["'][^"']*\.gif/i.test(readme), false);
  assert.equal(/!\[[^\]]*\]\([^)]*\.gif/i.test(readme), false);
});

test('original icon is 1024x1024 and generated icons are smaller PNGs', () => {
  const original = path.join(repoRoot, 'icon.png');
  assert.deepEqual(pngSize(original), [1024, 1024]);
  const originalBytes = fs.statSync(original).size;
  for (const size of ['16', '32', '48', '128']) {
    const file = path.join(repoRoot, manifest.icons[size]);
    assert.deepEqual(pngSize(file), [Number(size), Number(size)]);
    assert.ok(fs.statSync(file).size < originalBytes, file);
  }
});
