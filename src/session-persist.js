'use strict';
// Cookie sesi (tanpa tanggal kedaluwarsa) hanya hidup di memori Chromium
// dan hilang saat aplikasi ditutup/restart/update, sehingga WhatsApp
// meminta pindai QR lagi. Modul ini mengubah cookie sesi menjadi cookie
// persisten berumur panjang di sesi yang sama, supaya login bertahan
// melewati restart dan update. Nilai cookie tidak pernah dicatat atau
// dikirim ke mana pun; hanya dipasang ulang ke sesinya sendiri.

const PERSIST_SECONDS = 365 * 24 * 60 * 60; // 1 tahun, di bawah batas Chromium

// Cookie Electron -> rincian cookies.set() persisten, atau null bila
// cookie sudah persisten / tidak layak dipasang ulang.
function persistentDetails(cookie, nowSeconds) {
  if (!cookie || cookie.session !== true) return null;
  if (!cookie.name || !cookie.domain) return null;
  const now = Number.isFinite(nowSeconds) ? nowSeconds : Math.floor(Date.now() / 1000);
  const host = String(cookie.domain).replace(/^\./, '');
  const cookiePath = cookie.path && cookie.path.startsWith('/') ? cookie.path : '/';
  const details = {
    url: (cookie.secure ? 'https://' : 'http://') + host + cookiePath,
    name: cookie.name,
    value: cookie.value == null ? '' : String(cookie.value),
    path: cookiePath,
    secure: !!cookie.secure,
    httpOnly: !!cookie.httpOnly,
    expirationDate: now + PERSIST_SECONDS
  };
  // Domain berawalan titik = cookie subdomain; tanpa titik = host-only.
  if (String(cookie.domain).startsWith('.')) details.domain = cookie.domain;
  const sameSite = String(cookie.sameSite || '').toLowerCase();
  if (sameSite === 'no_restriction' && details.secure) details.sameSite = 'no_restriction';
  else if (sameSite === 'lax' || sameSite === 'strict') details.sameSite = sameSite;
  return details;
}

module.exports = { PERSIST_SECONDS, persistentDetails };
