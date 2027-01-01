'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const {
  MAX_ACCOUNTS, normalizeState, partitionFor, addAccount,
  renameAccount, switchAccount, removeAccount
} = require('../src/accounts');

test('awal satu akun utama memakai sesi bawaan (login lama terbawa)', () => {
  const state = normalizeState(null);
  assert.equal(state.accounts.length, 1);
  assert.equal(state.activeId, state.accounts[0].id);
  assert.equal(partitionFor(state.accounts[0].id), null,
    'akun pertama tanpa partition supaya tidak pindai QR ulang');
});

test('tambah akun: sesi terpisah, langsung aktif untuk pindai QR', () => {
  const first = addAccount(normalizeState(null), 'Kerja', 1700000000000);
  assert.equal(first.error, null);
  assert.equal(first.state.accounts.length, 2);
  assert.equal(first.state.activeId, first.account.id);
  assert.equal(partitionFor(first.account.id), 'persist:wa-' + first.account.id);

  const second = addAccount(first.state, '', 1700000001000);
  assert.equal(second.account.name, 'Akun 3', 'nama kosong diberi nama urutan');
  assert.notEqual(partitionFor(second.account.id), partitionFor(first.account.id),
    'tiap akun partition sendiri, QR smartphone masing-masing');
});

test('batas akun menjaga aplikasi tetap ringan', () => {
  let state = normalizeState(null);
  for (let i = 0; i < MAX_ACCOUNTS + 2; i += 1) {
    const result = addAccount(state, '', 1700000000000 + i * 1000);
    state = result.state;
    if (i >= MAX_ACCOUNTS - 1) assert.ok(result.error, 'lewat batas ditolak');
  }
  assert.equal(state.accounts.length, MAX_ACCOUNTS);
});

test('pindah, ganti nama, dan hapus akun', () => {
  const added = addAccount(normalizeState(null), 'Kedua', 1700000000000);
  const mainId = added.state.accounts[0].id;

  let state = switchAccount(added.state, mainId);
  assert.equal(state.activeId, mainId);
  state = switchAccount(state, 'tidak-ada');
  assert.equal(state.activeId, mainId, 'pindah ke akun tidak dikenal diabaikan');

  state = renameAccount(state, mainId, '  Pribadi   utama  ');
  assert.equal(state.accounts[0].name, 'Pribadi utama');
  state = renameAccount(state, mainId, '');
  assert.equal(state.accounts[0].name, 'Pribadi utama', 'nama kosong tidak menghapus nama');

  const removed = removeAccount(state, mainId);
  assert.equal(removed.error, null);
  assert.equal(removed.state.accounts.length, 1);
  assert.equal(removed.state.activeId, added.account.id, 'pindah ke akun tetangga');

  const last = removeAccount(removed.state, added.account.id);
  assert.ok(last.error, 'akun terakhir tidak boleh dihapus');
  assert.equal(last.state.accounts.length, 1);
});

test('state rusak dari disk dirapikan', () => {
  assert.equal(normalizeState({ accounts: 'rusak' }).accounts.length, 1);
  const state = normalizeState({
    accounts: [
      { id: 'utama', name: 'Satu' },
      { id: 'utama', name: 'Duplikat' },
      { id: '../jahat', name: 'Id tidak valid' },
      { id: 'akun-abc', name: '' }
    ],
    activeId: 'hilang'
  });
  assert.deepEqual(state.accounts.map(a => a.id), ['utama', 'akun-abc']);
  assert.equal(state.accounts[1].name, 'Akun 2');
  assert.equal(state.activeId, 'utama');
});

test('UI multi akun terpasang dan preload aman di-sandbox', () => {
  const root = path.join(__dirname, '..');
  const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(root, 'src/preload.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');

  assert.match(main, /sandbox: true/);
  assert.doesNotMatch(preload, /require\(['"]\.\//, 'preload sandbox tidak memuat modul lokal');
  for (const channel of ['switch-account', 'add-account', 'rename-account', 'remove-account']) {
    assert.ok(main.includes("'" + channel + "'"), 'IPC ' + channel);
  }
  assert.match(main, /partitionFor\(id\)/, 'sesi per akun dari partition');
  assert.match(main, /accounts\.json/, 'daftar akun tersimpan');
  for (const id of ['tabs', 'addBtn', 'renameBtn', 'removeBtn', 'panel', 'panelInput']) {
    assert.ok(html.includes('id="' + id + '"'), 'elemen ' + id);
    assert.ok(app.includes("$('" + id + "')") || id === 'tabs', 'handler ' + id);
  }
  assert.match(html, /pindai QR dari smartphone/, 'petunjuk QR per akun');
});
