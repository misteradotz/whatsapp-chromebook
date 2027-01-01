'use strict';
// Daftar akun WhatsApp Chromebook (logika murni, bisa diuji tanpa
// Electron). Tiap akun punya sesi login sendiri: akun pertama memakai
// sesi bawaan aplikasi (login lama tetap terbawa, tidak pindai QR
// ulang), akun berikutnya memakai partition persisten sendiri-sendiri
// sehingga tiap akun memindai QR dari smartphone-nya masing-masing dan
// tidak saling menimpa.

const MAX_ACCOUNTS = 8; // jaga tetap ringan di Chromebook lemah
const MAX_NAME = 30;
const FIRST_ACCOUNT_ID = 'utama';

function cleanName(name, fallback) {
  const cleaned = String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  return cleaned || fallback || 'Akun';
}

function defaultState() {
  return {
    accounts: [{ id: FIRST_ACCOUNT_ID, name: 'Akun 1' }],
    activeId: FIRST_ACCOUNT_ID
  };
}

function validId(id) {
  return typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,40}$/.test(id);
}

// Rapikan state dari disk; data rusak/kosong kembali ke satu akun utama.
function normalizeState(raw) {
  if (!raw || !Array.isArray(raw.accounts) || !raw.accounts.length) return defaultState();
  const seen = new Set();
  const accounts = [];
  for (const item of raw.accounts) {
    if (!item || !validId(item.id) || seen.has(item.id)) continue;
    seen.add(item.id);
    accounts.push({ id: item.id, name: cleanName(item.name, 'Akun ' + (accounts.length + 1)) });
    if (accounts.length >= MAX_ACCOUNTS) break;
  }
  if (!accounts.length) return defaultState();
  const activeId = accounts.some(a => a.id === raw.activeId) ? raw.activeId : accounts[0].id;
  return { accounts, activeId };
}

// Partition sesi Electron untuk akun ini. Akun utama memakai sesi
// bawaan (null) supaya login yang sudah ada tidak hilang; akun lain
// partition persisten terpisah.
function partitionFor(id) {
  return id === FIRST_ACCOUNT_ID ? null : 'persist:wa-' + id;
}

function nextAccountName(accounts) {
  const names = new Set((accounts || []).map(a => a.name));
  let n = (accounts || []).length + 1;
  while (names.has('Akun ' + n)) n += 1;
  return 'Akun ' + n;
}

function makeAccountId(now, taken) {
  const base = 'akun-' + Number(now || Date.now()).toString(36);
  let id = base;
  let suffix = 2;
  while (taken && taken.has(id)) { id = base + '-' + suffix; suffix += 1; }
  return id;
}

// Tambah akun baru dan jadikan aktif (langsung tampil QR untuk dipindai
// dari smartphone akun itu). Gagal bila sudah mencapai batas.
function addAccount(state, name, now) {
  const current = normalizeState(state);
  if (current.accounts.length >= MAX_ACCOUNTS) {
    return { state: current, account: null, error: 'Maksimal ' + MAX_ACCOUNTS + ' akun agar tetap ringan.' };
  }
  const account = {
    id: makeAccountId(now, new Set(current.accounts.map(a => a.id))),
    name: cleanName(name, nextAccountName(current.accounts))
  };
  return {
    state: { accounts: [...current.accounts, account], activeId: account.id },
    account,
    error: null
  };
}

function renameAccount(state, id, name) {
  const current = normalizeState(state);
  const accounts = current.accounts.map(a =>
    a.id === id ? { ...a, name: cleanName(name, a.name) } : a);
  return { accounts, activeId: current.activeId };
}

function switchAccount(state, id) {
  const current = normalizeState(state);
  if (!current.accounts.some(a => a.id === id)) return current;
  return { accounts: current.accounts, activeId: id };
}

// Hapus akun; akun terakhir tidak boleh dihapus. Bila yang dihapus
// sedang aktif, pindah ke akun tetangga.
function removeAccount(state, id) {
  const current = normalizeState(state);
  if (current.accounts.length <= 1) {
    return { state: current, removed: null, error: 'Minimal satu akun harus tetap ada.' };
  }
  const index = current.accounts.findIndex(a => a.id === id);
  if (index < 0) return { state: current, removed: null, error: 'Akun tidak ditemukan.' };
  const removed = current.accounts[index];
  const accounts = current.accounts.filter(a => a.id !== id);
  const activeId = current.activeId === id
    ? accounts[Math.min(index, accounts.length - 1)].id
    : current.activeId;
  return { state: { accounts, activeId }, removed, error: null };
}

module.exports = {
  MAX_ACCOUNTS, MAX_NAME, FIRST_ACCOUNT_ID,
  cleanName, defaultState, normalizeState, partitionFor,
  nextAccountName, addAccount, renameAccount, switchAccount, removeAccount
};
