'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { WHATSAPP_URL, chromeUserAgent, isInternalUrl, unreadFromTitle, contentBounds, PRIVACY_CSS, privacyInjectionScript } = require('../src/logic');

test('alamat WhatsApp Web dan User-Agent Chrome Linux', () => {
  assert.equal(WHATSAPP_URL, 'https://web.whatsapp.com/');
  assert.match(chromeUserAgent('131.0.6778.85'), /Chrome\/131\.0\.6778\.85 Safari\/537\.36$/);
  assert.match(chromeUserAgent(''), /Chrome\/131\.0\.0\.0/);
});

test('hanya halaman WhatsApp yang dibuka di dalam aplikasi', () => {
  assert.equal(isInternalUrl('https://web.whatsapp.com/'), true);
  assert.equal(isInternalUrl('https://static.whatsapp.net/rsrc.php'), true);
  assert.equal(isInternalUrl('https://www.google.com/'), false);
  assert.equal(isInternalUrl('https://web.whatsapp.com.evil.example/'), false);
  assert.equal(isInternalUrl('bukan url'), false);
});

test('pesan belum dibaca diambil dari judul halaman', () => {
  assert.equal(unreadFromTitle('(3) WhatsApp'), 3);
  assert.equal(unreadFromTitle('(12) WhatsApp'), 12);
  assert.equal(unreadFromTitle('WhatsApp'), 0);
  assert.equal(unreadFromTitle(''), 0);
});

test('area WhatsApp memenuhi sisa jendela di bawah bilah atas', () => {
  // Jendela maximize Chromebook: lebar penuh, bukan lebar awal 1100.
  assert.deepEqual(contentBounds(1366, 768, 44),
    { x: 0, y: 44, width: 1366, height: 724 });
  // Panel akun terbuka: WhatsApp bergeser ke bawah, tetap selebar penuh.
  assert.deepEqual(contentBounds(1366, 768, 44 + 46),
    { x: 0, y: 90, width: 1366, height: 678 });
  // Resize ke jendela kecil dan ukuran aneh tidak menghasilkan negatif.
  assert.deepEqual(contentBounds(640, 480, 44),
    { x: 0, y: 44, width: 640, height: 436 });
  assert.deepEqual(contentBounds(0, 0, 44), { x: 0, y: 0, width: 0, height: 0 });
  assert.deepEqual(contentBounds(undefined, NaN, -5), { x: 0, y: 0, width: 0, height: 0 });
});

test('Mode Privasi memburamkan chat, pesan, kontak, dan media', () => {
  // Daftar chat: nama kontak, pratinjau, foto profil dalam satu baris.
  assert.match(PRIVACY_CSS, /#pane-side \[data-testid="cell-frame-container"\]/);
  // Isi pesan masuk/keluar termasuk media di dalamnya.
  assert.match(PRIVACY_CSS, /#main \.message-in/);
  assert.match(PRIVACY_CSS, /#main \.message-out/);
  assert.match(PRIVACY_CSS, /#main \[data-testid="msg-container"\]/);
  // Nama + foto kontak di kepala percakapan dan penampil media.
  assert.match(PRIVACY_CSS, /#main header img/);
  assert.match(PRIVACY_CSS, /#main header span\[title\]/);
  assert.match(PRIVACY_CSS, /media-viewer/);
  assert.match(PRIVACY_CSS, /filter: blur\(7px\)/);
  // Hover/fokus memperjelas sementara, lepas kursor buram lagi.
  assert.match(PRIVACY_CSS, /cell-frame-container"\]:hover/);
  assert.match(PRIVACY_CSS, /\.message-in:hover/);
  assert.match(PRIVACY_CSS, /:focus-within/);
  assert.match(PRIVACY_CSS, /filter: none/);
});

test('Mode Privasi tidak memburamkan QR login dan kotak ketik', () => {
  // Selector dibatasi #pane-side/#main/header/media-viewer: layar QR
  // (canvas/svg di luar keduanya) dan footer kotak ketik tidak kena.
  assert.doesNotMatch(PRIVACY_CSS, /canvas|footer|composer|contenteditable/);
  assert.doesNotMatch(PRIVACY_CSS, /(^|[,{]\s*)img\s*[,{]/m, 'tidak ada selector img global');
  assert.doesNotMatch(PRIVACY_CSS, /html\.wa-privacy body|html\.wa-privacy #app/);
});

test('skrip injeksi Mode Privasi idempotent dan notifikasi jadi generik', () => {
  const on = privacyInjectionScript(true);
  const off = privacyInjectionScript(false);
  assert.match(on, /wa-chromebook-privacy-style/, 'satu style tetap, dipasang ulang aman');
  assert.match(on, /classList\.toggle\('wa-privacy', true\)/);
  assert.match(off, /classList\.toggle\('wa-privacy', false\)/);
  assert.match(on, /blur\(7px\)/, 'CSS ikut terinjeksi');
  // Notifikasi saat privasi nyala: generik, tanpa nama/isi pesan.
  assert.match(on, /safe\.body = 'Pesan baru'/);
  assert.match(on, /new OriginalNotification\('WhatsApp', safe\)/);
  assert.match(on, /requestPermission/, 'izin notifikasi asli diteruskan');
  // Skrip tidak membaca/mengirim isi chat.
  assert.doesNotMatch(on, /fetch\(|XMLHttpRequest|innerText/);
});
