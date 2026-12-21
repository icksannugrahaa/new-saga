# Blueprint: San Saga — Lost Saga Web Remake (Living Spec v0.7)

Dokumen ini adalah panduan arsitektur hidup untuk **San Saga**, sebuah **Web 3D Action Arena Brawler** yang terinspirasi dari mekanik inti *Lost Saga* sepenuhnya di browser.

> [!NOTE]
> Game memuat aset dari `apps/web/public/assets/`. Proses impor memakai sumber lokal di `origin/`. Browser dan server menjalankan simulasi TypeScript yang sama dengan sebagian logika C++ LSClient melalui WebAssembly. Referensi komunitas berikut membantu pembacaan format dan perancangan awal.
> - **`vexakuro67/lostsaga-database`** ([lostsaga-database.vercel.app](https://lostsaga-database.vercel.app)) — katalog JSON hero, gear, skill, sprite ikon UI, dan pola parser config `.ini.iop`.
> - **`Trisnox/lost-saga-io3d`** & **`losadev.wiki`** — referensi format biner `io3DEngine` (`.skl`, `.msh`, `.ani`, material `.txt` + `.dds`).
> - **`Trisnox/Lost-Saga-GD-Scraper`** — referensi konsep pemisahan mesh dasar vs tekstur *Gear Design (GD)* per slot.
> - **`LSFDC/losaweb`, `ls-rest-api`, `losa-mesh-tools-blender-plugin`** — referensi struktur akun, inventaris, dan eksperimen konversi aset lokal.

---

## 1. Status Terkini & Ringkasan Proyek

**[Buka lembar cek hero LS Origin](./cek-hero-ls-origin.xlsx)** untuk mencatat hasil bermain. Dari tab **Ringkasan**, klik nama hero atau **Mekanik umum**. Isi **Hasilmu** dan catat perbedaan di kolom biru. **Cakupan** menghitung skenario yang sudah dicoba, termasuk yang masih diragukan.

Saat menindaklanjuti laporan, gunakan kode skenario dan ID kelas untuk mencocokkan perilaku dengan konfigurasi client. Pertahankan penilaian dan catatan pemain. Catat perubahan, bukti pengujian dan status **Siap diuji** di kolom ungu. Pemain mengonfirmasi **Sesuai** setelah mencoba ulang. Untuk hero baru, tambahkan lembar uji serta tautannya di **Ringkasan** dan **Katalog** tanpa menghapus riwayat.

Roster web berisi 28 hero dengan 105 skill aktif dan tujuh pasif dari gear bawaan. Tabel di bawah merangkum delapan hero awal. Lihat juga [panduan uji 20 hero tambahan](./panduan-uji-20-hero.md). Empat arena yang tersedia adalah Colosseum, Cube Agora, Wild West Gold Mine dan Sky Citadel. Manifest lokal menghubungkan 4.913 entri animasi ke 935 file `.ani` unik dan mencantumkan 130 bagian model. Web memakai model cadangan `.glb` jika paket lokal tidak tersedia.

### 1.1 Gear dan cara bermain

Angka dalam kurung menunjukkan biaya dalam unit gauge client. Pemulihan dasar saat diam atau berlari adalah 0,1 unit setiap 125 ms. Misalnya, 30 unit perlu 37,5 detik. Saat menyerang, laju umumnya turun menjadi separuh. Tombol mengikuti preset klasik.

| Hero dan kelas asal | Senjata R | Armor E | Helm W | Aksesori Q |
| --- | --- | --- | --- | --- |
| Iron Knight · 001 | Triple Bash (30) | Reflex (pasif) | Head Stun (34) | Haste (28) |
| Shadow Ranger · Robin Hood 007 | Multi Shot (26) | Air Tumble (pasif) | Spin Kick (26) | Arrow Shot (28) |
| Titan Heavy · Savage Berserker 006 | Shock Wave (32) | Giant (36) | Crash Runner (26) | War Cry (38) |
| Fire Mage · 004 | Meteor (34) | Flame Wave (32) | Teleport (24) | Fire Resist (30) |
| Kage Ninja · 017 | Spin Attack (26) | Shuriken (26) | Fast Teleport (20) | Pulling Scarf (28) |
| Wild Boxer · 015 | Nuclear Punch (40) | Flash Punch (24) | In-Fighter (18) | Champion (46) |
| Viking · 016 | Axe Dance (36) | Body Check (32) | Cow Fork (34) | Back Guard (pasif) |
| Taekwon Master · 019 | Ray Palm (32) | Twist Kick (32) | Break Fall (pasif) | Fighting (58) |

- **Iron Knight** punya empat tebasan dasar. Triple Bash di darat memberi tiga pukulan dengan damage dasar 7, 11 dan 15. Di udara, skill ini memakai satu serangan. Reflex mengurangi damage serangan biasa dan mendorong penyerang jarak dekat. Haste berlangsung 20 detik. Head Stun (AD) memberi stun 2,8 detik pada lawan yang berdiri atau melayang. Jika AD mengenai lawan yang sedang turun, stun berlanjut setelah mendarat. AD berikutnya memperbarui stun, termasuk setelah tusukan tahan D. Lawan yang sudah tergeletak aman dari AD.
- **Shadow Ranger** memakai kombo tiga pukulan jarak dekat saat `D` diketuk. Tahan setidaknya 100 ms lalu lepas untuk satu panah. Bidikan penuh perlu tambahan 200 ms. Tembakan biasa mendorong target yang berdiri mundur dengan reaksi `S_STIFF`. Target yang sedang limbung (`STAND_KO` atau `STAND_KO2`) jatuh saat terkena panah. Untuk membalas pukulan jarak dekat, tahan `S`, tunggu tangkisan, lalu tekan `D`. Robin meluncur ke depan dan menembak 180° ke belakang pada 500 ms. Ia bisa melewati lawan dalam lintasan luncur, tetapi tetap tertahan oleh dinding. Target yang melayang tetap bisa terlempar. Air Tumble memberi jatah lompat kedua. Multi Shot melepaskan tujuh panah. Arrow Shot melontarkan sembilan panah yang turun kembali sesuai gravitasi arena. Kecepatan naik awalnya 11–14 m/s. Panah mulai memeriksa benturan setelah 200 ms.
- **Titan Heavy** mengayunkan pedang besar lalu mengirim gelombang sejauh 4 m lewat Shock Wave. Pedang memberi 12 damage dasar. Gelombang memberi 18, mengikuti lantai dengan beda tinggi maksimal 1 m dan berhenti di jurang. Giant memperbesar tubuh 1,5 kali selama 15 detik, menaikkan serangan 15% dan mengurangi damage masuk 25%. Crash Runner dan War Cry dapat dipakai saat terkena pukulan. War Cry (AS) menjangkau lawan dalam radius horizontal 2,5 m selama 600 ms. Stun berlangsung 3 detik dan bisa mengenai lawan yang tergeletak, melayang atau sedang bangun. Kombo pedang terdiri dari tiga ayunan. Untuk tiap ayunan, ketuk `D` untuk tebasan biasa atau tahan 200 ms untuk ayunan berat. Lepas lalu tekan lagi ketika indikator **Tap or hold** muncul. Jika memilih serangan berat, tetap tahan sampai ayunan berikutnya dimulai dan selesai mengisi daya. Dua tebasan biasa pertama memberi waktu tambahan 250 ms setelah animasi untuk melanjutkan kombo. Melangkah tidak memperpanjang waktu itu.
- **Fire Mage** punya dua pukulan tongkat dan dua lompatan. Tahan `D` dan gunakan arah untuk menggeser lingkaran sampai 7 m. Tekan `R` atau `S` sambil menahan `D` untuk Meteor. Melepas `D` membatalkan bidikan. Untuk Teleport, tekan `W`, geser penanda dengan arah sampai 9 m, lalu konfirmasi dengan `W`, `D`, `S`, atau `A`. Saat di udara, waktu membidik dibatasi dua detik. Meteor mulai jatuh setelah persiapan 300 ms, dari ketinggian 10 m dengan kecepatan 15 m/s. Flame Wave mengirim enam proyektil. Fire Resist bisa dipakai saat terjatuh.
- **Kage Ninja** dapat menyambung dua tebasan saat berlari dengan dua ketukan `D`. Ketukan kedua bisa disimpan selama tebasan pertama. Kedua tahap mempertahankan gerak maju hingga penanda `fire_sliding`, lalu memakai gaya dorong 5.000 cm/s dan pengali gesekan 30 dari kelas 017. Kecepatan lari dasar di web mengikuti Wild Boxer karena keduanya memakai kelas kecepatan −5 dan pengali 1,32. Ninja melempar tiga Shuriken sekaligus di darat atau lima berurutan di udara. Fast Teleport berpindah 2,5 m lalu berbalik arah. Pulling Scarf menarik lawan yang berdiri dan membuatnya pusing selama 800 ms. Setelah itu lawan bisa bergerak kembali.
- **Wild Boxer** punya empat pukulan biasa. Tahan `D` sampai pukulan pertama keluar, lanjutkan dengan ketukan untuk merangkai hingga lima pukulan charge. In-Fighter dapat melepaskan diri dari hitstun. Champion melucuti satu gear lawan di dekatnya dan memberi stun satu detik. Nuclear Punch (SD) di udara tanpa input arah mempertahankan posisi horizontal. Versi web mengaktifkan dorongan maju dari client jika pemain menahan arah saat dorongan dimulai.
- **Viking** menyerang dengan tiga ayunan kapak. Setiap tahap bisa diubah menjadi tebasan berat dengan menahan `D` selama 225 ms. Tekan `A` menjelang akhir tebasan biasa ketiga untuk menyambung ke lompatan. Saat berlari, ketuk `D` untuk melontarkan lawan atau tahan 125 ms untuk ayunan berat. Serangan lompat ke lawan di udara memicu pantulan. Pantulan kedua dalam 1,5 detik lebih lemah. Axe Dance di darat mengenai lawan dua kali. Versi udara membuat lawan yang berdiri berlutut dan memantulkan lawan yang melayang atau tergeletak. Pantulan ini tidak menambah damage. Body Check bisa dipakai di darat dan udara. Cow Fork (AD) bisa memutus hitstun. Dua kontaknya memakai sudut dorong 180° dari atribut 1610 dan 1611 sehingga lawan terlempar ke belakang Viking. Back Guard mengurangi separuh damage serangan biasa dari belakang dan memukul mundur penyerang jarak dekat.
- **Taekwon Master** dapat menyambung empat serangan darat. Tahan `D` untuk melontarkan lawan. Saat berlari, ketuk `D` untuk dua tendangan lalu ketuk lagi untuk serangan lanjutan. Ray Palm membuat lawan pusing di darat dan melontarkannya saat digunakan di udara. Twist Kick mengenai dua kali di darat atau tiga kali di udara. Saat terlempar, tahan `A` atau `S` menjelang mendarat agar Break Fall memulihkan posisi. Fighting mengisi satu gauge skill aktif lain yang persentasenya paling rendah.

**Serangan di udara.** Sebagian besar hero hanya bisa menyerang sekali per lompatan. Taekwon bisa menendang dua kali dengan mengetuk `D` lagi saat tendangan pertama berlangsung. Knight dapat menahan `D` selama 125 ms untuk menukik dan melanjutkan animasi ketika mendarat. Serangan saat mendarat tidak mengenai lawan yang sama dua kali. Titan memakai ayunan khusus setelah 175 ms. Ayunan udara biasa memakai atribut 605, sedangkan versi tahan memakai 613 dengan satu pantulan. Mage mendapat sedikit dorongan ke atas dan mundur saat menembakkan satu bola api ke bawah pada sudut 37,5°, sedangkan Ninja dan Boxer melakukan serangan lompat biasa.

**Bidikan Robin Hood.** Tahan `D` di udara untuk membidik dan lepas untuk menembakkan satu panah. Tombol arah mengubah arah bidikan. Robin tetap turun selama membidik. Saat turun, lepaskan `D` sebelum ketinggian kurang dari 0,5 m. Mendarat membatalkan bidikan udara. Saat sudah membidik di tanah, tekan `A` untuk melompat atau tahan `A` selama 200 ms untuk menambah kecepatan awal lompatan 10%. Panah memberi sedikit dorongan ke atas, paling kuat di puncak lompatan. Robin dasar tidak memiliki dash udara.

**Limbung dan jatuh.** Tusukan Knight dan pukulan terakhir Ranger atau Ninja membuat lawan limbung (`STAND_KO`). Pukulan lanjutan menjatuhkan lawan. Tanpa pukulan lanjutan, lawan jatuh setelah animasi limbung berakhir. Dua pukulan berurutan bertipe `M_BLOW` saat lawan masih terkena efek pukulan pertama juga menjatuhkannya. Serangan `BOUND_BLOW` memantulkan lawan. Setiap ayunan berat Titan yang mengenai lawan memicu satu pantulan ketika lawan menyentuh lantai. Saat mengenai lawan di udara, ayunan mempertahankan 25% kecepatan vertikal lawan. Sebelum benturan pertama, gravitasi map 32 m/s² mendapat pengali 1,5 dari senjata. Saat memantul, lawan naik dengan kecepatan awal 13 m/s dan gravitasi kembali ke 32 m/s².

**Serangan ke lawan yang jatuh.** Simulasi memeriksa `enable_down_attack` pada tiap kontak. Serangan dasar di tanah dan hold D jarak dekat tidak bisa mengenai lawan yang tergeletak. Contoh yang bisa mengenai lawan di tanah termasuk api dari serangan lompat Mage, Meteor, Flame Wave, Arrow Shot, dan gelombang kedua Shock Wave. Setiap serangan baru memeriksa izin ini sendiri. Meteor (SD) dan Flame Wave (ASD) dapat mengenai lawan yang masih terbakar berkali-kali dengan cast terpisah. Satu gelombang api hanya memberi damage sekali pada lawan yang sama.

**Burn.** Serangan api Mage memicu efek terbakar ketika lawan terlempar atau jatuh. `ioBurnBuff.cpp` mengatur batas waktu bangun tanpa mengurangi HP setiap detik. Waktu dihitung sejak mendarat. Untuk serangan tongkat saat ketuk arah ganda dan tembakan lompat, batas waktu terjatuh 5 detik dan pemain dapat mempercepat bangun setelah 250 ms. Untuk Meteor dan Flame Wave, batasnya 6 detik dan pemain dapat mempercepat bangun setelah 1,35 detik. Saat petunjuk muncul, tekan `←` dan `→` bergantian (`A` dan `D` pada preset modern). Beri jeda lebih dari 50 ms. Tiap input yang diterima memangkas 400 ms. Menahan satu arah tidak mengulang pengurangan waktu. Fire Resist mencegah burn.

**Batas kombo api di web.** Satu rangkaian jatuh menerima maksimal tiga burn, termasuk hit pemicu pertama. Tembakan lompat berikutnya tetap memberi damage. Pemulihan dipercepat memakai nilai 100 ms dari `004_Fast_Getup`. Serangan berulang selama pemulihan tidak menambah waktu itu. Meteor dan Flame Wave tetap memberi damage langsung tanpa melontarkan ulang atau mengulang waktu bangun. Hitungan dihapus saat burn berakhir. Angka tiga mengikuti `004_Charge_Cnt` pada atribut charge 417 dan 418. Penerapannya pada serangan lompat 409 dan skill 404–405 serta pemakaian pemulihan cepat pada tembakan keempat merupakan penyesuaian gameplay web. Konfigurasi ketiga serangan tersebut tidak mencantumkan penghitung ini.

**Guard setelah dipukul.** Tahan `S` saat terkena pukulan biasa. Waktu mulai bertahan mengikuti `wounded_defense_enable_rate` tiap kontak. Stun, terlempar dan jatuh punya aturan pemulihan sendiri. Tongkat Fire Mage bisa menangkis dari depan dan belakang. Pedang Savage mendorong balik serangan jarak dekat tertentu dalam 80 ms pertama, sesuai 40% dari `defense_duration` 200 ms. Keduanya tidak memiliki serangan counter khusus lewat `D`.

**Benturan.** Saat korban serangan menyentuh lantai dengan kecepatan turun minimal 25 m/s, ia menerima 30 damage tambahan. Contohnya AD Robin dan SD Boxer. Target yang bertahan memantul mengikuti gerak `public_fall_01_fr/bk` selama 450 ms sebelum tergeletak. Pantulan ini tidak menambah damage kedua. Benturan juga bisa melucuti satu gear jika HP habis.

**Tahan D.** Senjata menentukan aksi, termasuk setelah mengambil gear lawan. Ketuk dan lepas sebelum batas waktu untuk menyerang biasa. Pada Boxer dan Taekwon (100 ms), Knight dan Ninja (125 ms), Titan (200 ms) dan Viking (225 ms), serangan berat dimulai otomatis satu kali ketika batas waktu tercapai. Waktu ini dihitung dari input yang diterima simulasi. Preset klasik memberi waktu 50 ms untuk mengenali kombinasi tombol. Busur dan tongkat tetap dalam mode bidik selama `D` ditahan.

**Ketuk arah dua kali.** Lepas tombol di antara dua ketukan. Dengan senjata melee, tahan ketukan kedua untuk terus berlari dan ubah arah sesuka hati. Tekan `D` saat berlari atau dalam 250 ms setelah melepas arah untuk menyerang. Dengan busur, karakter berguling. Dengan tongkat, karakter langsung menyerang dan bergerak maju pada penanda `fire_sliding`.

### 1.2 Sumber, reproduksi dan batas penyesuaian

`scripts/import-ls-catalog.mjs` mempertahankan identitas item dan skill server lewat `sp2_item.ini` dan `ls_skill.ini`. Katalog server memuat 1.034 baris termasuk varian. Roster memakai 28 set gear bawaan. Nama hero dan kunci loadout web dipertahankan agar pilihan tersimpan tetap terbaca.

`scripts/origin-combat.mjs` membaca `config/sp2_char.ini`, `config/sp2_attack_attribute.ini` dan berkas item, skill, attack serta buff untuk 28 kelas dari `Shipping/rs.iop`. Jika nilainya berbeda, simulasi memakai konfigurasi client. Fire Resist memerlukan 30/30 unit di client dan 28/30 di katalog server. Gauge tidak mendapat bonus langsung dari hit atau block.

`scripts/import-origin-timings.mjs` menghasilkan `packages/shared/src/data/catalog/lsAttackCues.ts` dari 381 aksi dan 340 atribut serangan. Waktu persiapan dihitung terpisah dari kecepatan animasi. Simulasi memakai penanda `fire_s`, `fire_e`, `fire_sliding`, `tracking_e` dan `key_reserve`. Pada 60 Hz, Triple Bash di darat memiliki dua dorongan pada frame 19 dan 52 serta tiga kontak pada frame 19, 34 dan 55. Saat pukulan jarak dekat mengenai lawan, hitstop memperlambat aksi menjadi setengah kecepatan selama sekitar 100 ms. Proyektil yang mengenai sasaran tidak memperlambat penembak.

`apps/web/scripts/bake-contacts.mjs` membaca transformasi tulang dan kotak benturan dari data `.cms` versi 5500 untuk 221 aksi. Hasilnya ada di `lsContactBoxes.ts`. Simulasi menguji posisi senjata, tangan atau kaki saat ayunan berlangsung. Tombol `F3` menampilkan kotak yang dipakai simulasi. Efek benturan memakai titik pada kotak yang paling dekat dengan pusat tubuh lawan. Arah serangan menentukan animasi reaksi dari depan atau belakang.

#### Gerak dan animasi 28 hero

- **Percepatan.** Lari, sprint biasa dan skill yang bisa diarahkan di tanah memakai `move_accel_speed` sebesar 25 m/s². Saat berbelok, arah berubah terpisah dari besar kecepatan. Untuk setiap langkah, jarak dihitung dari rata-rata kecepatan awal dan akhir. Saat pemain melepas arah dari lari biasa, kecepatan turun sesuai gesekan arena, 15 m/s² pada konfigurasi lokal. Roll dan dash yang langsung menyerang tetap memakai aturan senjata.
- **Tempo langkah.** Mengikuti `ioBaseChar::GetRunDashAniRate`, tempo dihitung dari batas kecepatan gerak saat itu dibagi kecepatan rata-rata menurut `ioStatAttribute::GetAverageMoveSpeed`. Batas tiap hero masih berasal dari profil web. Jika paket lokal belum memuat `MOVE_SPEED_UP.change_width`, importer memakai nilai bawaan 0,5 dari kode client. Ini menghasilkan acuan 3,75 m/s.
- **Gerak tubuh dan kontak.** Renderer dan pembuat kotak benturan memakai translasi lokal `Bip01` dari klip yang sama, dengan skala tulang dari `human_man.skl` dan `normal.skl`. Gerakan ini relatif terhadap posisi pemain di arena. Pada Nuclear Punch udara, simulasi mengatur arah geser dan membatasi tambahan tinggi dari klip. Saat berganti hero, web juga membatasi tinggi awal klip masuk.
- **Waktu.** Saat hitstop, animasi bebas dan transisi melambat sesuai `stopSpeed`. Animasi serangan yang mengikuti frame simulasi hanya diperlambat sekali. Saat online, posisi, arah, gear dan pose lawan diambil dari waktu tampilan yang sama. Pergantian hero berlaku saat tampilan mencapai snapshot pergantian.

Tes di [hero-roster.test.mjs](./apps/web/tests/hero-roster.test.mjs) membandingkan posisi tulang utama pada setiap keyframe dengan aset di repositori, memeriksa pose serangan pertama di Three.js, lalu mencoba 19 skenario per hero. Tes [arena-play.test.ts](./packages/shared/src/sim/__tests__/arena-play.test.ts) memeriksa kecepatan, jarak, dan perubahan arah tanpa memerlukan aset.

#### Menjalankan ulang impor

Repositori menyertakan aset di `apps/web/public/assets/` dan berkas TypeScript di `packages/shared/src/data/catalog/`. Perintah `pnpm dev:web`, `pnpm test` dan `pnpm build` dapat dijalankan tanpa mengekstrak ulang `origin/LS.rar`. Langkah impor berikut hanya diperlukan untuk memperbarui data dari sumber client.

Setelah ekstraksi, referensi C++ berada di `origin/extracted/src/src/LSClient/`, khususnya `ioBaseChar.cpp`, `ioAttackAttribute.cpp`, `ioContactWeapon.cpp`, `ioWeapon.cpp`, `ioBaseCharApplyWoundedNew.cpp`, `ioMagicStaffItem.cpp`, `ioBowItem.cpp`, `ioChargeComboItem.cpp`, `ioTeleportSkill.cpp`, `ioChargeContactWeaponItem.cpp`, `ioRollingDash.cpp` dan `ioExtendAssaultDash.cpp`. Untuk jejak senjata, lihat `ioAniEventHandler.cpp` dan `ioMeshTrailer.cpp` di `io3DEngine`. Untuk memperbarui data dari salinan lokal, jalankan perintah berikut dari root proyek.

```sh
node scripts/import-ls-catalog.mjs
pnpm --filter @san-saga/shared build
pnpm import:battle
node scripts/import-origin-terrain.mjs
pnpm --filter @san-saga/shared build
pnpm test
pnpm typecheck
pnpm build
```

Perintah `pnpm import:battle` membaca `Shipping/rs.iop` dan `Shipping/map.iop`. Hasil sementara disimpan di `.turbo/origin/`. Impor memperbarui aset di `apps/web/public/assets/heroes/` dan `apps/web/public/assets/hud/`. Gunakan Node.js yang mendukung `node:zlib.crc32` dan impor TypeScript langsung. Impor diuji dengan Node.js 26.12.

- `scripts/import-origin-hud.mjs` mengekspor 150 sprite dari atlas `uiimageset.xml`. Posisi potret dan ikon skill mengikuti `minisoldierselectwnd.xml` dan `skilllistwnd.xml`. Panel sandbox dan menu tetap khusus web.
- `scripts/import-origin-effects.mjs` menghasilkan 119 skrip efek, 116 tekstur dan 43 mesh. Importer juga mengekspor 86 suara dan penanda audio untuk 111 aksi, termasuk suara ayunan, benturan dan tangkisan. Penanda animasi dan konfigurasi senjata mengatur efek pada karakter, lingkaran target, proyektil serta benturan. Sebanyak 54 aksi menggunakan jejak senjata dari `trail_s`, `trail_e` dan titik kontrol mesh. Sebanyak 22 aksi mengubah skala tangan selama animasi. Renderer membatasi partikel awal hingga empat per emitter dan menyederhanakan pencahayaan.
- `ioRollingDash.cpp` dan `hunter_dash_rolling.ani` mengatur roll Ranger. Gerakan berlangsung 27 frame, menerima input lanjutan mulai frame 12 dan menjalankannya saat roll selesai. Tahan `D` pada urutan kombo yang sesuai untuk memakai variasi serangan kedua atau ketiga Titan dan serangan keempat Knight.

**Batas verifikasi.** Belum ada perbandingan frame demi frame dengan executable Windows. Simulasi membulatkan waktu ke 60 Hz dan memakai silinder sebagai perkiraan bentuk tubuh sasaran. Aksi tanpa sampel memakai volume serangan sederhana. Hitstop, bantuan bidik, respons benturan dan aturan juggle juga masih disederhanakan. Armor class, speed class, pertumbuhan level, varian upgrade, efek tertunda Champion dan seluruh perbedaan aturan antar mode belum direplikasi lengkap. Kamera memakai FOV 35° serta rasio zoom charge dari client dan tetap menyesuaikan jarak agar kedua pemain terlihat.

#### Modul C++ dan WebAssembly

`stepWorld` memakai modul yang sama untuk latihan, prediksi browser, dan pertandingan di server. [Adapter C++](packages/shared/native/origin.cpp) menghubungkan potongan sumber LSClient dengan [pemanggil TypeScript](packages/shared/src/sim/wasm/origin.ts). State pertandingan tetap tersimpan di `WorldState` agar prediksi dapat diulang dari snapshot.

**Sumber LSClient yang digunakan langsung**

| Sumber | Pemakaian dalam simulasi |
| --- | --- |
| `ioItem.cpp`, `ioRestorationGaugeBuff.cpp` | Pemulihan dan pemakaian gauge, serta pemilihan slot dengan persentase terendah untuk Fighting. Slot pasif dan slot pemilik dikecualikan sebelum pemilihan. |
| `ioWeapon.cpp`, `PlayEntityHelpStruct.h` | Cabang damage tetap dengan pengali charge dan serangan pemilik, serta batas dorongan balik Reflex dan Back Guard. |
| `ioLaserItem.cpp` | Pengisian energi dan pemakaian energi tembakan. Simulasi mempertahankan pecahan milidetik pada 60 Hz. |
| `ioBaseChar.cpp`, `VeryOftenUseDefine.h` | Interval reservasi kombo, waktu guard, jeda pukulan, pemulihan HP, momentum lompatan, geseran darat dan input untuk mempercepat bangun saat terbakar. |
| `ioBaseCharApplyWoundedNew.cpp` | Reaksi pukulan beruntun dan pengurangan daya angkat saat juggling. |

**Aturan web yang dipindahkan ke C++**

- [Combat dan gear](packages/shared/native/gameplay.hpp) menghitung damage setelah buff, guard dan HP, memilih reaksi luka, memproses timer buff dan efek berkala, serta mengatur input, charge, pembatalan serangan, waktu kombo, cooldown dan amunisi.
- [Geometri](packages/shared/native/geometry.hpp) mentransformasi hitbox animasi, menguji kontak terhadap silinder, mencari titik benturan, memisahkan pemain, menangani pilar dan pagar, serta menghitung tinggi lantai dari segitiga arena. TypeScript mengelompokkan segitiga berdasarkan lokasi. Setiap panggilan WASM membaca maksimal 64 segitiga.
- [Gerakan](packages/shared/native/movement.hpp) menghitung percepatan, gesekan, gravitasi, posisi pemain, proyektil dan gear, serta membatasi bidikan dan menilai sasaran tembakan.

TypeScript masih mengurutkan langkah simulasi, memilih data hero dan gear, menjalankan transisi karakter dan efek khusus skill, mengelola pertandingan, serta mengirim snapshot. React dan Three.js menangani antarmuka dan rendering. Bentuk tubuh silinder, aturan pembulatan HP dan adaptasi hero web tetap berlaku. Pengujian regresi membandingkan simulasi dengan versi web sebelumnya. Belum ada perbandingan frame demi frame dengan executable Windows.

**Memori bersama** dipakai untuk hasil sementara selama satu panggilan sinkron. Salin angka dari buffer sebelum memanggil fungsi yang sama lagi. Jangan menaruh referensi buffer di `WorldState`. Skrip build menghasilkan tipe parameter dari deklarasi `EXPORT` di C++ dan memeriksa jumlah parameternya terhadap modul yang dikompilasi.

**Build biasa** memakai byte WASM dari `packages/shared/src/sim/wasm/origin.generated.ts` secara sinkron. Sertakan berkas ini saat menyalin proyek. Browser dan Node harus mendukung WebAssembly. Tidak perlu memasang compiler untuk memainkan game atau menjalankan tes.

**Kompilasi ulang** memakai Zig 0.14.1 dan `origin/extracted/src/src/LSClient`. Jika direktori itu tidak tersedia, skrip memakai `bsdtar` untuk mengambil berkas sumber yang diperlukan dari `origin/LS.rar` ke direktori sementara. Skrip memeriksa hash potongan kode sebelum mengompilasi. Bila versi sumber berubah, periksa rentang baris di [skrip build](scripts/build-origin-wasm.mjs) dan sesuaikan adapter sebelum memperbarui hash.

```sh
# Jika Zig belum ada di PATH, pasang lokal sekali di macOS atau Linux
python3 -m pip install --target .turbo ziglang==0.14.1
pnpm build:wasm
pnpm build:wasm --check
pnpm build
pnpm test
```

Gunakan variabel lingkungan `ZIG` untuk menunjuk executable lain. Setelah mengubah modul, bangun ulang dan mulai ulang browser serta server bersama agar keduanya menjalankan versi yang sama.

### 1.3 Mekanik arena

**Pergantian hero.** Pilih hero awal di menu. Profil lama mempertahankan urutan pilihan dan mendapat slot tambahan sampai semua 28 hero tersedia. Gunakan `Page Up` atau `Page Down` untuk berpindah halaman. Tekan angka `1`–`8` atau klik slot di HUD pada halaman aktif. `Tab` memilih hero berikutnya. HP, gear, dan gauge disimpan per hero. Cooldown pergantian tetap 500 ms. Ganti hero tidak memberi hit gratis.

**KO dan respawn.** Saat hero KO, tim lawan langsung mendapat skor meskipun semua hero cadangan masih sehat. Jika satu hit hanya melepaskan gear, skor tetap. Hero yang respawn kembali dengan HP, guard, gear bawaan, dan gauge penuh. Kamu bisa pindah hero lalu memilihnya lagi. HP dan gear hero cadangan tetap tersimpan.

- Di 1v1 dan 2v2, setiap KO memberi lawan 1 poin dan mengurangi 1 nyawa pemain. Setelah nyawa habis, pemain tereliminasi. Jika waktu habis, skor KO menentukan pemenang. Jika skor seri, sisa HP menjadi penentu.
- Di Fight, setiap KO memberi lawan 10 poin. Target kemenangan 50 poin.
- Di Prisoner, setiap penangkapan memberi lawan 1 poin. Hero dapat dipakai kembali setelah dibebaskan atau saat ronde berikutnya dimulai. Tim pertama yang menang 3 ronde memenangi pertandingan.
- Di Training, pemain dan dummy bisa respawn tanpa kehilangan nyawa atau menambah skor tim.

**Gear jatuh.** Saat gear menyerap hit fatal, target tetap menerima reaksi dari jenis serangan tersebut. Pukulan ringan, stun dan lontaran mempertahankan efek masing-masing. Saat indikator muncul, diam lalu tekan `A` (klasik) atau `K` / `Space` (modern). Pada preset klasik, `Space` juga bisa dipakai sambil berjalan. Klik indikator untuk mengambil atau menukar item. Arah + lompat tetap melompat. Alur mengikuti `ioPlayStage.cpp` dan `ioBaseChar.cpp`. Simulasi memilih item terdekat dalam jangkauan, mengembalikan gear lama ke arena dan mempertahankan gauge masing-masing. Model memainkan `public_pickup.ani` selama 34 frame. Serangan mengikuti senjata yang dipakai. Tanpa senjata, tiga pukulan, serangan dash serta serangan lompat berasal dari bagian `character1` pada `sp2_char.ini` dan grup atribut 000.

**Sandbox.** Buka **Training Dummy → Hero** untuk memilih satu dari 28 hero. Ganti hero dummy kapan saja tanpa mengubah HP atau hero pemain. Pilihan hero dan perilaku dummy tetap berlaku setelah reset atau ganti map selama sesi yang sama.

Aktifkan **Unlimited Skills** untuk mengisi gauge semua hero pemain dan menghentikan konsumsi gauge. Skill tetap mengikuti durasi animasi, status karakter, dan syarat gear. Skill pasif tetap mengikuti syarat masing-masing. Ganti map dari panel latihan untuk memulai ulang duel dengan pengaturan dummy dan Unlimited Skills yang sama. Opsi ini tidak berlaku bagi dummy, Fight, Prisoner, atau room online.

**Urutan serangan.** Sesuai `ioAttackAttribute.cpp`, `_pre_delay` mengatur persiapan dan `_delay` mengatur pemulihan. Mulai penanda `key_reserve`, ketukan `D` berikutnya disimpan sampai ayunan selesai. Tanpa ketukan lanjutan, karakter memainkan animasi kembali ke posisi siap jika tersedia. Tabel menunjukkan frame pertama `fire_s` sejak aksi dasar dimulai pada 60 Hz. Untuk tembakan, angka ini menandai peluncuran proyektil. Waktu untuk membedakan ketukan dari tahan tombol dan waktu terbang proyektil dihitung terpisah.

| Hero | Batas lari (m/s) | Ketuk ganda (m/s) | Frame pertama D aktif | Pilihan saat menyerang |
| --- | --- | --- | --- | --- |
| Iron Knight | 5,4 | Lari 7,13 | 12 | Sambung tusukan yang kena dengan lompat atau lari setelah 6 frame pemulihan |
| Shadow Ranger | 5,7 | 20 saat awal roll, kemudian melambat | 13 | Guling setelah 8 frame pemulihan tembakan charge |
| Titan Heavy | 4,7 | Lari 6,20 | 12 | Sambung ketuk atau tahan D ketika indikator kombo muncul |
| Fire Mage | 5,1 | Serangan tongkat | 12 | Ubah arah Teleport selama persiapan |
| Kage Ninja | 6 | Lari 7,92 | 11 | Ketuk D dua kali saat berlari untuk menyambung dua tebasan maju |
| Wild Boxer | 6 | Lari 7,92 | 11 | Berlari setelah 5 frame pemulihan pukulan charge |
| Viking | 5,1 | Lari 6,73 | 13 | Tahan D untuk tebasan berat atau gunakan Cow Fork saat terpukul |
| Taekwon Master | 6 | Lari 7,92 | 11 | Tahan D untuk melontarkan lawan atau sambung D kedua saat melompat |

**Permukaan map.** Importer memakai berkas `.cms` dan `manifest.json` lokal di `apps/web/public/assets/maps/<nama-map>/`. Hasilnya berupa 1.105 segitiga pijakan untuk simulasi 60 Hz di web dan server. Pengambilan sampel lantai memperhitungkan kemiringan dan ketinggian. Tabrakan setiap dinding vertikal dan ornamen belum dimodelkan.

- **Colosseum** memiliki lantai terbuka dan batas ring-out mengikuti tepi arena.
- **Cube Agora** memiliki teras bertingkat, lubang, dan dua pelontar. Balok tinggi menghalangi gerakan dan proyektil dari bawah.
- **Gold Mine** memiliki cekungan, jalur sempit, jembatan dan dua pagar yang bisa pecah akibat knockback.
- **Sky Citadel** memakai platform satu arah, pilar untuk wall bounce, pelontar dan pagar.

Posisi pagar dan pelontar merupakan pilihan desain web. Bot memeriksa jalur pendek di depannya untuk memilih lompat atau memutar.

- **Mekanik Inti Lost Saga (Sudah Ada)**:
  - Gerakan 8 arah, **ketuk ganda sesuai senjata**, Jump, dan Attack Combo. Simulasi menyimpan ketukan selama *hitstop* dan menghitung batas 7 frame saat aksi berjalan lagi.
  - **Air Tumble** memberi lompatan kedua dengan arah yang bisa dipilih. Ranger dasar hanya bisa berguling di tanah. Mage dan Ninja bisa melompat dua kali dengan senjata bawaan.
  - **Bidikan proyektil** membantu memilih target di depan sesuai jarak proyektil. Bidikan busur saat charge dibatasi 6,5 m dengan sudut total 120°. Arah dan kemiringan tembakan terkunci saat proyektil keluar. Lawan masih bisa menghindar.
  - **Kamera arena** mengikuti posisi dan ketinggian petarung yang aktif serta rasio layar. Di Training, indikator waktu membantu pemain menyambung combo, melepas charge, melakukan counter, atau berguling saat jatuh.
  - **Tahan D** memicu serangan melee satu kali atau membuka bidikan busur dan tongkat.
  - **Guard / Block**, **Guard Break**, dan **Guard Counter (`S → D`)** dengan *invulnerability* singkat.
  - **Half-Faint (`FAINT`)** dengan efek bintang pusing, **Air Juggle** + gravity/knockback scaling, **Pantulan khusus BOUND_BLOW**, **Knockdown**, **Directional Wakeup Roll**.
  - **Gear Drop & Skill Stealing**: HP mencapai `0` saat masih memakai gear menjatuhkan 1 gear (`helm → trinket → armor → weapon`) dan menyisakan `1 HP` sampai benar-benar *naked*; gear di arena bisa dipungut kembali atau dicuri lawan (gear lintas hero ditandai `MIXED`).
  - **Gauge skill** pulih sesuai status karakter setiap 125 ms.
  - **Swap Hero real-time** (`1–8` atau `Tab`) + respawn dengan hero yang sama + **Soft Target-Assist** (`3.5m`).
- **Mode & Meta Layer**: Training Sandbox (dummy `idle`/`guard`/`jump`/`attack`), Multiplayer Online **1v1 & 2v2**, Auth (`register/login/JWT`), Loadout & Keybinding sync, Leaderboard & Match History (`apps/api` Hono + `node:sqlite`).

---

## 2. Spesifikasi Kontrol & Keybinding (Default: Lost Saga Classic)

Preset default di `San Saga` kini adalah **`lost_saga`** yang mendukung **1-key shortcut (`Q/W/E/R`)** sekaligus **chord klasik (`AS/AD/ASD/SD`)** agar nyaman di keyboard browser modern:

| Aksi | Lost Saga Classic (Default) | Keterangan |
| :--- | :--- | :--- |
| **Gerak** | `Arrow Keys` | 8 arah relatif kamera |
| **Ketuk ganda** | Dua ketukan arah dalam 300 ms atau arah + `Shift` | Lari dengan senjata melee, guling dengan busur, serang dengan tongkat |
| **Jump** | `A` | Tekan `D` setelah lepas landas untuk menyerang di udara |
| **Lompat kedua** | Arah + `A` saat melompat | Tersedia dengan armor Air Tumble atau senjata bawaan Mage dan Ninja |
| **Guard / Block** | `S` | Tahan `S`, lalu tekan `D` sesudah menangkis untuk melakukan **Guard Counter** |
| **Attack / Combo** | `D` / `Klik Kiri` | Ketuk berirama untuk kombo. Tahan untuk serangan berat atau membidik |
| **Trinket Skill** | **`Q` / `AS`** | Slot skill ke-1 (jubah/trinket) |
| **Helm Skill** | **`W` / `AD`** | Slot skill ke-2 (helm) |
| **Armor Skill** | **`E` / `ASD`** | Aktifkan armor. Reflex dan Air Tumble bekerja otomatis |
| **Weapon Skill** | **`R` / `SD`** | Tekan `S` dan `D` bersamaan dalam 50 ms. Gunakan `R` jika sudah menahan `S` |
| **Swap Hero** | `1`–`8`, `Tab` atau klik slot | Pilih hero atau berpindah ke hero berikutnya yang masih hidup |
| **Hitbox Debug** | `F3` / `` ` `` | Toggle wireframe hurtbox/hitbox, FSM, & frame counter |

> [!TIP]
> Pemain tetap bisa berpindah ke mode **Custom / Rebindable** di menu **Keybinds** dan menyimpan konfigurasi ke `localStorage` atau ke profil akun (`apps/api`). Urutan tampilan slot skill di HUD mengikuti urutan Lost Saga: **Trinket (`Q / AS`) · Helm (`W / AD`) · Armor (`E / ASD`) · Weapon (`R / SD`)**.

---

## 3. Tech Stack & Struktur Monorepo Aktual

| Layer | Teknologi | Alasan / Catatan |
| :--- | :--- | :--- |
| **Monorepo & Build** | `pnpm` + **Turborepo** + TypeScript | Berbagi logika simulasi, skema paket, keybinding, dan data hero antar client/server/api. |
| **3D Renderer** | **Three.js** + `GLTFLoader` + `GLTFExporter` | Loop `requestAnimationFrame` terpisah dari React, dukungan `.glb` + `AnimationMixer` crossfade. |
| **UI / HUD / Menu** | **React 19** + **TailwindCSS v4** + Zustand | Overhead HP & 4 gear dots, 4 slot gauge skill `0–100%`, Lobby, Auth, Rankings, Keybinds. |
| **Physics & Combat Sim** | TypeScript dan C++/WASM pada **60 Hz** (`packages/shared`) | Zero DOM/Three.js/Node imports, bebas `Math.random()`, teruji headless dengan Vitest. |
| **Real-time Game Server** | Node.js (TS) + `ws` (`apps/game-server`) | Authoritative room 1v1 & 2v2, loop 60Hz, snapshot 30Hz dengan akumulasi `SimEvent[]`. |
| **Meta / Auth API** | **Hono** + **`node:sqlite`** (`apps/api`) | Ringan tanpa setup Postgres eksternal saat dev lokal; siap migrasi ke PostgreSQL nanti. |
| **Asset Pipeline** | `.glb` binary (`apps/web/scripts/generate-hero-glbs.mjs`) | Generator 3 hero artikulasi (23 clip masing-masing); bisa ditimpa `.glb` hasil Blender. |
| **Testing** | **Vitest** | 138 simulasi, 21 parser io3d, 6 katalog, 3 API dan 6 tes web dengan Node.js. |

```text
san-saga/
├── package.json
├── pnpm-workspace.yaml
├── turbo.json
├── tsconfig.base.json
├── apps/
│   ├── web/                       # Vite + React 19 + Three.js + TailwindCSS v4
│   │   ├── scripts/
│   │   │   └── generate-hero-glbs.mjs  # Generator 3 .glb + 23 animation clip
│   │   ├── public/assets/models/  # iron_knight.glb, shadow_ranger.glb, titan_heavy.glb
│   │   └── src/
│   │       ├── game/              # Engine TS murni (TERPISAH dari React)
│   │       │   ├── GameApp.ts     # Loop 60Hz, prediction, interpolation, events
│   │       │   ├── Renderer.ts    # Sky Citadel, corner braziers, follow camera
│   │       │   ├── EntityView.ts  # .glb + AnimationMixer + fallback rig + faint stars
│   │       │   ├── ModelLoader.ts # Fetch/parse .glb + SkeletonUtils.clone
│   │       │   ├── InputBuffer.ts # Preset lost_saga/modern, Q/AS W/AD E/ASD R/SD, 2× dash
│   │       │   ├── VfxManager.ts  # Hit spark, slash, dust, dropped gear meshes
│   │       │   ├── SfxManager.ts  # Procedural Web Audio API SFX
│   │       │   └── DebugOverlay.ts# Wireframe hitbox/hurtbox/projectile
│   │       ├── components/        # AuthModal, LeaderboardModal, KeybindingsModal
│   │       ├── hud/               # GameHud (overhead HP/gear, skill gauges, swap)
│   │       ├── screens/           # TitleScreen, LobbyScreen
│   │       ├── services/          # apiClient.ts
│   │       └── store/             # Zustand bridge + localStorage persistence
│   ├── game-server/               # Authoritative 60Hz WebSocket server (port 2567)
│   │   └── src/
│   │       ├── index.ts
│   │       ├── rooms/ArenaRoom.ts
│   │       └── services/MatchResult.ts
│   └── api/                       # Hono + node:sqlite Meta API (port 3001)
│       └── src/
│           ├── index.ts
│           ├── app.ts
│           ├── auth/crypto.ts
│           ├── db/database.ts
│           └── __tests__/api.test.ts
└── packages/
    └── shared/                    # Single source of truth (client, server, api)
        └── src/
            ├── sim/               # constants, physics, fsm, combat, step, __tests__
            ├── data/              # arenas/sky_platform, heroes, skills
            ├── protocol/          # messages.ts (termasuk droppedGears)
            └── types/             # PlayerState, WorldState, Keybindings, Meta types
```

---

## 4. Catatan awal sebelum integrasi aset dan enam hero

Bagian ini merekam kondisi awal sebelum fase integrasi. Lihat bagian 1 untuk implementasi saat ini.

### A. Karakter Masih Sangat Jauh Berbeda
1. **Proporsi & Siluet**: Generator `.glb` saat ini masih menghasilkan karakter kotak/robot low-poly, jauh dari proporsi ikonik **chibi/SD anime (~1:3.5)** *Lost Saga* dengan kepala/wajah ekspresif, rambut dinamis, anggota tubuh *tapered*, serta senjata/jubah berukuran besar (*oversized stylized silhouettes*).
2. **Cel-Shading & Outline (`ioEdgeRender`)**: *Lost Saga* menggunakan shading kartun/toon tegas + **garis tepi hitam (*edge outline*)** (`ioEdgeRender.cpp`), bukan material plastik PBR gelap.
3. **Animasi & Integrasi `io3d` ke Gameplay**: Animasi bawaan belum memiliki *anticipation–follow-through* tajam seperti `.ani` asli. Parser `.skl/.msh/.ani/.dds` baru aktif di `Io3dLabModal`, belum dipasang langsung ke karakter *playable* di `EntityView.ts`.

### B. Map & Lingkungan Masih Sangat Jauh Berbeda
1. **Visual & Atmosfer Terlalu Gelap**: Arena `sky_platform` saat ini berupa kotak batu gelap di ruang hampa malam, berbeda total dari arena *Lost Saga* yang **cerah, penuh warna, ber-skybox siang hari**, dan punya tema kuat (*Cube / Sky Island*, *Wild West*, *Colosseum*).
2. **Geometri & Tema**: Belum ada map selector dan belum ada 3 map ikonik dengan tangga, jembatan sempit, atap 2 lantai, peti/barel hancur, dan visual jurang awan/ngarai di *drop-zone*.
3. **Integrasi `.msh/.txt/.dds/.cms` Asli**: Peta di `Shipping/map.iop` (mis. `colosseum01`, `cube_agora`) menggunakan script material `.txt` (`LightMap` + `tex_coord_set 1` diffuse `.dds`) dan collision mesh biner `.cms` (`COL_MESH_TOKEN` v5000). Tanpa loader ini di `Renderer.ts`, map web belum bisa menyamai skala & layout asli.

### C. Gameplay & Camera Feel Masih Jauh dari `LSClient`
1. **Kurva Knockback & Jatuh (`BlowWoundedState`)**: Belum mengadopsi sub-state `BW_BLOWING`, `BW_BLOW_ENDED`, `BW_GETUP`, `BW_BOUND_BLOWING` serta rumus `m_fCurGravityGapAmt = m_fGravityAmt - m_fCurJumpPowerAmt` dari `ioBaseCharApplyWoundedNew.cpp`.
2. **Cancel & Opsi Bertahan/Menyerang**: Belum ada **`CS_DEFENSE_CANCEL`** (cancel serangan ke guard), **`CS_EXTEND_DASH`** (rantai dash unik tiap hero), **Down-Attack / OTG** (memukul lawan yang masih rebah sebelum getup), dan **Skill Startup Invulnerability / Super Armor**.
3. **Kamera Arcade (`ioPlayStage`)**: Kamera web masih terlalu tinggi & jauh (`y=8.6, z=13.5, fov=48`). Di `ioPlayStage.cpp`, default kamera adalah `fov = 45`, `lookat_height_offset = 200`, `default_height = 400`, `default_distance = 1000` (rasio lebih rendah & dekat sehingga aksi terasa besar dan *punchy*) ditambah *stepped camera shake* **`60ms`** (`m_fCameraShakeOffsetX = 15.0f`).

### D. Mode Permainan & Variasi Hero
- Saat ini baru ada **Training** dan **Deathmatch (1v1/2v2)** dengan 3 hero. Mode ikonik **Prisoner** (`catchmode.ini`) dan **Fight / Champion** (`fightmode.ini`), serta arketipe *Assassin/Ninja*, *Mage*, dan *Boxer/Taekwondo* belum diimplementasikan.

---

## 5. Roadmap Eksekusi (Selesai & Rencana Lanjutan)

### Phase 0 — Setup Monorepo & Fondasi ✅
- [x] Inisialisasi monorepo `pnpm` + Turborepo (`apps/web`, `apps/game-server`, `apps/api`, `packages/shared`).
- [x] Konfigurasi `tsconfig.base.json` dan Vitest.
- [x] Render scene Three.js + React HUD + koneksi WebSocket ke `apps/game-server`.

### Phase 1 — Offline Combat Sandbox ✅
- [x] Fixed-timestep 60Hz di `packages/shared/src/sim/`.
- [x] Gerakan 8 arah, dash, jump, fall, deteksi drop-zone.
- [x] Character FSM dasar + `DebugOverlay` (wireframe hurtbox/hitbox/projectile) + dummy target.
- [x] Unit test Vitest untuk transisi FSM, collision, guard break, drop-out, determinisme.

### Phase 2 — Hero Roster, Gear Skills & Swap System ✅
- [x] Skema data-driven `HeroDef`, `AttackMoveDef`, `SkillDef`.
- [x] 3 hero starter (`iron_knight`, `shadow_ranger`, `titan_heavy`) + 12 gear skill.
- [x] 4 slot skill gear + **Swap Hero** real-time + input buffer 7-frame & cancel window.

### Phase 3 — Multiplayer 1v1 & 2v2 ✅
- [x] `ArenaRoom` di `apps/game-server` (create/join, team switch, ready, rematch, match timer).
- [x] Client-side prediction & reconciliation + entity interpolation (~90ms) + simulasi latency.

### Phase 4 — `.glb` Pipeline & Game Feel Dasar ✅
- [x] `ModelLoader` (`.glb` + `AnimationMixer` crossfade) + generator `generate-hero-glbs.mjs` (3 hero × 23 clip).
- [x] VFX hit spark, swing trail, dust puff, swap pillar, ring-out splash, hit-flash, floating damage.
- [x] `SfxManager` (Web Audio API) untuk combat, gear drop/pickup, faint, bounce, guard counter.

### Phase 5 — Meta Layer (Auth, Loadout, Leaderboard & Keybinds) ✅
- [x] `apps/api` (Hono + `node:sqlite`) untuk register/login/JWT, loadout, keybindings.
- [x] Reporting hasil match dari `apps/game-server` ke `apps/api`.
- [x] Modal `AuthModal`, `LeaderboardModal` (Leaderboard + History), `KeybindingsModal` (termasuk preset **`lost_saga`** default `Q/AS, W/AD, E/ASD, R/SD`).

### Phase 5.5 — Lost Saga Core Signature Mechanics ✅
- [x] **Gear Drop & Skill Stealing** (survive di `1 HP` sampai naked, kristal gear 3D di arena, label `STOLEN`).
- [x] **Hold-D Charge Attack**, **Half-Faint (`FAINT`)**, **Pantulan khusus BOUND_BLOW**, **Guard Counter (`S → D`)**, **Directional Wakeup Roll**.
- [x] **Skill Gauges (`0–100%`)**, **ketuk ganda sesuai senjata**, **Soft Target-Assist (`3.5m`)**.
- [x] **Overhead HP Bar + 4 Gear Slot Dots** di atas kepala setiap fighter.
- [x] Keybinding final: **`Q / AS` (Trinket)**, **`W / AD` (Helm)**, **`E / ASD` (Armor)**, **`R / SD` (Weapon)**.

---

### Phase 6 — Authentic Lost Saga Combat Feel ✅
- [x] **Snappy Arcade Movement**: Kurangi inersia berbelok/berhenti, tambahkan *ground shadow blob* tegas di bawah kaki setiap karakter untuk akurasi membaca posisi jatuh saat air juggle.
- [x] Pergantian hero di dekat lawan dan di tengah kombo tidak menghasilkan serangan otomatis.
- [x] **Serangan saat berlari dan melompat** mengikuti kemampuan senjata yang dipakai.
- [x] **Wall-Bounce & Obstacle Collision**: Jadikan 4 pilar sudut/dinding parsial sebagai collider fisik yang memicu *wall-bounce* saat lawan terlempar keras.
- [x] **Reaksi pukulan** membedakan pusing sementara dari limbung yang berakhir jatuh.
- [x] **Ranged Aim Reticle**: Tambahkan indikator arah/kunci target jarak jauh untuk `shadow_ranger`.
- [x] **Training Frame Data Bar**: Visualisasi bar startup / active / recovery / cancel frame real-time saat `DebugOverlay` aktif.

### Phase 7 & 8 — Plan Pengembangan Lanjutan (Two-Track)

Untuk tetap produktif selama **client Lost Saga masih dalam proses download**, pengembangan dibagi menjadi **2 jalur (Track)**:

#### Track A — Dapat Dikerjakan Sekarang (Tanpa Menunggu Client LS)

##### Phase 7A — Modular Character Assembly & Visual Gear Drop ✅
- [x] Pecah render karakter di `EntityView.ts` / generator model menjadi **`BaseBody` + 4 Modular Gear Slot** (`weapon`, `armor`, `helm`, `trinket`) yang berbagi **1 skeleton**.
- [x] Saat terjadi **Gear Drop**, mesh gear terkait benar-benar **lepas dari tubuh karakter** (sampai tersisa *base body / naked*), dan mesh asli gear itulah yang memantul & tergeletak di lantai arena (bukan sekadar kristal oktahedron).
- [x] Saat pemain memungut / mencuri gear lawan, **mesh + warna/tekstur gear lawan langsung terpasang secara visual** di tubuh hero.
- [x] Siapkan dukungan override tekstur UV per slot (*material swap*) agar kompatibel dengan konsep **Gear Design (GD)** ala `Trisnox/Lost-Saga-GD-Scraper`.

##### Phase 7B — Custom Gear Mixing & Armory UI ✅
- [x] Implementasikan sistem **Custom Loadout** di `packages/shared` & `apps/api`: campur-aduk `Weapon`, `Armor`, `Helm`, dan `Trinket` lintas hero (mis. *Iron Knight* memakai *Trinket Shadow Ranger* & *Helm Titan Heavy*).
- [x] Tambahkan layar **Armory / Gear Mixer** di `apps/web` dengan preview karakter 3D interaktif, kartu stat/deskripsi skill, dan penyimpanan loadout ke `localStorage` + `apps/api`.
- [x] Siapkan adapter ikon/tag sumber hero & properti skill (siap dipetakan ke skema `hero.json`, `gears.json`, dan `ui-imageset.json` dari `vexakuro67/lostsaga-database` saat asset client tersedia).

##### Phase 7C — Arcade Visual/Audio Polish & Arena Multi-Elevasi ✅
- [x] **Ribbon Weapon Trail** berbasis `BufferGeometry` dinamis (menggantikan torus slash singkat) + *additive glow*.
- [x] **Arcade Announcer Callouts** (banner animasi tengah layar: `FIGHT!`, `COUNTER!`, `GEAR DROP!`, `WALL BOUNCE!`, `RAILING BROKEN!`, `RING OUT!`, `K.O.!`) + **micro hit-zoom** kamera pada *finisher*.
- [x] **Map Multi-Elevasi**: tambahkan 2 platform bertingkat (`y = 2.0`), 2 **jump pad** berdenyut, dan 2 pagar tepi yang bisa hancur (*breakable railing*).

#### Track B — Client Lost Saga Sudah Diekstrak (`origin/extracted/`) ✅

##### Phase 8A — Native `io3d` Parser / Pipeline `.iop` → `.skl + .msh + .ani + .dds` ✅
- [x] Ekstrak arsip `origin/LS.rar` (`4.4 GB` → `15 GB`, folder `origin/` diabaikan di `.gitignore`).
- [x] Bangun CLI unpacker zero-dependency `scripts/unpack-iop.mjs` untuk membuka `io3DEngine/Shipping/rs.iop` (`42,176` entri) & `map.iop` (`31,916` entri) dengan dukungan header ZIP yang dimodifikasi + dekripsi PKZIP ZipCrypto (`iosuccess#@` untuk `LCT_KOREA`), dan ekstrak sampel ke `origin/unpacked/sample/`.
- [x] Bangun parser biner murni TypeScript `packages/shared/src/io3d/` (`binaryReader.ts`, `parseSkl.ts`, `parseMsh.ts`, `parseAni.ts` dengan `QComp::DecompSmallThree` & `Decomp8Bytes`, serta `parseDds.ts` untuk `DXT1`/`DXT3`/`DXT5`/`BGRA8`/`RGBA8`) + bridge Three.js `apps/web/src/game/io3d/io3dThreeBridge.ts` (`buildThreeSkeleton`, `buildThreeMesh`, `buildThreeAnimationClip`, `buildThreeDdsTexture`, `applyGearDesignTexture`) dan terverifikasi via Vitest (`packages/shared/src/io3d/__tests__/io3d.test.ts`).
- [x] Tambahkan **io3d Lab Previewer** (`apps/web/src/components/Io3dLabModal.tsx`) yang diakses dari `TitleScreen` untuk memuat/drag-drop `.skl`, `.msh` (multi-layer), `.ani`, dan tekstur `.dds` / GD (`.png/.jpg`) secara lokal dengan orbit camera & kontrol playback.

##### Phase 8B — Importer Data `lostsaga-database` & Config `Server/Configs/ls_gamesvr/config/` ✅
- [x] Bangun parser INI murni TS (`packages/shared/src/data/catalog/parseIni.ts`, `types.ts`) dan script CLI zero-dependency `scripts/import-ls-catalog.mjs` untuk membaca `ls_skill.ini` (`1,034` skill, `10` max-value tier), `catchmode.ini`, `fightmode.ini`, `sp2_extraitem_info.ini` (`877` unique extra item code), serta dukungan opsional `--lostsaga-db`.
- [x] Ekstrak parameter balance & aturan mode nyata ke `packages/shared/src/data/catalog/lsModeRules.ts` & `lsSkillStats.ts` (plus export JSON penuh ke `origin/unpacked/catalog/ls-skills-full.json`, terverifikasi via `catalog.test.ts`).

##### Phase 8C — Origin Client Bridge, `ioPlayStage` Camera & `LSClient` Combat Parity ✅
- [x] **Phase 8C-1 (Slice Ini)**:
  - [x] Parser biner **`.cms`** (`parseCms.ts`, `COL_MESH_TOKEN`, v5000) & parser script material **`.txt`** (`parseMaterialTxt.ts`, `LightMap` + `tex_coord_set 1`).
  - [x] Script ekstraktor map lokal `scripts/extract-origin-map.mjs` (`colosseum01`, `cube_agora`, `coalmine01` → `apps/web/public/assets/maps/`).
  - [x] Bridge Three.js: `createToonGradientMap`, `applyToonCelShading` (`ioEdgeRender` black outline), `buildThreeMultiMaterialMesh` (`uv0` + `uv1`), dan `buildThreeCollisionWireframe`.
  - [x] Port **Kamera Arcade `ioPlayStage.cpp`** (`fov = 45`, rasio `height=400 / dist=1000 / lookat=200`, shake stepped **`60ms`**) + **skybox siang cerah** + auto-load visual map origin asli (`tryLoadOriginMapVisual`) di `Renderer.ts` + toon outline di `EntityView.ts`.
- [x] **Phase 8C-2 (Combat Parity)**:
  - [x] `CS_DEFENSE_CANCEL` (cancel startup/recovery combo normal ke `GUARD`), **Down-Attack / OTG** pada `KNOCKDOWN` (izin per kontak dari `enable_down_attack`), **`m_fCurGravityGapAmt`** (*post-apex* gravity `1.16×` saat `AIR_JUGGLE`), dan `GETUP_INVULN_FRAMES = 30` (`500ms` sesuai `sp2_char.ini`).
  - [x] **`CS_DOWN_ROLLING`** (early directional tech-roll saat `KNOCKDOWN`) & **`CS_EXTEND_DASH`** (rantai dash unik tiap arketipe: *ranged* evade invuln, *heavy* super armor, *melee* burst).
  - [x] Fix skala & elevasi lantai map asli via `.cms` (`colosseum01` `floorY=1425cm`, `cube_agora` `floorY=1898cm`, `coalmine01` `floorY=1414cm`; true 1:1 scale `0.0124`), fix orientasi hadap karakter origin (`+Z`), dan GPU-skinned `AnimateOutLine` outline.

##### Phase 9 — Character Fidelity Overhaul (Playable `io3d` Heroes + Cel-Shaded Outlines) ✅
- [x] **Playable Local `io3d` Hero Pack (`scripts/extract-origin-heroes.mjs` + `OriginHeroLoader.ts`)**: ekstrak & muat `human_man.skl` + `normal.skl` (retargeting `linkOffsetRate` & inverse bind matrix sesuai `ioBiped.cpp`), `human_body`, `human_face_1`, `hair_01`/`halfhair_01`, **8 set gear asli** (`001` Knight, `007` Walker/Robin Hood, `006` Savage Berserker, `004` Fire Mage, `017` Kage Ninja, `015` Wild Boxer, `016` Viking, `019` Taekwon Master), `33` tekstur `.dds`, dan **`304` clip `.ani`** langsung ke `EntityView.ts` (live Gear Drop ke naked body & rambut, plus fallback `.glb` otomatis).
- [x] **Live Arena Map Switcher**: toggle `Colosseum` (`colosseum01`), `Cube Agora` (`cube_agora`), `Gold Mine` (`coalmine01`), dan `Sky Arena` di `TitleScreen` dengan penyimpanan `localStorage`.
- [x] **Overhaul Proporsi SD/Chibi (~1:3.5)** pada fallback `generate-hero-glbs.mjs` untuk semua 8 hero (kepala ekspresif + mata anime + rambut chibi + senjata oversized).
- [x] **Ekspansi Arketipe Hero**: **Fire Mage** (`mage`), **Kage Ninja** (`assassin` + **Double Jump** + `scarf_snare` dengan stun sambil berdiri), **Wild Boxer** (`brawler` + rapid extend-dash chain), serta **Double Jump** di `shadow_ranger`.

##### Phase 10 — Iconic Maps, `.cms` Collision Physics & Classic Modes ✅
- [x] **3 Map Ikonik Asli + Map Selector (`TitleScreen` + sinkron online `ArenaRoom`)**:
  1. **Colosseum** (`colosseum01`, `floorY=1425cm`, `halfWidth=16.5m`, `6/6` tekstur).
  2. **Cube Agora** (`cube_agora`, `floorY=1898cm`, bertingkat `1.25m`/`2.5m` + 2 jump pad, `5/5` tekstur).
  3. **Wild West Gold Mine** (`coalmine01`, `floorY=1414cm`, catwalk `2.0m` + breakable canyon railings, `16/16` tekstur) + fallback **Sky Arena**.
- [x] **`.cms` Triangle Floor Sampler & Per-Arena Physics Parity**: `sampleCmsFloorHeight` di `parseCms.ts`, 4 `ArenaDef` terukur dari `.cms`, sinkronisasi `arenaId` end-to-end (`TitleScreen`, `LobbyScreen`, `ArenaRoom`, `Renderer`, `EntityView`).
- [x] **Mode Prisoner** (`LS_MODE_RULES.prisoner`: `round_time = 180000ms`, `win_need_round = 3`, capture `PRISONER` + *cincin pengikat 3D*, **hit-to-rescue rekan tim**, AI bot rescue, online room + offline `Prisoner 2v2 (Bots)`).
- [x] **Mode Fight / Champion** (`LS_MODE_RULES.fight`: `round_time = 100000ms`, `+10` skor per defeat, target `50` pts, online room + offline `Fight Brawl (Bots)`).

---

## 6. Analisa Arsitektur Client Asli (`origin/extracted/`)

Arsip `origin/LS.rar` (`4.4 GB`) berhasil diekstrak ke `origin/extracted/` (`15 GB`) dan berisi **source code penuh + config + resource archive** Lost Saga (khusus referensi riset lokal; folder `origin/` sudah masuk `.gitignore`):

| Folder | Isi Utama | Nilai untuk *San Saga* |
| :--- | :--- | :--- |
| `src/src/LSClient/` | Source C++ client (`ioBaseChar`, `ioBaseCharApplyWoundedNew`, `ioPlayStage`, `ioExtendDash`, `ioDefenseController`, `GameEnumType.h`) | Referensi *exact* FSM karakter, hit/blow/bound-blow, kamera, dan feel gerak. |
| `src/src/io3DEngine/` | Source engine (`ioEntityGroup`, `ioSkeleton`, `ioMesh`, `ioAnimation`, `ioMeshTrailer`) | Menjelaskan cara `ioEntityGroup` merakit `m_EntityList` (`.msh`) di atas 1 `m_pSkeleton` (`.skl`) + memutar `.ani` & ribbon trail. |
| `src/src/ioPac/` | Source packer/unpacker arsip `.iop` (`BigPac`, `PiecePac`) | Referensi untuk membaca arsip `rs.iop` & `map.iop` secara lokal. |
| `src/src/io3DEngine/Shipping/` | `rs.iop` (`346 MB`) & `map.iop` (`874 MB`) *(juga ada versi `LSClient/Debug/`)* | Arsip aset aktual (`.skl`, `.msh`, `.ani`, `.txt`, `.dds`, `.ini`). |
| `Server/Configs/ls_gamesvr/config/` | `ls_skill.ini`, `catchmode.ini`, `fightmode.ini`, `sp2_extraitem_info.ini`, `sp2_etcitem_info.ini`, `*_mode*_map.ini` | Angka balance & aturan mode nyata (`skill_cnt=1034`, cooldown, timer ronde). |
| `src/src/SP2LostSagaGameServer/` & `DBs/` | Source game server & SQL dump (`LosaGame.sql`, `LosaLogData.sql`) | Referensi struktur room, packet, dan skema akun/inventory. |

### Pemetaan `LSClient` Asli vs `San Saga` Saat Ini

| Konsep Asli (`LSClient` / `GameEnumType.h`) | Status di `San Saga` (`packages/shared` & `apps/web`) | Catatan / Gap |
| :--- | :--- | :--- |
| `CS_DELAY`, `CS_RUN`, `CS_DASH`, `CS_EXTEND_DASH`, `CS_JUMP`, `CS_FALL` | `IDLE`, `RUN`, `SPRINT`, `DASH`, `DASH_ATTACK`, `JUMP`, `FALL` | Aksi ketuk ganda mengikuti `dash_type` senjata. |
| `CS_ATTACK`, `CS_DASH_ATTACK`, `CS_NEW_JUMP_ATTACK`, `CS_USING_SKILL` | `ATTACK_COMBO`, `HOLD_CHARGE`, `HOLD_ATTACK`, `DASH_ATTACK`, `JUMP_ATTACK`, `SKILL_CAST` | Sudah mendukung `Hold-D`, `Dash-Hold-D` dan `Jump-Hold-D`. |
| `CS_DEFENSE`, `CS_EXTEND_DEFENSE`, `CS_WOUNDED_DEFENSE`, `CS_DEFENSE_ATTACK`, `CS_DEFENSE_CANCEL` | `GUARD`, `GUARD_COUNTER`, `GUARD_BREAK` | Guard bisa membatalkan startup dan recovery kombo. |
| `CS_WOUNDED`, `CS_BLOW_WOUNDED`, `CS_BOUND_BLOW_WOUNDED`, `CS_DOWN_ROLLING` | `HITSTUN`, `FAINT`, `KNEEL_FAINT`, `AIR_JUGGLE`, `KNOCKDOWN`, `GETUP_INVULN` | Asli memisahkan **sub-state `BlowWoundedState`** (`BW_BLOWING`, `BW_BLOW_ENDED`, `BW_GETUP`, `BW_BOUND_BLOWING`) + rumus `m_fCurGravityGapAmt = m_fGravityAmt - m_fCurJumpPowerAmt` agar kurva jatuh & bounce terasa konsisten. |
| `CS_DROP_ZONE_DOWN`, `CS_ESCAPE_PRISONER`, `CS_EXTRAITEM_CHANGE` | `DROP_OUT`, `SWAP_HERO` | Pukulan teman dapat membebaskan pemain setelah timer penahanan berakhir. |
| `ioEntityGroup` (`m_EntityList` + `m_pSkeleton`) | `EntityView.ts` (`BaseBody` + `GearSlot_*` + `GearMeshFactory`) | Klip skill gear campuran mengikuti hero asal gear pada skeleton bersama. |
| `ls_skill.ini` dan `sp2_char.ini` | `skillGauges` dari 0 sampai 100% | Katalog server memuat 1.034 skill. Simulasi memakai interval client 125 ms dan laju yang bergantung pada aksi. |
| `item_cam_*` dan `charging_cam_*` | `Renderer.ts` memakai FOV 35°, tinggi 5,4 m dan jarak 12 m | Zoom menyesuaikan senjata, jarak lawan dan ukuran layar. |
| `ioEdgeRender` (silhouette hitam) & `LightMap` material (`colosseum01.txt`: `uv0` LM + `uv1` diffuse) | `io3dThreeBridge.ts` (`applyToonCelShading`, `buildThreeMultiMaterialMesh`) | Outline toon aktif di karakter; lightmap shader penuh bisa disempurnakan di Phase 10. |
| `ioOpcodeManagerImpl.cpp` (`.cms` v5000 `COL_MESH_TOKEN`) | `packages/shared/src/io3d/parseCms.ts` | Pijakan diimpor lewat `scripts/import-origin-terrain.mjs` dan dibaca dengan `floorAt` di web dan server. |
| `sp2_char.ini` (`default_hp=196`, `default_speed=300`, `blow_state_protection_time=500ms`, `no_input_delay_time=500ms`) | `packages/shared/src/sim/constants.ts` | Referensi resmi untuk tuning rasa gerak & invuln bangun di Phase 8C-2. |
| `catchmode.ini` (`prisioner_wait_time = 5000ms`, `round_time = 180000ms`, `win_need_round = 3`) & `fightmode.ini` (`round_time = 100000ms`, `ready_state_time = 2000ms`) | Training & Deathmatch 1v1/2v2 (`180s`) | Parameter ronde resmi sudah diketahui untuk implementasi mode **Prisoner** & **Fight/Champion**. |

---

## 7. Referensi Ekosistem & Arsitektur Modular (`io3D` + Database + GD)

| Layer di *San Saga* | Referensi Utama | Peran & Nilai Tambah |
| :--- | :--- | :--- |
| **Katalog Hero, Gear, Icon UI & `.ini.iop`** | **`vexakuro67/lostsaga-database`** ([live](https://lostsaga-database.vercel.app)) | Dataset JSON (`hero.json`, `gears.json`, `etc-items.json`, `medals.json`, `pets.json`, `ui-imageset.json`, `ui-icons.json`) + parser `scripts/index.ts` untuk `sp2_*.ini.iop`. |
| **3D Modular Rig & Animasi** | **`Trisnox/lost-saga-io3d`** & `losadev.wiki` | Spesifikasi biner *little-endian*: `.skl` (`SKL\0` skeleton/rest pose), `.msh` (`MSH\0` vertex/weights per bagian), `.ani` (`ANI\0` bone keyframes). |
| **Custom Gear Texture (GD)** | **`Trisnox/Lost-Saga-GD-Scraper`** | Pemisahan mesh dasar vs tekstur UV per slot gear sehingga satu mesh bisa dipasangi banyak skin / custom texture GD. |
| **Engine 60Hz, Multiplayer & Meta** | **`san-saga` (repo ini)** | Simulasi deterministik 60Hz, authoritative WS server, React HUD, Meta API SQLite, dan renderer Three.js. |

### Arsitektur Karakter Modular (`io3D`-Style)
```text
Shared Skeleton (.skl / Three.js Skeleton)
├── BaseBody (kepala/wajah/rambut/badan dasar — selalu tampil walau naked)
├── Slot: weapon  (detach saat Gear Drop, swap saat pickup/steal)
├── Slot: armor   (detach saat Gear Drop, swap saat pickup/steal)
├── Slot: helm    (detach saat Gear Drop, swap saat pickup/steal)
└── Slot: trinket (cloak/jubah/aksesoris — detach saat Gear Drop)
```
Dengan struktur ini, **1 skeleton** dapat berbagi animasi dasar lintas hero (`idle`, `run`, `dash`, `guard`, `hitstun`, `faint`, `kneel`, `juggle`, `knockdown`, `getup`), sementara tiap hero cukup menimpa animasi serangan/skill dan memasang gear secara dinamis.

---

## 8. Prinsip Engineering

1. **Pemisahan Total Simulasi vs Render**: Kode di `packages/shared/src/sim/` **tidak boleh mengimpor** `three`, `react`, `window`, atau API Node tertentu.
2. **React Bukan Game Loop**: Jangan simpan posisi/velocity/timer frame di `useState`. Update HUD React hanya di-throttle (~20Hz) dari `GameApp.ts`.
3. **Deterministik & Data-Driven**: Hindari `Math.random()` tanpa seed di dalam simulasi; semua angka balance (damage, frame data, knockback, gauge bonus) harus di file definisi data/constants.
4. **Debug Overlay Selalu Tersedia**: Tekan `F3` atau `` ` `` kapan saja untuk memverifikasi hitbox, hurtbox, FSM, dan frame counter.
5. **Satu Mekanik Besar, Satu Test Vitest**: Setiap mekanik combat baru wajib disertai unit test headless di `packages/shared/src/sim/__tests__/combat.test.ts` sebelum diuji di browser & multiplayer.
