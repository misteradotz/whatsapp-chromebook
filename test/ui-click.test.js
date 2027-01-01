'use strict';
// Harness klik: jalankan src/app.js sungguhan dengan DOM palsu dan
// pastikan tombol tab/tambah/ganti nama/hapus benar-benar memanggil IPC.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function fakeElement(id) {
  const el = {
    id: id || '',
    children: [],
    style: {},
    className: '',
    disabled: false,
    value: '',
    placeholder: '',
    title: '',
    onclick: null,
    onkeydown: null,
    _text: '',
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      contains(c) { return this._set.has(c); }
    },
    setAttribute() {},
    appendChild(child) { this.children.push(child); return child; },
    focus() {},
    select() {}
  };
  Object.defineProperty(el, 'textContent', {
    get() { return this._text; },
    set(v) { this._text = String(v); if (v === '') this.children = []; }
  });
  return el;
}

test('tombol tab dan akun bisa diklik', async () => {
  const ids = ['tabs', 'addBtn', 'renameBtn', 'removeBtn', 'reloadBtn', 'privacyBtn', 'clearCacheBtn', 'updateBtn',
    'panel', 'panelText', 'panelInput', 'panelOk', 'panelCancel',
    'banner', 'bannerText', 'bannerBtn', 'bannerClose', 'progressWrap', 'progressBar'];
  const elements = {};
  for (const id of ids) elements[id] = fakeElement(id);
  const calls = [];
  const state = {
    accounts: [
      { id: 'utama', name: 'Akun 1', unread: 2 },
      { id: 'akun-x', name: 'Kerja', unread: 0 }
    ],
    activeId: 'utama',
    update: null,
    updateDismissed: false,
    updateState: { phase: 'idle' },
    privacyMode: false
  };
  const wa = {
    getState: async () => state,
    onState: () => {},
    switchAccount: async id => { calls.push(['switch', id]); return { ...state, activeId: id }; },
    addAccount: async name => { calls.push(['add', name]); return { ...state, ok: true }; },
    renameAccount: async (id, name) => { calls.push(['rename', id, name]); return state; },
    removeAccount: async id => { calls.push(['remove', id]); return { ...state, ok: true }; },
    setPanelOpen: async open => { calls.push(['panel', open]); return state; },
    reload: async () => state,
    togglePrivacy: async () => { calls.push(['privacy']); state.privacyMode = !state.privacyMode; return state; },
    clearCache: async () => { calls.push(['clearCache']); return { ...state, ok: true, freedBytes: 5 * 1024 * 1024 }; },
    checkUpdate: async () => state,
    startUpdate: async () => state,
    restartUpdate: async () => state,
    dismissUpdate: async () => state
  };
  const sandbox = {
    document: {
      addEventListener: () => {},
      getElementById: id => elements[id],
      createElement: () => fakeElement(),
      createTextNode: text => ({ textContent: text })
    },
    window: { wa },
    console,
    setTimeout,
    clearTimeout
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8'), sandbox);
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(elements.tabs.children.length, 2, 'dua tab akun tampil');
  await elements.tabs.children[1].onclick();
  assert.deepEqual(calls.filter(c => c[0] === 'switch'), [['switch', 'akun-x']]);

  await elements.addBtn.onclick();
  assert.ok(elements.panel.classList.contains('show'), 'panel tambah akun terbuka');
  elements.panelInput.value = 'Keluarga';
  await elements.panelOk.onclick();
  assert.deepEqual(calls.filter(c => c[0] === 'add'), [['add', 'Keluarga']]);

  await elements.renameBtn.onclick();
  elements.panelInput.value = 'Pribadi';
  await elements.panelOk.onclick();
  assert.equal(calls.filter(c => c[0] === 'rename').length, 1);

  await elements.removeBtn.onclick();
  await elements.panelOk.onclick();
  assert.equal(calls.filter(c => c[0] === 'remove').length, 1);

  await elements.clearCacheBtn.onclick();
  assert.deepEqual(calls.filter(c => c[0] === 'clearCache'), [['clearCache']],
    'tombol Hapus cache memanggil IPC clear-cache');
  assert.match(elements.privacyBtn.textContent, /Privasi: Mati/, 'Mode Privasi bawaan mati');
  await elements.privacyBtn.onclick();
  assert.deepEqual(calls.filter(c => c[0] === 'privacy'), [['privacy']],
    'tombol Privasi memanggil IPC toggle-privacy');
  assert.match(elements.privacyBtn.textContent, /Privasi: Nyala/);
  assert.equal(elements.privacyBtn.className, 'on');

  assert.match(elements.clearCacheBtn.textContent, /Cache bersih.*5,0 MB/);
  assert.equal(elements.clearCacheBtn.disabled, false, 'tombol aktif lagi setelah selesai');
});

test('hapus cache tidak menyentuh sesi login', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  assert.match(html, /id="clearCacheBtn"[^>]*>🧹 Hapus cache</, 'tombol Hapus cache tampil di bilah atas');
  assert.match(preload, /clearCache: \(\) => ipcRenderer\.invoke\('clear-cache'\)/);
  assert.match(main, /ipcMain\.handle\('clear-cache', \(\) => clearAppCache\(\)\)/);
  const start = main.indexOf('async function clearAppCache()');
  const end = main.indexOf('function watchSessionCookies', start);
  assert.ok(start >= 0 && end > start, 'fungsi clearAppCache ada');
  const body = main.slice(start, end);
  assert.match(body, /ses\.clearCache\(\)/, 'cache HTTP dibersihkan');
  assert.doesNotMatch(body, /clearStorageData|cookies\.(remove|set)|localStorage|indexedDB/i,
    'cookie/storage sesi login tidak disentuh');
});

test('jendela mulai maximize dan bounds dihitung ulang tiap perubahan ukuran', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.match(main, /mainWindow\.maximize\(\)/, 'jendela dimaksimalkan saat dibuka');
  assert.match(main, /show: false/, 'jendela ditampilkan setelah maximize siap');
  assert.match(main, /once\('ready-to-show'/, 'layout dihitung saat jendela siap tampil');
  for (const eventName of ['resize', 'maximize', 'unmaximize', 'restore',
    'enter-full-screen', 'leave-full-screen']) {
    assert.ok(main.includes("'" + eventName + "'"),
      'bounds dihitung ulang pada event ' + eventName);
  }
  assert.match(main, /entry\.view\.setBounds\(bounds\)/,
    'semua tampilan akun diberi bounds penuh yang sama');
  assert.match(main, /contentBounds\(w, h, top\)/,
    'bounds dari ukuran konten jendela saat ini');
});

test('Mode Privasi terpasang di semua akun dan tahan navigasi', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  assert.match(html, /id="privacyBtn"[^>]*>👁 Privasi: Mati</, 'tombol Privasi tampil di bilah atas');
  assert.match(html, /Ctrl\+Shift\+B/, 'shortcut tampil di tooltip');
  assert.match(preload, /togglePrivacy: \(\) => ipcRenderer\.invoke\('toggle-privacy'\)/);
  assert.match(main, /ipcMain\.handle\('toggle-privacy', \(\) => togglePrivacy\(\)\)/);
  assert.match(main, /let privacyMode = false/, 'bawaan mati');
  assert.match(main, /settings\.json/, 'status tersimpan di folder data');
  assert.match(main, /for \(const entry of views\.values\(\)\) applyPrivacy\(entry\)/,
    'berlaku semua akun');
  for (const eventName of ['dom-ready', 'did-finish-load', 'did-navigate', 'did-navigate-in-page']) {
    assert.ok(main.includes("'" + eventName + "'"),
      'dipasang ulang pada ' + eventName);
  }
  assert.match(main, /before-input-event/, 'shortcut Ctrl+Shift+B di jendela');
  assert.match(main, /body: privacyMode \? 'File tersimpan di Downloads\.'/,
    'notifikasi unduhan generik saat privasi nyala');
});
