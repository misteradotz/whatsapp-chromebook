'use strict';
// Logika murni WhatsApp Chromebook (bisa diuji tanpa Electron).

const WHATSAPP_URL = 'https://web.whatsapp.com/';

// WhatsApp Web menolak browser yang dianggap terlalu tua, jadi User-Agent
// memakai versi Chrome bawaan Electron yang sedang berjalan supaya selalu
// terbaca sebagai Chrome Linux terbaru.
function chromeUserAgent(chromeVersion) {
  const version = String(chromeVersion || '').trim() || '131.0.0.0';
  return 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/' +
    version + ' Safari/537.36';
}

function hostOf(url) {
  try { return new URL(String(url || '')).hostname.toLowerCase(); } catch (_) { return ''; }
}

// Halaman yang boleh tetap dibuka di dalam aplikasi: WhatsApp Web dan
// halaman login/QR-nya. Tautan lain (kiriman chat, dll.) dibuka di
// browser biasa supaya jendela aplikasi tetap ringan dan fokus.
function isInternalUrl(url) {
  const host = hostOf(url);
  return host === 'web.whatsapp.com' || host === 'whatsapp.com' ||
    host.endsWith('.whatsapp.com') || host.endsWith('.whatsapp.net');
}

// Judul tab WhatsApp Web berbentuk "(3) WhatsApp" saat ada pesan belum
// dibaca. Ambil angkanya untuk lencana ikon.
function unreadFromTitle(title) {
  const m = String(title || '').match(/^\((\d+)\)/);
  return m ? Number(m[1]) : 0;
}

// Bounds area WhatsApp: selalu memenuhi sisa jendela di bawah bilah
// atas (+ panel akun / banner update bila terbuka), selebar jendela
// penuh. Dihitung dari ukuran konten jendela saat ini, jadi benar
// saat buka pertama, maximize, resize, dan panel dibuka/ditutup.
function contentBounds(contentWidth, contentHeight, topOffset) {
  const width = Math.max(0, Math.floor(Number(contentWidth) || 0));
  const height = Math.max(0, Math.floor(Number(contentHeight) || 0));
  const top = Math.min(height, Math.max(0, Math.floor(Number(topOffset) || 0)));
  return { x: 0, y: top, width, height: height - top };
}

// --- Mode Privasi -----------------------------------------------------
// Blur isi WhatsApp Web saat layar bisa terlihat orang lain: daftar chat
// (nama kontak + pratinjau + foto profil), isi pesan dan media di dalam
// percakapan, serta nama/foto kontak di kepala percakapan. Arahkan
// kursor (hover) atau fokus/klik ke satu chat/pesan untuk memperjelasnya
// sementara; lepas kursor, buram lagi.
//
// Selector sengaja dibatasi ke #pane-side (daftar chat) dan #main
// (percakapan) supaya layar QR login (di luar keduanya) tetap jelas dan
// bisa dipindai, dan kotak ketik pesan di footer #main tetap jelas agar
// bisa mengetik. Tidak ada selector img/canvas global.
const PRIVACY_CSS = `
html.wa-privacy #pane-side [data-testid="cell-frame-container"],
html.wa-privacy #main .message-in,
html.wa-privacy #main .message-out,
html.wa-privacy #main [data-testid="msg-container"],
html.wa-privacy #main header img,
html.wa-privacy #main header span[title],
html.wa-privacy [data-testid="media-viewer"] img,
html.wa-privacy [data-testid="media-viewer"] video {
  filter: blur(7px) !important;
  transition: filter .15s ease;
}
html.wa-privacy #pane-side [data-testid="cell-frame-container"]:hover,
html.wa-privacy #pane-side [data-testid="cell-frame-container"]:focus-within,
html.wa-privacy #pane-side [data-testid="cell-frame-container"]:active,
html.wa-privacy #main .message-in:hover,
html.wa-privacy #main .message-out:hover,
html.wa-privacy #main .message-in:focus-within,
html.wa-privacy #main .message-out:focus-within,
html.wa-privacy #main [data-testid="msg-container"]:hover,
html.wa-privacy #main [data-testid="msg-container"]:focus-within,
html.wa-privacy #main header:hover img,
html.wa-privacy #main header:hover span[title],
html.wa-privacy [data-testid="media-viewer"]:hover img,
html.wa-privacy [data-testid="media-viewer"]:hover video {
  filter: none !important;
}
`;

// Skrip injeksi ke tampilan WhatsApp Web. Idempotent: memasang/memperbarui
// satu <style> dan menyalakan/mematikan kelas di <html>, jadi aman
// dipasang ulang tiap dom-ready/navigasi/pindah akun. Tidak membaca atau
// mengirim isi chat ke mana pun; hanya CSS di halaman itu sendiri.
//
// Sekalian bungkus Notification halaman: saat Mode Privasi nyala,
// notifikasi desktop WhatsApp Web ditampilkan generik ("WhatsApp /
// Pesan baru") tanpa nama pengirim/isi pesan. Saat mati, notifikasi
// diteruskan apa adanya. Izin notifikasi asli tetap diteruskan.
function privacyInjectionScript(enabled) {
  const css = JSON.stringify(PRIVACY_CSS);
  const on = enabled ? 'true' : 'false';
  return `(function () {
  var STYLE_ID = 'wa-chromebook-privacy-style';
  var style = document.getElementById(STYLE_ID);
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    (document.head || document.documentElement).appendChild(style);
  }
  style.textContent = ${css};
  document.documentElement.classList.toggle('wa-privacy', ${on});
  if (!window.__waPrivacyNotificationWrapped && window.Notification) {
    window.__waPrivacyNotificationWrapped = true;
    var OriginalNotification = window.Notification;
    function PrivacyNotification(title, options) {
      if (document.documentElement.classList.contains('wa-privacy')) {
        var safe = {};
        if (options) {
          for (var key in options) safe[key] = options[key];
        }
        safe.body = 'Pesan baru';
        return new OriginalNotification('WhatsApp', safe);
      }
      return new OriginalNotification(title, options);
    }
    PrivacyNotification.prototype = OriginalNotification.prototype;
    try {
      Object.defineProperty(PrivacyNotification, 'permission', {
        get: function () { return OriginalNotification.permission; }
      });
    } catch (e) { PrivacyNotification.permission = OriginalNotification.permission; }
    if (OriginalNotification.requestPermission) {
      PrivacyNotification.requestPermission = function () {
        return OriginalNotification.requestPermission.apply(OriginalNotification, arguments);
      };
    }
    window.Notification = PrivacyNotification;
  }
  return document.documentElement.classList.contains('wa-privacy');
})()`;
}

module.exports = {
  WHATSAPP_URL, chromeUserAgent, isInternalUrl, unreadFromTitle, contentBounds,
  PRIVACY_CSS, privacyInjectionScript
};
