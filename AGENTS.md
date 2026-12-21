# Panduan commit untuk seluruh repositori

Gunakan Conventional Commits untuk setiap commit non-merge. Tulis judul dalam bahasa Inggris dengan pola berikut.

```text
<type>(<scope>): <summary>
```

- Pilih `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, atau `revert` sesuai tujuan utama perubahan.
- Gunakan scope seperti `web`, `api`, `game-server`, `shared`, atau `assets`. Untuk perubahan lintas proyek, scope boleh dihilangkan. Gunakan huruf kecil, angka, titik, garis bawah, atau tanda hubung.
- Awali ringkasan dengan kata kerja seperti `add`, `fix`, atau `include`. Batasi seluruh judul hingga 72 karakter dan hindari titik di akhir.
- Jika diperlukan, sisipkan baris kosong setelah judul lalu jelaskan alasan dan dampak perubahan. Untuk perubahan yang memutus kompatibilitas, tambahkan `!` sebelum titik dua dan jelaskan langkah migrasi di bagian `BREAKING CHANGE:`.

## Contoh

```text
fix(web): include game assets in fresh clones
feat(game-server): support private arena rooms
test(shared): cover guard timing during hitstop
ci: check commit titles on pushes and pull requests
```

## Sebelum commit dan push

Pisahkan perubahan yang tidak berkaitan. Periksa `git diff --cached` dan pastikan perubahan lokal milik pengguna tetap terpisah. Jalankan tes yang relevan.

Periksa judul sebelum commit dengan `node scripts/check-commits.mjs --title "fix(web): include game assets in fresh clones"`. Sebelum push, periksa commit yang akan dikirim dengan `node scripts/check-commits.mjs '@{upstream}..HEAD'` jika branch memiliki upstream. Untuk satu commit, jalankan `node scripts/check-commits.mjs HEAD`.
