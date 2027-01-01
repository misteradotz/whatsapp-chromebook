'use strict';
// WhatsApp Chromebook: jendela sendiri berisi WhatsApp Web, ringan untuk
// Chromebook. Bisa lebih dari satu akun: tiap akun tab dan sesi login
// sendiri, pindai QR dari smartphone akun itu masing-masing. Sesi login
// persisten (tidak pindai QR ulang setelah restart/update), ikon menu
// Linux/rak lewat install.sh, update seperti Scanly (banner -> klik
// Update -> progress -> Restart).
const { app, BrowserWindow, WebContentsView, session, ipcMain, shell, Menu, Notification } = require('electron');
const fs = require('fs');
const path = require('path');
const { migrateUserData } = require('./userdata');
const { persistentDetails } = require('./session-persist');
const { checkForUpdate, downloadFile, safeFileName, installPlan } = require('./update');
const { WHATSAPP_URL, chromeUserAgent, isInternalUrl, unreadFromTitle, contentBounds, privacyInjectionScript } = require('./logic');
const {
  normalizeState, partitionFor, addAccount, renameAccount, switchAccount, removeAccount
} = require('./accounts');

// Folder data dipaku sebelum Electron membaca userData, supaya sesi
// login tidak "reset" karena beda cara buka atau update.
try {
  const plan = migrateUserData(app.getPath('appData'));
  app.setPath('userData', plan.dir);
} catch (_) { /* pakai bawaan Electron bila gagal */ }

// Ringan di Chromebook: satu jendela, tanpa proses latar tambahan.
// Akselerasi GPU dimatikan agar hemat memori di perangkat lemah;
// WhatsApp Web tetap lancar untuk chat. Tampilan web dibuat per akun
// hanya setelah akun itu dibuka, lalu tetap hidup tersembunyi supaya
// pesan akun lain tetap masuk.
app.disableHardwareAcceleration();

const HEADER_HEIGHT = 44;
const PANEL_HEIGHT = 46;
let mainWindow = null;
let accountState = normalizeState(null);
let panelOpen = false;
const views = new Map(); // id akun -> { view, unread }
const configuredSessions = new Set();
let pendingUpdate = null;
let updateDismissed = false;
let updateState = { phase: 'idle', percent: null, fileName: null, error: null };
let downloadedPath = null;
let quitting = false;
let clearingCache = false;
let privacyMode = false; // Mode Privasi: blur chat, bawaan mati

function publicState() {
  return {
    version: app.getVersion(),
    accounts: accountState.accounts.map(a => ({
      id: a.id,
      name: a.name,
      unread: views.has(a.id) ? views.get(a.id).unread : 0
    })),
    activeId: accountState.activeId,
    privacyMode,
    update: pendingUpdate,
    updateDismissed,
    updateState
  };
}

// Daftar akun disimpan di folder data tetap, terpisah dari sesi login
// tiap akun, supaya tab dan akun aktif pulih setelah restart/update.
function accountsFile() {
  return path.join(app.getPath('userData'), 'accounts.json');
}

function loadAccounts() {
  try {
    accountState = normalizeState(JSON.parse(fs.readFileSync(accountsFile(), 'utf8')));
  } catch (_) {
    accountState = normalizeState(null);
  }
  return accountState;
}

function saveAccounts() {
  try {
    fs.mkdirSync(path.dirname(accountsFile()), { recursive: true });
    const tmp = accountsFile() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(accountState, null, 2));
    fs.renameSync(tmp, accountsFile());
  } catch (_) { /* abaikan, akun tetap jalan sesi ini */ }
}

// Pengaturan aplikasi (Mode Privasi) disimpan di folder data tetap,
// terpisah dari sesi login, supaya statusnya pulih setelah restart.
function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings() {
  try {
    const data = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    privacyMode = !!(data && data.privacyMode);
  } catch (_) {
    privacyMode = false;
  }
  return privacyMode;
}

function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    const tmp = settingsFile() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ privacyMode }, null, 2));
    fs.renameSync(tmp, settingsFile());
  } catch (_) { /* abaikan, pengaturan tetap jalan sesi ini */ }
}

// Pasang Mode Privasi ke satu tampilan akun. Injeksi CSS saja di
// halaman WhatsApp Web itu sendiri; sesi login tidak disentuh dan isi
// chat tidak dibaca/dikirim ke mana pun.
function applyPrivacy(entry) {
  if (!entry || entry.view.webContents.isDestroyed()) return;
  entry.view.webContents
    .executeJavaScript(privacyInjectionScript(privacyMode), true)
    .catch(() => { /* halaman belum siap; dipasang lagi saat dom-ready */ });
}

function applyPrivacyAll() {
  for (const entry of views.values()) applyPrivacy(entry);
}

function togglePrivacy() {
  privacyMode = !privacyMode;
  saveSettings();
  applyPrivacyAll();
  return sendState();
}

// Ctrl+Shift+B menyalakan/mematikan Mode Privasi dari mana pun fokusnya
// (bilah atas maupun area WhatsApp). Ditangani per-jendela, bukan
// shortcut global sistem.
function watchPrivacyShortcut(webContents) {
  webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.control && input.shift &&
        String(input.key || '').toLowerCase() === 'b') {
      event.preventDefault();
      togglePrivacy();
    }
  });
}

function sendState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('state', publicState());
  }
  return publicState();
}

function layout() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const [w, h] = mainWindow.getContentSize();
  const bannerOpen = updateState.phase !== 'idle' || (pendingUpdate && !updateDismissed);
  const top = HEADER_HEIGHT + (panelOpen ? PANEL_HEIGHT : 0) + (bannerOpen ? 34 : 0);
  const bounds = contentBounds(w, h, top);
  for (const [id, entry] of views) {
    // Semua tampilan diberi bounds penuh yang sama (yang tidak aktif
    // disembunyikan), jadi pindah akun tidak pernah tampil setengah
    // jendela. Area WhatsApp selalu selebar sisa jendela di bawah
    // bilah atas, tanpa ruang kosong di kanan.
    entry.view.setBounds(bounds);
    entry.view.setVisible(id === accountState.activeId);
  }
}

// ChromeOS kadang memaksimalkan/mengubah ukuran jendela Linux tanpa
// event resize yang ukurannya sudah final, sehingga bounds lama
// (mis. lebar awal 1100) tertinggal dan ada ruang kosong di kanan.
// Jadwalkan layout ulang segera + sesaat kemudian agar ukuran final
// dari window manager selalu terbaca.
let layoutTimers = [];
function scheduleLayout() {
  layout();
  for (const timer of layoutTimers) clearTimeout(timer);
  layoutTimers = [0, 60, 250].map(ms => {
    const timer = setTimeout(layout, ms);
    if (timer.unref) timer.unref();
    return timer;
  });
}

function totalUnread() {
  let total = 0;
  for (const entry of views.values()) total += entry.unread || 0;
  return total;
}

// --- Sesi persisten ---------------------------------------------------
// Cookie sesi WhatsApp diubah jadi persisten begitu muncul, lalu semua
// cookie/storage ditulis ke disk sebelum keluar/restart update.
async function persistSessionCookies(ses) {
  try {
    const cookies = await ses.cookies.get({});
    for (const cookie of cookies) {
      const details = persistentDetails(cookie);
      if (details) { try { await ses.cookies.set(details); } catch (_) { /* abaikan */ } }
    }
  } catch (_) { /* abaikan */ }
}

function sessionFor(id) {
  const partition = partitionFor(id);
  return partition ? session.fromPartition(partition) : session.defaultSession;
}

async function flushSession() {
  // Semua akun ditulis ke disk, bukan hanya yang sedang aktif.
  const sessions = new Set([session.defaultSession]);
  for (const account of accountState.accounts) sessions.add(sessionFor(account.id));
  for (const ses of sessions) {
    await persistSessionCookies(ses);
    try { await ses.cookies.flushStore(); } catch (_) { /* abaikan */ }
    try { ses.flushStorageData(); } catch (_) { /* abaikan */ }
  }
}

// Hapus cache agar tidak lemot: hanya cache HTTP/kode/DNS semua akun
// yang dibersihkan. Cookie, IndexedDB, dan storage sesi login TIDAK
// disentuh (tidak ada clearStorageData di sini), jadi tidak perlu
// pindai QR lagi setelahnya.
async function clearAppCache() {
  if (clearingCache) {
    return { ...publicState(), ok: false, error: 'Cache sedang dihapus, tunggu sebentar.' };
  }
  clearingCache = true;
  try {
    const sessions = new Set([session.defaultSession]);
    for (const account of accountState.accounts) sessions.add(sessionFor(account.id));
    let before = 0;
    let after = 0;
    for (const ses of sessions) {
      try { before += await ses.getCacheSize(); } catch (_) { /* abaikan */ }
      try { await ses.clearCache(); } catch (_) { /* abaikan */ }
      try { await ses.clearCodeCaches({}); } catch (_) { /* abaikan */ }
      try { await ses.clearHostResolverCache(); } catch (_) { /* abaikan */ }
      try { after += await ses.getCacheSize(); } catch (_) { /* abaikan */ }
    }
    // Muat ulang akun aktif supaya halaman memakai cache baru yang bersih.
    const entry = views.get(accountState.activeId);
    if (entry && !entry.view.webContents.isDestroyed()) entry.view.webContents.reload();
    return {
      ...sendState(),
      ok: true,
      cacheBytesBefore: before,
      cacheBytesAfter: after,
      freedBytes: Math.max(0, before - after)
    };
  } finally {
    clearingCache = false;
  }
}

function watchSessionCookies(ses) {
  ses.cookies.on('changed', (_event, cookie, _cause, removed) => {
    if (removed) return;
    const details = persistentDetails(cookie);
    if (details) ses.cookies.set(details).catch(() => {});
  });
}

// --- Akun -------------------------------------------------------------
// Sesi tiap akun disiapkan sekali: User-Agent Chrome, izin hanya untuk
// WhatsApp Web, unduhan ke Downloads, cookie sesi jadi persisten.
function configureSession(id) {
  const ses = sessionFor(id);
  if (configuredSessions.has(ses)) return ses;
  configuredSessions.add(ses);
  ses.setUserAgent(chromeUserAgent(process.versions.chrome));
  watchSessionCookies(ses);
  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents.getURL();
    const allowed = isInternalUrl(url) &&
      ['notifications', 'media', 'clipboard-sanitized-write', 'fullscreen'].includes(permission);
    callback(allowed);
  });
  ses.on('will-download', (_event, item) => {
    const dest = path.join(app.getPath('downloads'), item.getFilename());
    item.setSavePath(dest);
    item.once('done', (_e, state) => {
      if (state === 'completed' && Notification.isSupported()) {
        new Notification({
          title: 'Unduhan selesai',
          // Mode Privasi: nama file bisa berisi petunjuk isi chat.
          body: privacyMode ? 'File tersimpan di Downloads.' : item.getFilename()
        }).show();
      }
    });
  });
  persistSessionCookies(ses);
  return ses;
}

// Tampilan WhatsApp Web per akun. Akun yang belum pernah dibuka belum
// dibuat tampilannya (hemat memori); setelah dibuka tetap hidup
// tersembunyi supaya pesannya tetap masuk dan tidak pindai QR ulang.
function ensureView(id) {
  if (views.has(id)) return views.get(id);
  const partition = partitionFor(id);
  configureSession(id);
  const view = new WebContentsView({
    webPreferences: {
      ...(partition ? { partition } : {}),
      contextIsolation: true,
      nodeIntegration: false,
      // Pesan tetap masuk saat jendela diminimalkan, tanpa tab Chrome.
      backgroundThrottling: false
    }
  });
  const entry = { view, unread: 0 };
  views.set(id, entry);
  if (mainWindow) mainWindow.contentView.addChildView(view);

  const wc = view.webContents;
  wc.setUserAgent(chromeUserAgent(process.versions.chrome));
  watchPrivacyShortcut(wc);
  // Mode Privasi dipasang ulang tiap halaman siap/berpindah, supaya
  // tahan muat ulang dan navigasi WhatsApp Web (SPA maupun penuh).
  for (const eventName of ['dom-ready', 'did-finish-load', 'did-navigate', 'did-navigate-in-page']) {
    wc.on(eventName, () => applyPrivacy(entry));
  }

  // Tautan luar WhatsApp dibuka di browser biasa, jendela tetap fokus.
  wc.setWindowOpenHandler(({ url }) => {
    if (isInternalUrl(url)) return { action: 'allow' };
    shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (event, url) => {
    if (!isInternalUrl(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  // Lencana pesan belum dibaca per akun dari judul "(3) WhatsApp";
  // lencana ikon adalah total semua akun.
  wc.on('page-title-updated', (_event, title) => {
    entry.unread = unreadFromTitle(title);
    try { app.setBadgeCount(totalUnread()); } catch (_) { /* abaikan */ }
    sendState();
  });

  wc.loadURL(WHATSAPP_URL);
  return entry;
}

function activateAccount(id) {
  accountState = switchAccount(accountState, id);
  saveAccounts();
  ensureView(accountState.activeId);
  layout();
  return sendState();
}

// --- Jendela ----------------------------------------------------------
function createWindow() {
  loadAccounts();
  loadSettings();
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 640,
    minHeight: 480,
    title: 'WhatsApp Chromebook',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    backgroundColor: '#075e54',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  watchPrivacyShortcut(mainWindow.webContents);
  ensureView(accountState.activeId);
  // Mulai dalam keadaan maximize memenuhi layar Chromebook; area
  // WhatsApp mengikuti ukuran finalnya, bukan lebar awal 1100.
  mainWindow.maximize();
  layout();
  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.maximize();
    mainWindow.show();
    scheduleLayout();
  });
  mainWindow.webContents.once('did-finish-load', scheduleLayout);
  // Semua perubahan ukuran/keadaan jendela menghitung ulang bounds.
  for (const eventName of [
    'resize', 'maximize', 'unmaximize', 'restore', 'show',
    'enter-full-screen', 'leave-full-screen'
  ]) {
    mainWindow.on(eventName, scheduleLayout);
  }

  mainWindow.on('close', event => {
    if (quitting) return;
    event.preventDefault();
    quitting = true;
    flushSession().finally(() => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.destroy();
      app.quit();
    });
  });
  mainWindow.on('closed', () => { mainWindow = null; views.clear(); });
}

// --- Update seperti Scanly -------------------------------------------
async function runUpdateCheck(manual) {
  try {
    const info = await checkForUpdate(app.getVersion());
    if (info && (!pendingUpdate || pendingUpdate.version !== info.version)) {
      pendingUpdate = info;
      updateDismissed = false;
      if (Notification.isSupported()) {
        new Notification({
          title: 'WhatsApp Chromebook v' + info.version + ' tersedia',
          body: 'Buka aplikasi lalu klik Update untuk memasangnya.'
        }).show();
      }
    } else if (info) {
      pendingUpdate = info;
    }
    layout();
    return { ...sendState(), ok: true };
  } catch (err) {
    if (manual) console.error('Cek update gagal:', err.message);
    return { ...publicState(), ok: false, error: err.message };
  }
}

// Klik Update: unduh installer baru di dalam aplikasi dengan progress,
// file ".part" dulu dan ukuran diverifikasi (lihat update.js).
async function startUpdate() {
  if (!pendingUpdate || updateState.phase === 'downloading') return publicState();
  if (!pendingUpdate.fileName) { // rilis tanpa aset installer: buka halamannya
    shell.openExternal(pendingUpdate.pageUrl);
    return publicState();
  }
  const fileName = safeFileName(pendingUpdate.fileName, pendingUpdate.version);
  const dest = path.join(app.getPath('userData'), 'updates', fileName);
  updateState = { phase: 'downloading', percent: 0, fileName, error: null };
  layout();
  sendState();
  try {
    const result = await downloadFile(pendingUpdate.downloadUrl, dest,
      (_received, _total, percent) => {
        updateState = { ...updateState, percent };
        sendState();
      }, pendingUpdate.size);
    downloadedPath = result.path;
    updateState = { phase: 'downloaded', percent: 100, fileName, error: null };
    if (Notification.isSupported()) {
      new Notification({
        title: 'Update WhatsApp Chromebook siap',
        body: 'Klik Restart Sekarang di aplikasi untuk memasang v' + pendingUpdate.version + '.'
      }).show();
    }
  } catch (err) {
    updateState = { phase: 'error', percent: null, fileName, error: err.message };
  }
  layout();
  return sendState();
}

// Klik Restart: pasang installer yang sudah terunduh. Berjalan sebagai
// AppImage -> file lama diganti yang baru lalu dijalankan ulang; selain
// itu installer sistem dibuka. Sesi login tidak disentuh.
async function restartToInstall() {
  const plan = installPlan(process.env.APPIMAGE, downloadedPath);
  await flushSession(); // sesi login ditulis ke disk sebelum restart
  quitting = true;
  if (plan.mode === 'replace-appimage') {
    try {
      const tmp = plan.target + '.new';
      fs.copyFileSync(downloadedPath, tmp);
      fs.chmodSync(tmp, 0o755);
      fs.renameSync(tmp, plan.target);
      app.relaunch({ execPath: plan.target });
      app.exit(0);
      return publicState();
    } catch (err) {
      quitting = false;
      updateState = { ...updateState, phase: 'error', error: 'Gagal mengganti AppImage: ' + err.message };
      return sendState();
    }
  }
  const err = downloadedPath ? await shell.openPath(downloadedPath) : 'installer belum terunduh';
  if (err) {
    quitting = false;
    updateState = { ...updateState, phase: 'error', error: 'Gagal membuka installer: ' + err };
    return sendState();
  }
  app.quit();
  return publicState();
}

ipcMain.handle('get-state', () => publicState());
ipcMain.handle('reload-whatsapp', () => {
  const entry = views.get(accountState.activeId);
  if (entry) entry.view.webContents.reload();
  return publicState();
});
ipcMain.handle('clear-cache', () => clearAppCache());
ipcMain.handle('toggle-privacy', () => togglePrivacy());
ipcMain.handle('switch-account', (_event, id) => activateAccount(String(id || '')));
ipcMain.handle('add-account', (_event, name) => {
  const result = addAccount(accountState, name);
  if (result.error) return { ...publicState(), ok: false, error: result.error };
  accountState = result.state;
  saveAccounts();
  ensureView(result.account.id); // langsung tampil QR akun baru
  layout();
  return { ...sendState(), ok: true };
});
ipcMain.handle('rename-account', (_event, id, name) => {
  accountState = renameAccount(accountState, String(id || ''), name);
  saveAccounts();
  return sendState();
});
ipcMain.handle('remove-account', async (_event, id) => {
  const result = removeAccount(accountState, String(id || ''));
  if (result.error) return { ...publicState(), ok: false, error: result.error };
  const removedId = result.removed.id;
  const entry = views.get(removedId);
  if (entry) {
    try { mainWindow.contentView.removeChildView(entry.view); } catch (_) { /* abaikan */ }
    try { entry.view.webContents.close(); } catch (_) { /* abaikan */ }
    views.delete(removedId);
  }
  accountState = result.state;
  saveAccounts();
  // Sesi login akun yang dihapus dibersihkan supaya tidak tertinggal.
  try {
    const ses = sessionFor(removedId);
    await ses.clearStorageData();
    await ses.cookies.flushStore();
  } catch (_) { /* abaikan */ }
  ensureView(accountState.activeId);
  try { app.setBadgeCount(totalUnread()); } catch (_) { /* abaikan */ }
  layout();
  return { ...sendState(), ok: true };
});
ipcMain.handle('set-panel-open', (_event, open) => {
  panelOpen = !!open;
  layout();
  return publicState();
});
ipcMain.handle('check-update', () => runUpdateCheck(true));
ipcMain.handle('start-update', () => startUpdate());
ipcMain.handle('restart-update', () => restartToInstall());
ipcMain.handle('dismiss-update', () => {
  updateDismissed = true;
  layout();
  return sendState();
});

// Satu jendela saja: klik ikon lagi memfokuskan jendela yang sudah ada.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      scheduleLayout();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    createWindow();
    runUpdateCheck(false); // cek update otomatis saat aplikasi dibuka
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('before-quit', () => { flushSession(); });
  app.on('window-all-closed', () => app.quit());
}
