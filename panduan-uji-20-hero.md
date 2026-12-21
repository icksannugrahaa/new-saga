# Panduan uji 20 hero tambahan

Semua hero di tabel ini siap diuji secara manual. Urutan mengikuti roster bawaan. Memilih lead hero atau memakai profil lama bisa mengubah posisi slot.

Cari nama atau kelas di layar awal. Di arena, gunakan Page Up dan Page Down atau tombol panah di samping potret untuk berpindah halaman. Angka 1–8 memilih slot di halaman aktif. Tab memilih hero berikutnya.

Di Training Sandbox, pilih hero dummy dan aktifkan Unlimited Skills. Untuk mengulang skill, tunggu animasi selesai. Setelah menggunakan Flight, tunggu hero mendarat. Di Armory, pilih hero lalu pilih salah satu dari empat slot untuk memeriksa atau mengganti gear.

Kolom **Bidik D** menunjukkan jarak maksimum bantuan arah serangan dasar. Senjata tetap harus menyentuh lawan agar menghasilkan hit. Kolom **Frame kunci** menunjukkan frame terakhir tiap pukulan mengikuti target, berurutan dari D pertama pada simulasi 60 Hz. Di luar sudut bidik, hero tetap menghadap ke arah serangan. Tombol di tabel mengikuti preset Classic.

| ID client | Hero | Hit dasar | Bidik D | Frame kunci | SD / R | ASD / E | AD / W | AS / Q |
|---|---|---|---|---|---|---|---|---|
| 002 | Captain Hook | 3 | 3,5 m | 11 / 11 / 11 | Bomb Shower | Super Bomb | Terror Howl | Parrot Song |
| 003 | Western Gunman | 2 | 3 m | 11 / 13 | Triple Shot | Quick Shot | Back Dodge | Lasso |
| 005 | Cyber Medic | 3 | 3 m | 12 / 12 / 12 | Morphine | Zero Gravity | Cleansing | Flight |
| 008 | Crazy Miner | 3 | 3 m | 11 / 11 / 12 | Tank Mine | Mine Resistance (pasif) | Perfect Protection | Nuclear Strike |
| 009 | Ice Mage | 3 | 3 m | 12 / 12 / 13 | Blizzard | Glacial | Mana Shield | Cold Resistance |
| 010 | Infantryman | 2 | 3,5 m | 12 / 15 | Rapid Fire | Grenade | Close Order Drill | Barricade |
| 011 | Space Trooper | 3 | 3,5 m | 12 / 12 / 12 | Sonic Shot | Electric Shock | Warp Terror | Jet Pack |
| 012 | Shadow Assassin | 4 | 3,5 m | 12 / 12 / 12 / 12 | Flash Attack | Hiding | Throw Dagger | Toxic |
| 013 | Justice Defender | 4 | 3 m | 12 / 13 / 14 / 14 | Whirl Shield | Iron Skin | Eye Laser | Hero Flight |
| 014 | Guan Yu | 3 | 4,5 m | 12 / 12 / 15 | Whirling Dragon | Dragon Stomp | Dragon Palm | Dragon Scroll |
| 018 | Musketeer | 2 | 3 m | 12 / 15 | Headshot | Cannon | Extra Sight (pasif) | Close Combat |
| 020 | Dark Shaman | 3 | 4 m | 12 / 16 / 16 | Mind Control | Skull Hand | Life Conversion | Cursed Doll |
| 021 | Smile Joker | 3 | 3 m | 10 / 8 / 8 | Big Hammer | Minimize | Smile Box | Flying Balloon |
| 022 | Treasure Hunter | 3 | 3,5 m | 12 / 13 / 13 | Piercing Shot | Torch | Creeping | Flash Photo |
| 023 | Grim Reaper | 3 | 3 m | 13 / 16 / 14 | Death Assault | Soul Restraint | Death Tracking | Summon Spirits |
| 024 | Lightning Mage | 3 | 3 m | 12 / 12 / 12 | Thunderstorm | Lightning | Lightning Shield | Chain Lightning |
| 025 | Grand Templar | 3 | 3,5 m | 12 / 12 / 12 | Windmill | Leap Attack | Concentration | Divine Protection |
| 026 | Mafia Boss | 2 | 3 m | 12 / 12 | Fast Reload | Back Step | Front Kick | Knife Thrust |
| 027 | Wild Tiger | 4 | 4 m | 12 / 14 / 14 / 14 | Scratch | Rolling | Roar | Jump Up (pasif) |
| 028 | Desert Blader | 4 | 4 m | 12 / 9 / 9 / 9 | Desert Dance | Rising Sand | Sand Blast | Sandstorm |

## Uji per hero

Status semua baris **Siap diuji**. Pengujian otomatis memeriksa simulasi web. Penilaian kemiripan tetap menunggu perbandingan langsung dengan client. Gunakan gear bawaan di Armory, lantai datar, dan dummy Idle. Coba tiap serangan dekat dan jauh, lalu ulangi saat dummy Guard atau Jump. Uji juga saat membelakangi dummy. Tekan D tanpa arah dan pastikan hero tidak berputar 180°.

Untuk Cyber Medic, Space Trooper dan Justice Defender, aktifkan AS dan arahkan hero. Tahan A untuk menambah daya angkat. Setelah dilepas, efek dorong bertahan 600 ms sebelum pose kembali melayang jika masih di udara. Tekan Q lagi untuk mengakhiri penerbangan.

| Hero | Input dan hal yang perlu dilihat |
|---|---|
| Captain Hook | Tahan D selama 0,2 detik, lalu coba bergerak dan berhenti saat memasang bom. Bom terlihat setelah 0,15 detik pemasangan. Hitung mundur 30 detik dimulai setelah pemasangan selesai. Selama memegang bom, coba skill, ganti hero, dan ambil gear. Ketiganya harus terkunci. Tekan D lagi untuk melempar di tanah atau di udara. SD melempar lima bom. Tekan ASD (E). Hook mengangkat Super Bomb dan tetap membawanya di atas kepala saat berdiri, berjalan, atau melompat. Tekan D untuk melemparnya. Periksa badan setiap bom sepanjang lintasan sampai meledak. Coba D udara tanpa bom dari atas lawan di tanah dan di udara. Lawan terbanting lalu memantul sekali saat menyentuh lantai. Hook tetap turun. Bandingkan dash lurus (±2,04 m) dan dash disusul D (±3,54 m) tanpa hambatan. Coba AD untuk stun dan melepas gear serta AS untuk menambah kecepatan. |
| Western Gunman | Tahan dan lepas D. Peluru berkurang dari 9 saat tembakan keluar. Tahan S untuk mengisi sambil bergerak. Coba AS untuk menarik lawan. SD menembak tiga kali dengan jarak 250 ms. Sidestep setelah peluru pertama untuk memeriksa arah dua peluru berikutnya. |
| Cyber Medic | Pakai AD dalam jarak 1,8 m. Lawan terkena stun dan kehilangan separuh isi gauge skill. Coba SD bersama rekan dan tahan lompat saat melayang dengan AS. Periksa bantuan bidik saat dash pada 4 m dan lompat pada 4,5 m. AS bergerak horizontal 7,5 m/detik dan dorongan vertikalnya lebih kuat daripada Jet Pack. |
| Crazy Miner | Pasang tujuh ranjau biasa dengan tahan D tanpa mengenai dummy. Ranjau pertama hilang. Bandingkan target dengan dan tanpa Mine Resistance. Lihat perangkat pemanggil di tangan saat AS. Coba dash D setelah target bergerak melewati 2 m. |
| Ice Mage | Arahkan SD. Es jatuh bertahap selama empat detik. Bandingkan dengan lawan yang memakai Cold Resistance. Periksa pengurangan damage setelah AD. Coba serangan udara pada sasaran di depan pada 5 m, lalu di atas 6 m. Arahkan lingkaran sihir tanpa terkunci ke dummy. |
| Infantryman | Tahan dan lepas D. Periksa tiga tembakan dari 18 peluru. Coba AS untuk menahan proyektil dengan barikade. AD memberi jeda lalu membuat musuh berjalan. SD mengeluarkan enam peluru dengan jeda 50 ms. Saat ASD, tekan D setelah granat pertama lepas untuk melempar granat kedua. |
| Space Trooper | Lepas tembakan dan lihat energi turun lalu pulih sendiri. AD memindahkan lawan ke atas. Bandingkan lama stun SD dan ASD. Bandingkan efek di kedua lengan saat ASD dengan roket di punggung saat AS. Kecepatan horizontal Jet Pack 10 m/detik. |
| Shadow Assassin | Bandingkan D yang dilepas sebelum charge penuh dengan charge penuh. Coba AS dan amati HP, kecepatan, dash dan tinggi lompat korban. Periksa fase lempar dan akhir AD serta botol di tangan saat AS. Coba dash dan lompat D dari arah serong. |
| Justice Defender | Bandingkan charge singkat dan penuh. Perisai yang dilempar saat penuh berbalik ke pemilik. Dengan ASD aktif, periksa apakah pukulan biasa masih memutus gerakan. Uji S saat melompat dan bandingkan dengan AS. Hero Flight bergerak horizontal 12,5 m/detik. |
| Guan Yu | Di udara, bandingkan tap D dengan tahan D setidaknya 150 ms. Pakai AS setelah memakai skill lain dan amati pemulihan gauge serta perubahan kecepatan. Periksa gulungan AS saat dibuka dan ditutup, kemudian senjata muncul lagi. Coba SD saat terjatuh. |
| Musketeer | Periksa tiga peluru dan reload dengan S. Gunakan ASD. Meriam menembak pada detik 1,5, 3, dan 4,5 lalu menghilang setelah enam detik. Saat AS, periksa pergantian senapan ke rapier hingga animasi berakhir. Bandingkan bidikan SD pada jarak 7 m dan 9 m. |
| Dark Shaman | Tap D di udara menembak. Tahan D untuk memukul saat mendarat. AD menukar 20 HP dengan gauge. AS memicu stun kedua setelah lima detik. Coba SD untuk melihat gerakan paksa. Coba ASD sambil menghadap serong. Uji lingkaran SD di luar jangkauan D. |
| Smile Joker | Setelah ASD, coba empat lompatan beruntun. Bandingkan ukuran dan kecepatan sebelum dan sesudah efek berakhir. Periksa pose korban AD dan daya angkat AS. SD mengayunkan palu dua kali otomatis dan memakai gauge sekali. Coba AD ketika terjatuh. |
| Treasure Hunter | Periksa enam peluru. ASD melempar obor dengan efek burn. Setelah persiapan AD 300 ms, arah memicu serangan berguling. D, S atau A membuat hero berdiri. Tanpa input hero berdiri setelah 5 detik. Coba AS untuk melihat kamera di tangan. |
| Grim Reaper | Lompat lalu tap D berulang untuk mencapai empat tahap. Pakai AD pada target yang menghadapmu dan periksa apakah hero muncul di belakang target. Belokkan arah di antara tiap tebasan udara. Jangkauan bantuan bidik udara 3,5 m dan dash 3 m. |
| Lightning Mage | SD bergerak ke depan. ASD mengenai area sekitar. Aktifkan AD dan terima pukulan jarak dekat untuk memeriksa damage pantulan. Coba serangan lompat ke target serong di dalam dan di luar jangkauan 6 m. Periksa efek pada tongkat saat menahan D. |
| Grand Templar | Bandingkan tahan D sebentar dengan charge penuh 1,75 detik setelah mulai mengumpulkan daya. Periksa jarak lempar dan damage. Serangan lompat dan ASD mengenai lawan saat mendarat. Saat SD, diam lalu geser menyamping. Arah hadap tetap. Palu bisa mengenai lawan yang sama lagi setelah 200 ms jika terjadi kontak baru. |
| Mafia Boss | Tahan D di tanah sampai delapan peluru habis. Gunakan SD untuk mengisi lagi. Ulangi di udara dan cek apakah rentetan berhenti saat mendarat. Coba SD saat terjatuh. Saat AS, periksa pisau di tangan dan kembalinya senjata setelah animasi berakhir. |
| Wild Tiger | Tekan lompat dalam 600 ms pertama saat terjatuh. Lepas trinket dan bandingkan. AD mendorong lawan bergerak sebelum stun. AS adalah pasif Jump Up. Saat ASD, diam lalu ubah arah di tanah dan udara. Hero berputar mengikuti input. Jeda kontak ulang per lawan 450 ms. |
| Desert Blader | Coba dua tap D di udara dan tahan D di tanah saat berdempetan. Cek dorongan AD dan lama terangkat oleh AS. Periksa lampu saat AS dan kembalinya senjata sesudahnya. Pukulan D kedua sampai keempat berhenti mengikuti lawan lebih cepat daripada pukulan pertama. |

## Yang masih perlu dibandingkan

- Arsip lokal menjadi acuan untuk data gear, atribut senjata, klip ANI, waktu kontak dan sejumlah buff. Tes web belum mengukur selisih per frame dengan client yang berjalan.
- Persebaran es Blizzard memakai pola tetap agar simulasi server dan browser konsisten. Bentuk dan tabrakan barikade serta meriam masih pendekatan web.
- Periksa terutama kecepatan dasar, lintasan dan radius ledakan, durasi buff yang mengonsumsi gauge, Flight, arah gerakan paksa, serta Summon Spirits. Mekanik tersebut masih memerlukan pembandingan langsung.
- Saat mengembalikan temuan, catat hero, gear, jarak, urutan tombol, kondisi target, hasil web, dan hasil client. Gunakan status **Ragu** untuk perbedaan yang perlu ditelusuri dan **Selesai** setelah berhasil diuji.
