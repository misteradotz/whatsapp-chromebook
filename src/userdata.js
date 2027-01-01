'use strict';
// Folder data aplikasi dipaku ke satu nama tetap, apa pun cara aplikasi
// dibuka (npm start, shortcut hasil install.sh, AppImage, .deb) dan apa
// pun perubahan nama/productName pada update berikutnya. Tanpa ini
// Electron menurunkan folder userData dari nama aplikasi; bila nama itu
// berubah antar-versi, sesi login WhatsApp terasa "reset" dan QR harus
// dipindai ulang padahal data lama masih ada di folder sebelah.
const fs = require('fs');
const path = require('path');

const STABLE_DIR_NAME = 'whatsapp-chromebook';
const LEGACY_DIR_NAMES = ['WhatsApp Chromebook', 'whatsapp-chromebook-linux'];

// Penanda folder yang benar-benar berisi sesi WhatsApp Web.
const SESSION_MARKERS = ['IndexedDB', 'Local Storage', 'Cookies', 'Partitions'];

function scoreDir(dir) {
  let score = 0;
  for (const marker of SESSION_MARKERS) {
    try {
      const entries = fs.readdirSync(path.join(dir, marker));
      if (entries.length) score += 10;
    } catch (_) {
      try { if (fs.statSync(path.join(dir, marker)).isFile()) score += 10; } catch (__) { /* tidak ada */ }
    }
  }
  return score;
}

// Tentukan folder data tetap dan folder lama yang perlu dimigrasi.
// Migrasi hanya bila folder tetap belum punya sesi yang lebih baik;
// data di folder tetap tidak pernah ditimpa.
function planUserData(appDataDir) {
  const stable = path.join(appDataDir, STABLE_DIR_NAME);
  const stableScore = scoreDir(stable);
  let best = null;
  for (const name of LEGACY_DIR_NAMES) {
    const dir = path.join(appDataDir, name);
    if (dir === stable) continue;
    const score = scoreDir(dir);
    if (score > 0 && (!best || score > best.score)) best = { dir, score };
  }
  const migrateFrom = best && best.score > stableScore ? best.dir : null;
  return { dir: stable, migrateFrom };
}

// Salin folder lama ke folder tetap (tanpa menghapus folder lama, tanpa
// menimpa file yang sudah ada di folder tetap).
function migrateUserData(appDataDir) {
  const plan = planUserData(appDataDir);
  fs.mkdirSync(plan.dir, { recursive: true });
  if (plan.migrateFrom) {
    fs.cpSync(plan.migrateFrom, plan.dir, {
      recursive: true, force: false, errorOnExist: false
    });
  }
  return plan;
}

module.exports = { STABLE_DIR_NAME, LEGACY_DIR_NAMES, planUserData, migrateUserData, scoreDir };
