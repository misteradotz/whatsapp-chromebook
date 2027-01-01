'use strict';
// Logika cek + unduh update dari GitHub Releases (bisa diuji tanpa Electron).
const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');

const RELEASES_API = 'https://api.github.com/repos/misteradotz/whatsapp-chromebook/releases/latest';
const RELEASES_PAGE = 'https://github.com/misteradotz/whatsapp-chromebook/releases/latest';

// "v1.2.3" / "1.2.3" -> [1,2,3]; tidak valid -> null
function parseVersion(v) {
  const m = String(v || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function isNewer(latest, current) {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

// Pilih aset installer Linux: AppImage didahulukan, lalu .deb.
function pickAsset(assets) {
  const list = Array.isArray(assets) ? assets : [];
  const byExt = ext => list.find(a => a && typeof a.name === 'string' &&
    a.name.toLowerCase().endsWith(ext) && a.browser_download_url);
  return byExt('.appimage') || byExt('.deb') || null;
}

// Respons API rilis -> info update, atau null bila tidak ada yang lebih baru.
function updateFromRelease(release, currentVersion) {
  if (!release || release.draft || release.prerelease) return null;
  const version = String(release.tag_name || '').replace(/^v/, '');
  if (!isNewer(version, currentVersion)) return null;
  const asset = pickAsset(release.assets);
  return {
    version,
    name: release.name || ('v' + version),
    notes: String(release.body || '').slice(0, 500),
    downloadUrl: asset ? asset.browser_download_url : (release.html_url || RELEASES_PAGE),
    fileName: asset ? asset.name : null,
    size: asset && Number.isFinite(asset.size) ? asset.size : null,
    pageUrl: release.html_url || RELEASES_PAGE
  };
}

// Nama file installer yang aman disimpan lokal (tanpa path traversal).
function safeFileName(name, version) {
  const base = path.basename(String(name || '')).replace(/[^\w.\- ]+/g, '_').trim();
  if (/\.(appimage|deb)$/i.test(base)) return base;
  return 'WhatsApp-Chromebook-' + (version || 'baru') + '.AppImage';
}

function progressPercent(received, total) {
  if (!total || total <= 0) return null;
  return Math.max(0, Math.min(100, Math.floor((received / total) * 100)));
}

// Rencana memasang installer yang sudah terunduh saat restart:
// - berjalan sebagai AppImage + unduhan AppImage: ganti file AppImage lama
//   dengan yang baru lalu jalankan ulang (seperti Scanly mengganti file-nya).
// - selain itu (mis. paket .deb): buka installer-nya dan aplikasi ditutup
//   supaya installer sistem bisa menimpa yang lama.
function installPlan(currentAppImage, downloadedPath) {
  if (currentAppImage && downloadedPath && /\.appimage$/i.test(downloadedPath)) {
    return { mode: 'replace-appimage', target: currentAppImage };
  }
  return { mode: 'open-installer', target: downloadedPath || null };
}

// Unduh installer mengikuti redirect GitHub -> penyimpanan rilis.
// onProgress(received, total) dipanggil selama unduhan berjalan.
// File ditulis ke "<tujuan>.part" dulu, baru diganti nama bila utuh
// (dan ukurannya cocok bila expectedSize diketahui).
function downloadFile(url, destPath, onProgress, expectedSize, redirectsLeft) {
  const left = redirectsLeft == null ? 5 : redirectsLeft;
  return new Promise((resolve, reject) => {
    let parsed;
    try { parsed = new URL(url); } catch (e) { return reject(e); }
    const lib = parsed.protocol === 'http:' ? http : https;
    const req = lib.get(parsed, {
      headers: { 'User-Agent': 'WhatsApp-Chromebook', Accept: 'application/octet-stream' },
      timeout: 30000
    }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (left <= 0) return reject(new Error('terlalu banyak redirect'));
        return resolve(downloadFile(new URL(res.headers.location, parsed).href,
          destPath, onProgress, expectedSize, left - 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error('unduhan gagal: HTTP ' + res.statusCode));
      }
      const total = Number(res.headers['content-length']) || expectedSize || null;
      const partPath = destPath + '.part';
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      const out = fs.createWriteStream(partPath);
      let received = 0;
      let lastPercent = -1;
      const fail = err => { out.destroy(); fs.rm(partPath, { force: true }, () => reject(err)); };
      res.on('data', chunk => {
        received += chunk.length;
        const percent = progressPercent(received, total);
        if (onProgress && percent !== lastPercent) {
          lastPercent = percent;
          onProgress(received, total, percent);
        }
      });
      res.on('error', fail);
      out.on('error', fail);
      res.pipe(out);
      out.on('finish', () => {
        if (expectedSize && received !== expectedSize) {
          return fail(new Error('ukuran unduhan tidak cocok (' + received + ' dari ' + expectedSize + ' byte)'));
        }
        try {
          fs.renameSync(partPath, destPath);
          if (onProgress) onProgress(received, total || received, 100);
          resolve({ path: destPath, bytes: received });
        } catch (err) { fail(err); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout saat mengunduh update')));
    req.on('error', reject);
  });
}

function fetchLatestRelease() {
  return new Promise((resolve, reject) => {
    const req = https.get(RELEASES_API, {
      headers: { 'User-Agent': 'WhatsApp-Chromebook', Accept: 'application/vnd.github+json' },
      timeout: 10000
    }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; if (data.length > 1024 * 1024) req.destroy(new Error('respons terlalu besar')); });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error('GitHub HTTP ' + res.statusCode));
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

// -> info update | null (sudah terbaru). Melempar error bila jaringan gagal.
async function checkForUpdate(currentVersion) {
  return updateFromRelease(await fetchLatestRelease(), currentVersion);
}

module.exports = {
  RELEASES_API, RELEASES_PAGE, parseVersion, isNewer, pickAsset, updateFromRelease,
  checkForUpdate, safeFileName, progressPercent, installPlan, downloadFile
};
