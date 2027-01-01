# WhatsApp Chromebook

WhatsApp Web dalam jendela sendiri untuk Chromebook (Linux/Crostini),
ringan tanpa membuka tab Chrome. Bisa lebih dari satu akun WhatsApp:
tiap akun tab dan sesi login sendiri, pindai QR dari smartphone akun itu
masing-masing. Sesi login persisten: pindai QR sekali per akun, setelah
itu tetap masuk walau aplikasi ditutup, direstart, atau diupdate.

Created by ClayFit — https://facebook.com/clayfit

## Fitur

- Jendela sendiri berisi WhatsApp Web, tanpa tab Chrome.
- Multi akun (maksimal 8 agar tetap ringan): klik **＋ Akun**, beri nama,
  lalu pindai QR dari smartphone akun itu. Pindah akun lewat tab di bilah
  atas; **✎** ganti nama akun aktif, **🗑** hapus akun aktif.
- Ringan: satu jendela, akselerasi GPU dimatikan agar hemat memori di
  Chromebook lemah. Tampilan akun dibuat setelah akun dibuka, lalu tetap
  hidup tersembunyi supaya pesannya tetap masuk.
- Sesi login persisten per akun, tidak reset setelah restart/update.
  Akun pertama memakai sesi yang sudah ada, jadi tidak pindai QR ulang.
- Notifikasi pesan, lencana pesan belum dibaca per tab dan total di ikon,
  unduhan chat masuk ke folder Downloads.
- **Mode Privasi** (tombol **👁 Privasi** di bilah atas atau
  **Ctrl+Shift+B**, bawaan mati, status tersimpan, berlaku semua akun):
  isi pesan, nama kontak, pratinjau daftar chat, foto profil, dan media
  diburamkan; arahkan kursor atau klik/fokus ke satu chat/pesan untuk
  memperjelasnya sementara. Kotak ketik dan QR login tetap jelas.
  Saat nyala, notifikasi desktop tampil generik tanpa isi pesan.
- Tautan luar WhatsApp dibuka di browser biasa.
- Update seperti Scanly: aplikasi mengecek versi baru saat dibuka,
  muncul banner, klik **Update**, unduh dengan progress, lalu
  **Restart Sekarang**. Sesi WhatsApp tetap aman.
- Ikon di Launcher folder Linux, bisa disematkan ke rak.

## Pasang (sekali install, seperti Scanly)

Syarat: Linux (Crostini) aktif dan Node.js sudah terpasang sekali
(`sudo apt update && sudo apt install -y nodejs npm` bila belum).

```bash
cd ~/whatsapp-chromebook
bash install.sh
```

Lalu buka **Launcher → folder Linux → WhatsApp Chromebook**, klik kanan
→ **Sematkan ke rak**. Sesudah itu aplikasi dibuka langsung dari ikon,
tanpa Terminal dan tanpa install Node lagi.

Catatan: jangan pindah/hapus folder `~/whatsapp-chromebook` karena
shortcut menunjuk ke sana. Bila folder dipindah, jalankan lagi
`bash install.sh` dari folder barunya. Bila ikon belum muncul di
Launcher, tunggu sebentar atau matikan lalu nyalakan lagi Linux.

## Pakai

Buka ikon WhatsApp Chromebook, pindai QR dengan smartphone
(WhatsApp → Perangkat tertaut → Tautkan perangkat). Berikutnya aplikasi
langsung masuk tanpa pindai QR lagi.

Akun lain: klik **＋ Akun**, isi nama (mis. Kerja), klik
**Tambah & tampilkan QR**, lalu pindai QR itu dari smartphone akun
tersebut. Setiap akun harus dipindai dari smartphone-nya sendiri.

Tombol di bilah atas: tab akun, **＋ Akun**, **✎** ganti nama,
**🗑** hapus akun aktif, **↻** muat ulang, **👁 Privasi** mode privasi
(Ctrl+Shift+B), **🧹 Hapus cache**, **⬆ Update**.

## Update

Aplikasi mengecek versi baru dari GitHub Releases repo
`misteradotz/whatsapp-chromebook` saat dibuka. Bila ada versi baru,
muncul banner kuning: klik **⬆ Update Sekarang**, tunggu unduhan
selesai, lalu klik **↻ Restart Sekarang**. Tidak perlu install ulang
manual dan tidak perlu pindai QR lagi.

## Catatan

- Aplikasi ini menampilkan WhatsApp Web resmi; pesan dan data tetap di
  akun WhatsApp kamu, tidak disimpan/dikirim ke mana pun oleh aplikasi.
- Panggilan suara/video mengikuti dukungan WhatsApp Web di browser.
