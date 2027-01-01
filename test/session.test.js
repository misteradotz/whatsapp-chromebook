'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { planUserData, migrateUserData, STABLE_DIR_NAME } = require('../src/userdata');
const { persistentDetails, PERSIST_SECONDS } = require('../src/session-persist');

function fakeSession(dir) {
  fs.mkdirSync(path.join(dir, 'IndexedDB'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'IndexedDB', 'https_web.whatsapp.com_0.indexeddb.leveldb'), 'sesi');
  fs.mkdirSync(path.join(dir, 'Local Storage'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Local Storage', 'leveldb'), 'data');
}

test('folder data dipaku ke nama tetap', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-userdata-'));
  const plan = planUserData(tmp);
  assert.equal(plan.dir, path.join(tmp, STABLE_DIR_NAME));
  assert.equal(plan.migrateFrom, null);
});

test('sesi lama dimigrasi, data baru tidak ditimpa', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-userdata-'));
  fakeSession(path.join(tmp, 'WhatsApp Chromebook'));
  const plan = migrateUserData(tmp);
  assert.equal(plan.migrateFrom, path.join(tmp, 'WhatsApp Chromebook'));
  assert.ok(fs.existsSync(path.join(plan.dir, 'IndexedDB',
    'https_web.whatsapp.com_0.indexeddb.leveldb')), 'sesi lama tersalin ke folder tetap');
  assert.ok(fs.existsSync(path.join(tmp, 'WhatsApp Chromebook', 'IndexedDB')),
    'folder lama tidak dihapus');

  // Folder tetap yang sudah punya sesi tidak ditimpa migrasi berikutnya.
  const marker = path.join(plan.dir, 'IndexedDB', 'https_web.whatsapp.com_0.indexeddb.leveldb');
  fs.writeFileSync(marker, 'sesi-baru');
  migrateUserData(tmp);
  assert.equal(fs.readFileSync(marker, 'utf8'), 'sesi-baru');
});

test('cookie sesi diubah jadi persisten, cookie persisten dibiarkan', () => {
  const now = 1700000000;
  const details = persistentDetails({
    name: 'wa_sesi', value: 'rahasia-uji', domain: '.whatsapp.com', path: '/',
    secure: true, httpOnly: true, session: true, sameSite: 'lax'
  }, now);
  assert.equal(details.url, 'https://whatsapp.com/');
  assert.equal(details.domain, '.whatsapp.com');
  assert.equal(details.expirationDate, now + PERSIST_SECONDS);
  assert.equal(details.sameSite, 'lax');

  const hostOnly = persistentDetails({
    name: 'x', value: 'y', domain: 'web.whatsapp.com', path: '/',
    secure: true, session: true
  }, now);
  assert.equal(hostOnly.domain, undefined, 'cookie host-only tanpa domain');
  assert.equal(hostOnly.url, 'https://web.whatsapp.com/');

  assert.equal(persistentDetails({
    name: 'x', value: 'y', domain: '.whatsapp.com', session: false,
    expirationDate: now + 100
  }, now), null, 'cookie yang sudah persisten tidak diubah');
  assert.equal(persistentDetails(null, now), null);
});
