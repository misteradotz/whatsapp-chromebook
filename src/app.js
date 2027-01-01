'use strict';
const $ = id => document.getElementById(id);
let lastState = null;
let panelMode = null; // 'add' | 'rename' | 'remove'

function activeAccount() {
  if (!lastState || !lastState.accounts) return null;
  return lastState.accounts.find(a => a.id === lastState.activeId) || lastState.accounts[0] || null;
}

function renderTabs(state) {
  const tabs = $('tabs');
  tabs.textContent = '';
  for (const account of state.accounts || []) {
    const btn = document.createElement('button');
    btn.className = 'tab' + (account.id === state.activeId ? ' active' : '');
    btn.setAttribute('role', 'tab');
    btn.title = account.name + (account.id === state.activeId ? ' (aktif)' : ' — klik untuk pindah akun');
    btn.appendChild(document.createTextNode(account.name));
    if (account.unread > 0) {
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = account.unread > 99 ? '99+' : String(account.unread);
      btn.appendChild(badge);
    }
    btn.onclick = async () => render(await window.wa.switchAccount(account.id));
    tabs.appendChild(btn);
  }
  $('removeBtn').disabled = !state.accounts || state.accounts.length <= 1;
}

function render(state) {
  if (!state) return;
  lastState = state;
  renderTabs(state);
  const privacyBtn = $('privacyBtn');
  if (privacyBtn) {
    const on = !!state.privacyMode;
    privacyBtn.textContent = on ? '👁 Privasi: Nyala' : '👁 Privasi: Mati';
    privacyBtn.className = on ? 'on' : '';
    if (privacyBtn.setAttribute) privacyBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  const banner = $('banner');
  const text = $('bannerText');
  const btn = $('bannerBtn');
  const progressWrap = $('progressWrap');
  const progressBar = $('progressBar');
  const update = state.update;
  const us = state.updateState || { phase: 'idle' };
  progressWrap.classList.remove('show');
  btn.disabled = false;
  btn.style.display = '';
  $('bannerClose').style.display = '';

  if (us.phase === 'downloading') {
    banner.classList.add('show');
    text.textContent = 'Mengunduh update' + (update ? ' v' + update.version : '') +
      '… ' + (us.percent == null ? '' : us.percent + '%');
    progressWrap.classList.add('show');
    progressBar.style.width = (us.percent || 0) + '%';
    btn.style.display = 'none';
    $('bannerClose').style.display = 'none';
  } else if (us.phase === 'downloaded') {
    banner.classList.add('show');
    text.textContent = 'Update siap dipasang. Semua sesi WhatsApp tetap aman, tidak perlu pindai QR lagi.';
    btn.textContent = '↻ Restart Sekarang';
    btn.onclick = () => window.wa.restartUpdate();
  } else if (us.phase === 'error') {
    banner.classList.add('show');
    text.textContent = 'Update gagal: ' + (us.error || 'tidak diketahui') + '. Aplikasi lama tetap bisa dipakai.';
    btn.textContent = 'Coba Update Lagi';
    btn.onclick = () => window.wa.startUpdate();
  } else if (update && !state.updateDismissed) {
    banner.classList.add('show');
    text.textContent = 'Versi baru v' + update.version + ' tersedia.';
    btn.textContent = '⬆ Update Sekarang';
    btn.onclick = () => window.wa.startUpdate();
  } else {
    banner.classList.remove('show');
  }
}

// Panel kecil di bawah bilah atas untuk tambah/ganti nama/hapus akun.
// Panel ini menggeser tampilan WhatsApp ke bawah (bukan menutupinya),
// jadi tombolnya selalu bisa diklik.
async function openPanel(mode) {
  panelMode = mode;
  const account = activeAccount();
  const input = $('panelInput');
  const ok = $('panelOk');
  ok.className = '';
  if (mode === 'add') {
    $('panelText').textContent = 'Nama akun baru, lalu pindai QR dari smartphone akun itu:';
    input.style.display = '';
    input.value = '';
    input.placeholder = 'Contoh: Akun 2';
    ok.textContent = 'Tambah & tampilkan QR';
  } else if (mode === 'rename') {
    $('panelText').textContent = 'Nama baru untuk akun ini:';
    input.style.display = '';
    input.value = account ? account.name : '';
    input.placeholder = 'Nama akun';
    ok.textContent = 'Simpan nama';
  } else {
    $('panelText').textContent = 'Hapus akun "' + (account ? account.name : '') +
      '"? Sesi login akun ini dibersihkan, akun lain tidak terpengaruh.';
    input.style.display = 'none';
    ok.textContent = 'Hapus akun ini';
    ok.className = 'danger';
  }
  $('panel').classList.add('show');
  await window.wa.setPanelOpen(true);
  if (input.style.display !== 'none') { input.focus(); input.select(); }
}

async function closePanel() {
  panelMode = null;
  $('panel').classList.remove('show');
  await window.wa.setPanelOpen(false);
}

async function submitPanel() {
  const account = activeAccount();
  const name = $('panelInput').value;
  let state = null;
  if (panelMode === 'add') state = await window.wa.addAccount(name);
  else if (panelMode === 'rename' && account) state = await window.wa.renameAccount(account.id, name);
  else if (panelMode === 'remove' && account) state = await window.wa.removeAccount(account.id);
  await closePanel();
  if (state) {
    render(state);
    if (state.ok === false && state.error) {
      $('panelText').textContent = state.error;
      $('panelInput').style.display = 'none';
      $('panelOk').textContent = 'Tutup';
      panelMode = 'message';
      $('panel').classList.add('show');
      await window.wa.setPanelOpen(true);
    }
  }
}

$('addBtn').onclick = () => openPanel('add');
$('renameBtn').onclick = () => openPanel('rename');
$('removeBtn').onclick = () => openPanel('remove');
$('panelOk').onclick = () => (panelMode === 'message' ? closePanel() : submitPanel());
$('panelCancel').onclick = () => closePanel();
$('panelInput').onkeydown = event => {
  if (event.key === 'Enter') submitPanel();
  if (event.key === 'Escape') closePanel();
};
$('reloadBtn').onclick = () => window.wa.reload();
$('privacyBtn').onclick = async () => render(await window.wa.togglePrivacy());
document.addEventListener('keydown', event => {
  if (event.ctrlKey && event.shiftKey && String(event.key || '').toLowerCase() === 'b') {
    event.preventDefault();
    window.wa.togglePrivacy().then(render);
  }
});
function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return '';
  if (bytes < 1024 * 1024) return ' (' + Math.round(bytes / 1024) + ' KB)';
  return ' (' + (bytes / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB)';
}
let clearCacheTimer = null;
$('clearCacheBtn').onclick = async () => {
  const btn = $('clearCacheBtn');
  if (btn.disabled) return;
  clearTimeout(clearCacheTimer);
  btn.disabled = true;
  btn.textContent = '🧹 Menghapus…';
  try {
    const state = await window.wa.clearCache();
    if (state) render(state);
    if (state && state.ok === false) throw new Error(state.error || 'gagal');
    btn.textContent = '✓ Cache bersih' + formatBytes(state && state.freedBytes);
    btn.title = 'Cache sudah dihapus. Sesi login tetap aman, tidak perlu pindai QR lagi.';
  } catch (err) {
    btn.textContent = '⚠ Gagal hapus cache';
    btn.title = 'Hapus cache gagal: ' + (err && err.message ? err.message : err) +
      '. Sesi login tidak terpengaruh.';
  } finally {
    btn.disabled = false;
    clearCacheTimer = setTimeout(() => {
      btn.textContent = '🧹 Hapus cache';
      btn.title = 'Hapus cache semua akun agar tidak lemot — sesi login tetap aman, tidak perlu pindai QR lagi';
    }, 4000);
    if (clearCacheTimer && clearCacheTimer.unref) clearCacheTimer.unref();
  }
};
$('updateBtn').onclick = async () => {
  $('updateBtn').disabled = true;
  try { render(await window.wa.checkUpdate()); }
  finally { $('updateBtn').disabled = false; }
};
$('bannerClose').onclick = async () => render(await window.wa.dismissUpdate());

window.wa.onState(render);
window.wa.getState().then(render);
