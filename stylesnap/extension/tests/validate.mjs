import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');

async function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes('activeTab'));
  assert.ok(manifest.permissions.includes('scripting'));
  assert.ok(manifest.permissions.includes('storage'));
  assert.equal(manifest.action?.default_popup, 'popup/popup.html');

  const files = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    'popup/popup.css',
    'popup/popup.js',
    'content/selector.js',
    'lib/config.js',
    'lib/api-client.js',
    ...Object.values(manifest.icons),
  ];

  for (const rel of files) {
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing ${rel}`);
    assert.ok(fs.statSync(abs).size > 0, `Empty ${rel}`);
  }

  for (const rel of Object.values(manifest.icons)) {
    const buf = fs.readFileSync(path.join(ROOT, rel));
    assert.equal(buf[0], 0x89);
    assert.equal(buf[1], 0x50);
    assert.equal(buf[2], 0x4e);
    assert.equal(buf[3], 0x47);
  }

  const cfg = await import(pathToFileURL(path.join(ROOT, 'lib/config.js')).href);
  assert.equal(cfg.isCapturableUrl('https://www.instagram.com/p/abc'), true);
  assert.equal(cfg.isCapturableUrl('https://www.youtube.com/watch?v=1'), true);
  assert.equal(cfg.isCapturableUrl('chrome://extensions/'), false);
  assert.equal(cfg.detectSiteLabel('https://www.instagram.com/reels/1'), 'Instagram');
  assert.equal(cfg.detectSiteLabel('https://in.pinterest.com/pin/1'), 'Pinterest');
  assert.equal(cfg.detectSiteLabel('https://www.youtube.com/watch?v=1'), 'YouTube');
  assert.deepEqual(
    cfg.STORES.map((s) => s.id),
    ['amazon', 'myntra', 'flipkart', 'ajio', 'meesho']
  );

  console.log('STYLESNAP EXTENSION VALIDATION PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
