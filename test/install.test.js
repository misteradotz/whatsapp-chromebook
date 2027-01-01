'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');

function makeFakeApp() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-install-'));
  const app = path.join(tmp, 'whatsapp-chromebook');
  const home = path.join(tmp, 'home');
  fs.mkdirSync(path.join(app, 'src'), { recursive: true });
  fs.mkdirSync(path.join(app, 'build', 'icons'), { recursive: true });
  fs.mkdirSync(path.join(app, 'node_modules', '.bin'), { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'install.sh'), path.join(app, 'install.sh'));
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(app, 'package.json'));
  fs.writeFileSync(path.join(app, 'src', 'main.js'), '// stub\n');
  for (const size of [16, 32, 64, 128, 192, 256, 512]) {
    fs.copyFileSync(
      path.join(ROOT, 'build', 'icons', `${size}x${size}.png`),
      path.join(app, 'build', 'icons', `${size}x${size}.png`)
    );
  }
  // Electron stub: cukup mencetak argumen, membuktikan wrapper memanggilnya.
  const electron = path.join(app, 'node_modules', '.bin', 'electron');
  fs.writeFileSync(electron, '#!/usr/bin/env bash\necho "ELECTRON-STUB $@"\n');
  fs.chmodSync(electron, 0o755);
  return { tmp, app, home };
}

function runInstall(app, home) {
  return execFileSync('bash', [path.join(app, 'install.sh')], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, XDG_DATA_HOME: '' },
  });
}

test('install.sh memasang ikon, .desktop, dan pembuka tanpa memasang Node ulang', () => {
  const script = fs.readFileSync(path.join(ROOT, 'install.sh'), 'utf8');
  assert.ok(!/apt(-get)?\s+install/.test(script.replace(/echo[^\n]*/g, '')),
    'install.sh tidak boleh memasang paket sistem/Node ulang');

  const { app, home } = makeFakeApp();
  // Entri lama yang sudah ter-cache di Chromebook pengguna.
  const oldApps = path.join(home, '.local/share/applications');
  const oldIconDir = path.join(home, '.local/share/icons/hicolor/512x512/apps');
  fs.mkdirSync(oldApps, { recursive: true });
  fs.mkdirSync(oldIconDir, { recursive: true });
  fs.writeFileSync(path.join(oldApps, 'whatsapp-chromebook-v2.desktop'), '[Desktop Entry]\nIcon=whatsapp-chromebook-v2\n');
  fs.writeFileSync(path.join(oldIconDir, 'whatsapp-chromebook.png'), 'ikon-lama');
  fs.writeFileSync(path.join(oldIconDir, 'whatsapp-chromebook-v2.png'), 'ikon-lama-v2');
  const out = runInstall(app, home);
  assert.ok(!fs.existsSync(path.join(oldApps, 'whatsapp-chromebook-v2.desktop')),
    'file .desktop lama dihapus agar cache menu lepas');
  assert.ok(fs.statSync(path.join(oldIconDir, 'whatsapp-chromebook.png')).size > 100,
    'ikon lama diganti ikon baru');
  assert.ok(!fs.existsSync(path.join(oldIconDir, 'whatsapp-chromebook-v2.png')),
    'ikon v2 lama dihapus');
  assert.match(out, /tidak dipasang ulang/);
  assert.match(out, /npm install dilewati/);
  assert.match(out, /Sematkan ke rak/);

  for (const size of [16, 32, 64, 128, 192, 256, 512]) {
    const icon = path.join(home, '.local/share/icons/hicolor', `${size}x${size}`, 'apps', 'whatsapp-chromebook.png');
    assert.ok(fs.existsSync(icon) && fs.statSync(icon).size > 0, `ikon ${size} terpasang`);
  }

  const installed512 = fs.readFileSync(path.join(
    home, '.local/share/icons/hicolor/512x512/apps/whatsapp-chromebook.png'));
  assert.ok(installed512.equals(fs.readFileSync(path.join(ROOT, 'build', 'icon.png'))),
    'ikon terpasang sama persis dengan ikon hijau build/icon.png');
  assert.ok(fs.existsSync(path.join(home, '.local/share/pixmaps/whatsapp-chromebook.png')),
    'ikon cadangan pixmaps terpasang');

  const desktop = fs.readFileSync(
    path.join(home, '.local/share/applications/whatsapp-chromebook.desktop'), 'utf8');
  assert.match(desktop, /^Name=WhatsApp Chromebook$/m);
  assert.match(desktop, /^Icon=whatsapp-chromebook$/m);
  assert.match(desktop, /^Terminal=false$/m);
  assert.ok(desktop.includes(`Exec="${path.join(home, '.local/bin/whatsapp-chromebook')}"`),
    'Exec menunjuk pembuka di ~/.local/bin');

  const wrapper = path.join(home, '.local/bin/whatsapp-chromebook');
  assert.ok(fs.statSync(wrapper).mode & 0o111, 'pembuka bisa dieksekusi');
  const run = execFileSync(wrapper, ['--uji'], { encoding: 'utf8', env: { ...process.env, HOME: home } });
  assert.ok(run.includes(`ELECTRON-STUB --no-sandbox ${app} --uji`),
    `wrapper menjalankan Electron dari folder aplikasi: ${run}`);

  // Idempoten: dijalankan lagi tidak error dan hasilnya sama.
  runInstall(app, home);
  assert.ok(fs.existsSync(wrapper));
});
