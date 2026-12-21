# New Saga

New Saga adalah game pertarungan arena 3D di browser yang terinspirasi oleh *Lost Saga*. Pilih satu dari 28 hero, ganti hero di tengah kombo, dan gunakan skill dari perlengkapanmu untuk menjatuhkan lawan atau mendorongnya keluar arena.

Nama repositori ini adalah `new-saga`. Di dalam aplikasi, kamu masih akan melihat **San Saga**. Paket workspace juga masih memakai nama `@san-saga/*`.

## Jalankan secara lokal

Panduan ini diuji dengan **Node.js 26.12.0** dan **pnpm 12.14.0**. Dari direktori utama proyek, jalankan

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm dev
```

Buka [localhost:5173](http://localhost:5173), pilih hero dan arena, lalu klik **Training Sandbox**. Untuk mencoba skill tanpa menunggu pengisian ulang, aktifkan **Unlimited Skills**.

Build pertama menyiapkan `@san-saga/shared` untuk aplikasi web dan kedua server. Setelah itu, cukup jalankan `pnpm dev` untuk memulai ketiganya. Konfigurasi lokal bawaan bisa dipakai tanpa file `.env`.

| Layanan | Alamat bawaan | Jalankan terpisah |
| --- | --- | --- |
| Web | [http://localhost:5173](http://localhost:5173) | `pnpm dev:web` |
| Server pertandingan | `ws://localhost:2567` | `pnpm dev:server` |
| API akun dan peringkat | [http://localhost:3001/health](http://localhost:3001/health) | `pnpm dev:api` |

## Pilih cara bermain

- **Training Sandbox** — Atur perilaku lawan latihan dan coba kombinasi serangan, tangkisan, serta pergantian hero.
- **Prisoner 2v2 (Bots)** dan **Fight Brawl (Bots)** — Mainkan pertandingan melawan bot langsung dari layar awal.
- **Online Arena** — Buat room untuk 1v1, 2v2, Prisoner, atau Fight Mode. Bagikan kode room ke pemain lain, lalu pilih **Ready** setelah semua pemain masuk.
- **Armory** — Ganti senjata, zirah, helm, atau aksesori untuk mengubah skill yang tersedia.

Ada empat arena yang bisa dipilih. Coba **Colosseum** untuk berlatih kombo di ruang terbuka, **Gold Mine** untuk bertarung di jembatan sempit, atau **Cube Agora** dan **Sky Citadel** untuk memanfaatkan bantalan lompat.

### Kontrol bawaan

| Aksi | Tombol pada preset Lost Saga Classic |
| --- | --- |
| Bergerak | Tombol panah |
| Gerakan khusus senjata | Tekan arah yang sama dua kali |
| Melompat | `A` |
| Menangkis dan membalas | Tahan `S`, lalu tekan `D` saat berhasil menangkis |
| Menyerang | Tekan `D` berulang untuk kombo atau tahan untuk serangan khusus |
| Skill aksesori | `Q` atau `A + S` |
| Skill helm | `W` atau `A + D` |
| Skill zirah | `E` atau `A + S + D` |
| Skill senjata | `R` atau `S + D` |
| Memilih hero | `1`–`8` untuk slot di halaman aktif atau `Tab` untuk hero berikutnya |
| Berpindah halaman hero | `Page Up` dan `Page Down` |

Buka **Controls** untuk melihat tombol yang aktif. Untuk mengatur tombol sendiri, buka **Keybinds** dan pilih **Custom / Rebindable**.

## Pengembangan

Ikuti [panduan commit untuk kontributor dan agent](AGENTS.md). GitHub Actions memeriksa format judul commit pada push dan pull request.

Proyek ini memakai pnpm workspaces dan Turborepo. Browser dan server pertandingan menjalankan simulasi pertarungan yang sama pada 60 Hz.

| Direktori | Isi |
| --- | --- |
| [apps/web](apps/web) | Antarmuka React, tampilan 3D dengan Three.js, dan input pemain |
| [apps/game-server](apps/game-server) | Server WebSocket yang mengelola room dan pertandingan |
| [apps/api](apps/api) | API Hono untuk akun, riwayat pertandingan, dan peringkat |
| [packages/shared](packages/shared) | Simulasi TypeScript dan WebAssembly, data hero, arena, serta protokol jaringan |

Setelah mengubah kode di `packages/shared`, jalankan `pnpm --filter @san-saga/shared build` agar aplikasi memakai hasil terbaru. Untuk memeriksa seluruh proyek, jalankan

```sh
pnpm typecheck
pnpm test
pnpm build
```

### Data dan aset

- API membuat database SQLite di `apps/api/data/san-saga.db` saat pertama dijalankan. Gunakan `DB_PATH` untuk mengubah lokasinya.
- Model, animasi, efek, suara, peta, dan ikon ikut saat repo di-clone. Aset ini berada di [apps/web/public/assets](apps/web/public/assets/). Folder `origin/` tetap diabaikan Git dan hanya diperlukan untuk mengimpor ulang data sumber atau mengompilasi ulang WebAssembly.
- Build biasa memakai modul WebAssembly yang sudah tersedia di [origin.generated.ts](packages/shared/src/sim/wasm/origin.generated.ts). Modul ini memuat hasil kompilasi sebagian kode LSClient. Periksa izin distribusinya sebelum memublikasikan repositori.

Untuk menguji tiap hero secara manual, lihat [panduan uji 20 hero tambahan](panduan-uji-20-hero.md). Rincian arsitektur dan mekanik pertarungan ada di [dokumen desain](lost-saga-web-remake-blueprint.md).

## Lisensi

Kode dan dokumentasi asli New Saga menggunakan [Lisensi MIT](LICENSE). Kamu boleh menggunakan, mengubah, dan mendistribusikannya, termasuk untuk keperluan komersial. Sertakan pemberitahuan hak cipta dan teks lisensi dalam setiap salinan atau bagian substansial dari karya tersebut.

Lisensi ini tidak mencakup materi pihak ketiga, termasuk dependensi, aset *Lost Saga*, data hasil impor dari klien, dan bagian kode LSClient yang dikompilasi ke WebAssembly. Penggunaan dan distribusi materi tersebut mengikuti ketentuan pemegang hak masing-masing.
