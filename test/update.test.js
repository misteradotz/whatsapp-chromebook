'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const {
  parseVersion, isNewer, pickAsset, updateFromRelease,
  safeFileName, progressPercent, installPlan, downloadFile
} = require('../src/update');

test('parseVersion dan isNewer', () => {
  assert.deepEqual(parseVersion('v1.2.3'), [1, 2, 3]);
  assert.deepEqual(parseVersion('1.0.0'), [1, 0, 0]);
  assert.equal(parseVersion('abc'), null);
  assert.equal(isNewer('1.0.1', '1.0.0'), true);
  assert.equal(isNewer('v2.0.0', '1.9.9'), true);
  assert.equal(isNewer('1.0.0', '1.0.0'), false);
  assert.equal(isNewer('0.9.0', '1.0.0'), false);
});

test('pickAsset memilih AppImage dulu, lalu deb', () => {
  const assets = [
    { name: 'muse.deb', browser_download_url: 'https://x/muse.deb' },
    { name: 'Muse.AppImage', browser_download_url: 'https://x/Muse.AppImage' }
  ];
  assert.equal(pickAsset(assets).name, 'Muse.AppImage');
  assert.equal(pickAsset([assets[0]]).name, 'muse.deb');
  assert.equal(pickAsset([]), null);
});

test('updateFromRelease hanya untuk versi lebih baru', () => {
  const release = {
    tag_name: 'v1.1.0', name: 'v1.1.0', body: 'perbaikan',
    html_url: 'https://github.com/misteradotz/whatsapp-chromebook/releases/tag/v1.1.0',
    assets: [{ name: 'WhatsApp-Chromebook-1.1.0.AppImage', browser_download_url: 'https://x/a.AppImage' }]
  };
  const info = updateFromRelease(release, '1.0.0');
  assert.equal(info.version, '1.1.0');
  assert.equal(info.downloadUrl, 'https://x/a.AppImage');
  assert.equal(updateFromRelease(release, '1.1.0'), null);
  assert.equal(updateFromRelease({ ...release, prerelease: true }, '1.0.0'), null);
  const noAsset = updateFromRelease({ ...release, assets: [] }, '1.0.0');
  assert.equal(noAsset.downloadUrl, release.html_url);
});

test('progressPercent, safeFileName, installPlan', () => {
  assert.equal(progressPercent(0, 100), 0);
  assert.equal(progressPercent(50, 100), 50);
  assert.equal(progressPercent(150, 100), 100);
  assert.equal(progressPercent(10, null), null);
  assert.equal(safeFileName('WhatsApp-Chromebook-1.1.0.AppImage', '1.1.0'), 'WhatsApp-Chromebook-1.1.0.AppImage');
  assert.equal(safeFileName('../../etc/passwd', '1.1.0'), 'WhatsApp-Chromebook-1.1.0.AppImage');
  assert.equal(safeFileName(null, '2.0.0'), 'WhatsApp-Chromebook-2.0.0.AppImage');
  assert.deepEqual(installPlan('/home/u/Muse.AppImage', '/tmp/x.AppImage'),
    { mode: 'replace-appimage', target: '/home/u/Muse.AppImage' });
  assert.deepEqual(installPlan(null, '/tmp/x.deb'),
    { mode: 'open-installer', target: '/tmp/x.deb' });
  assert.equal(installPlan('/home/u/Muse.AppImage', '/tmp/x.deb').mode, 'open-installer');
});

test('downloadFile mengikuti redirect, lapor progress, file utuh', async () => {
  const payload = Buffer.alloc(100000, 7);
  const server = http.createServer((req, res) => {
    if (req.url === '/awal') { res.writeHead(302, { Location: '/installer.AppImage' }); return res.end(); }
    res.writeHead(200, { 'Content-Length': payload.length });
    res.end(payload);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mma-update-'));
  const dest = path.join(dir, 'Muse.AppImage');
  const percents = [];
  try {
    const result = await downloadFile(
      'http://127.0.0.1:' + server.address().port + '/awal', dest,
      (_r, _t, p) => percents.push(p), payload.length);
    assert.equal(result.bytes, payload.length);
    assert.equal(fs.readFileSync(dest).length, payload.length);
    assert.equal(fs.existsSync(dest + '.part'), false);
    assert.equal(percents[percents.length - 1], 100);
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('downloadFile menolak ukuran tidak cocok dan membersihkan .part', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Length': 4 });
    res.end('abcd');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mma-update-'));
  const dest = path.join(dir, 'Muse.AppImage');
  try {
    await assert.rejects(
      downloadFile('http://127.0.0.1:' + server.address().port + '/x', dest, null, 999),
      /ukuran unduhan tidak cocok/);
    assert.equal(fs.existsSync(dest), false);
    assert.equal(fs.existsSync(dest + '.part'), false);
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
