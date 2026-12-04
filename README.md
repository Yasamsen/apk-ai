# Web2APK Gratis — starter project

> Developer: **Yasam** · WhatsApp: [+62 815-1998-6005](https://wa.me/6281519986005)

Starter gratis untuk membuat APK Android WebView dari HP menggunakan:
- Frontend statis di Vercel
- GitHub Actions sebagai build worker
- Android WebView native + Gradle
- APK debug yang dapat dipasang untuk pengujian (min Android 5.0/API 21; target Android 10/API 29)

## Penting
Ini adalah starter/MVP, bukan layanan publik siap skala besar. GitHub Actions memiliki kuota dan artefak build memiliki masa kedaluwarsa. Pengguna harus dapat mengakses repository/Actions artifacts untuk mengambil APK. Jangan mengaktifkan layanan publik tanpa rate limiting dan perlindungan penyalahgunaan.

## Pasang dari HP Android
1. Buat akun GitHub dan buat repository baru (misalnya `web2apk-gratis`).
2. Upload seluruh isi folder ZIP ini ke repository, termasuk folder `.github` dan `api`.
3. Di GitHub, buka **Settings → Actions → General**, pastikan workflow diizinkan berjalan.
4. Buat Personal Access Token (fine-grained) yang hanya punya akses ke repository tersebut dengan permission **Actions: Read and write**. Simpan rahasia token, jangan pernah masukkan ke file frontend.
5. Di Vercel, import repository ini sebagai project.
6. Tambahkan Environment Variables di Vercel:
   - `GH_TOKEN` = token GitHub tadi
   - `GH_OWNER` = username pemilik repository
   - `GH_REPO` = nama repository
7. Deploy / redeploy Vercel.
8. Buka website Vercel, isi URL HTTPS, nama aplikasi, dan package ID. Tekan **Mulai Build**.
9. Tunggu sampai indikator progres di website menunjukkan **Siap**, lalu ketuk **Download APK**. File yang terunduh langsung berupa `.apk` (tanpa ZIP) dan bisa langsung dipasang.

## Batasan versi awal
- Hasilnya adalah debug APK untuk pengujian, bukan rilis Play Store.
- Ikon kustom didukung melalui unggah PNG/JPG atau URL HTTPS PNG/JPG. Gambar diperkecil dan dibuatkan aset launcher untuk semua density Android. Tanpa ikon kustom, ikon bawaan tetap digunakan.
- Splash screen, upload/download dalam WebView, push notification, dan penandatanganan rilis belum disediakan.
- Situs target harus mengizinkan pemuatan di WebView. Beberapa website memblokir iframe bukan masalah di sini, tetapi bisa membatasi login, pembayaran, atau fitur browser.
- Build dijalankan di GitHub Actions; Vercel hanya mengirim permintaan. Tidak membundel Android SDK di Vercel.
- Sebelum dibuka ke publik, tambahkan CAPTCHA/rate limit dan aturan pemakaian yang jelas. Jangan membiarkan orang memakai layanan untuk membangun aplikasi yang menyamar atau melanggar hak pemilik situs.

## Troubleshooting
- `workflow_dispatch` tidak muncul: pastikan file `.github/workflows/build-apk.yml` sudah berada di branch default.
- 401/403: periksa `GH_TOKEN` dan permission Actions: Read and write.
- Build gagal: buka log run di GitHub Actions untuk melihat pesan error.


## Jika APK terunduh tetapi tidak bisa dipasang di Android 10
1. Pastikan file yang dipasang berekstensi `.apk`. Website sekarang mengirim APK langsung, jadi tidak perlu ekstrak ZIP lagi.
2. Jika pernah memasang build lama dengan package ID yang sama, hapus aplikasi lama lalu pasang APK baru. APK debug dari build GitHub berbeda dapat ditandatangani dengan kunci debug berbeda sehingga pembaruan langsung ditolak.
3. Buka Pengaturan Android → Aplikasi/Keamanan → Izinkan instalasi aplikasi tidak dikenal untuk aplikasi yang dipakai membuka APK (misalnya Files/Chrome). Nama menu berbeda antarperangkat.
4. Workflow saat ini memakai `minSdk 21` (Android 5.0+) dan `targetSdk 29` (Android 10), serta `compileSdk 35`. Jika tetap gagal, catat pesan lengkap dari pemasang paket atau periksa apakah APK benar-benar selesai diunduh dan diekstrak.


## Ikon aplikasi kustom
- Unggah file PNG/JPG di formulir, atau masukkan URL HTTPS gambar. Jika keduanya diisi, file upload yang dipakai.
- Workflow membuat PNG ikon untuk setiap kepadatan Android dan menghapus ikon vektor bawaan agar tidak menimpa ikon kustom.
- Setelah mengganti workflow di GitHub, jalankan build baru. APK yang sudah terunduh sebelumnya tidak berubah.
- Jika ikon lama masih terlihat di launcher, uninstall APK lama lalu pasang APK baru; beberapa launcher menyimpan cache ikon.


## Halaman offline dan privasi domain

Build ini menampilkan halaman offline buatan sendiri ketika halaman utama gagal dimuat, sehingga URL tidak ditampilkan pada halaman error bawaan WebView. Ini hanya menyembunyikan URL dari layar error; ini **tidak** menghapus domain tujuan dari APK. Untuk aplikasi WebView yang langsung membuka website, domain dapat ditemukan lewat dekompilasi APK atau pemantauan koneksi jaringan. Jangan menganggap domain rahasia hanya karena tidak terlihat di layar.

Untuk mengurangi risiko DDoS: aktifkan proteksi DDoS/WAF dan rate limiting pada penyedia hosting/CDN, gunakan autentikasi dan pembatasan pada endpoint API, jangan menaruh token rahasia di APK, dan siapkan cadangan/monitoring. Jika perlu menyembunyikan alamat server asal, konfigurasi CDN/proxy dengan benar; pengguna tetap dapat melihat domain publik yang diakses aplikasi.


## Yasam AI melayang (GPT)

Jika kotak **Tambahkan asisten AI melayang** dicentang saat build, APK menampilkan tombol bulat **Y** (Yasam AI, gradien ungu-cyan) di atas website:
- Bisa digeser ke mana saja dan otomatis menempel ke sisi kiri/kanan layar.
- Ketuk untuk membuka kolom tanya jawab; ketuk ✕ atau tombol Back untuk menutup. **Hapus** mengosongkan percakapan. Teks jawaban bisa ditekan lama untuk disalin.
- Pertanyaan dikirim ke `/api/chat` di Vercel, lalu diteruskan ke OpenAI. API key tidak ada di dalam APK.

Environment Variables Vercel tambahan:
- `OPENAI_API_KEY` (wajib) = API key OpenAI kamu.
- `OPENAI_MODEL` (opsional) = nama model, bawaan `gpt-4o-mini`. Ganti jika ingin model lain.
- `AI_ENDPOINT` (opsional) = URL penuh endpoint, misalnya `https://domain-kamu.vercel.app/api/chat`. Jika kosong, alamatnya diambil dari domain yang dipakai saat menekan Mulai Build. Buka website lewat domain production, bukan URL preview, dan matikan Deployment Protection untuk `/api/chat`, atau APK tidak bisa menghubungi server.

Catatan keamanan dan biaya: siapa pun yang memasang APK bisa memakai endpoint ini dan memakai kuota OpenAI kamu. Rate limit bawaan (15 permintaan/menit/IP) hanya best-effort karena memori serverless tidak dibagi antar instance. Atur batas pengeluaran di dashboard OpenAI. Jika APK akan disebar luas, tambahkan autentikasi atau rate limit permanen (misalnya Upstash/Vercel KV).

### Pakai Gemini (alternatif OpenAI)
Jika `GEMINI_API_KEY` diisi di Environment Variables Vercel, `/api/chat` otomatis memakai Gemini (endpoint kompatibel OpenAI) dan mengabaikan `OPENAI_API_KEY`.
- `GEMINI_API_KEY` = API key dari https://aistudio.google.com/apikey
- `GEMINI_MODEL` (opsional) = nama model, bawaan `gemini-flash-latest`.

### Scan website
Tombol **Scan** di samping kolom URL memanggil `/api/scan`, yang membaca halaman HTTPS publik (judul, manifest web, ikon, warna tema) lalu menampilkan pratinjau dan mengisi nama aplikasi, package ID, dan URL ikon secara otomatis jika masih kosong. Alamat internal/privat (localhost, 10.x, 192.168.x, 169.254.x, dll.) diblokir. Hanya ikon PNG/JPG yang diisi otomatis; ikon lain (ICO/SVG) perlu diunggah manual.


## Salin teks (termasuk teks pada foto)

Semua APK hasil build sekarang punya dua kemampuan salin teks, tanpa pengaturan tambahan:

- **Teks halaman**: tekan lama pada teks, geser pegangan untuk memilih, lalu ketuk **Salin**. Pemilihan teks dipaksa aktif di semua elemen, bahkan di website yang memasang `user-select: none` atau memblokir `selectstart`, `copy`, dan `contextmenu`. Skrip pembukanya ada di `web2apk_unlock.js` (dibuat otomatis oleh workflow) dan dijalankan setiap halaman dimuat, termasuk iframe satu origin.
- **Teks pada foto (OCR)**: tekan lama pada foto, lalu pilih **Salin teks dari foto ini** atau **Salin teks dari seluruh layar**. Hasilnya tampil di jendela yang teksnya bisa dipilih, dengan tombol **Salin semua**. OCR dijalankan di server (`/api/ocr`, memakai Gemini/OpenAI vision), jadi butuh internet. Model OCR tidak lagi dibundel di APK sehingga ukuran APK jauh lebih kecil.

Catatan:
- Bahasa yang terbaca mengikuti kemampuan model AI di server, jadi tidak terbatas huruf Latin.
- Jika foto tidak bisa diunduh langsung (misalnya diblokir server), aplikasi otomatis memindai tampilan layar sebagai gantinya.
- Foto yang ditutup lapisan transparan oleh website bisa gagal terdeteksi sebagai foto saat ditekan lama. Pakai **Salin teks dari seluruh layar** dari foto lain, atau minta saya tambahkan tombol OCR melayang.

## Watermark developer di dalam APK
Setiap APK hasil build menampilkan label kecil "YasamDev" yang berdenyut halus di pojok kanan bawah (tidak menghalangi sentuhan ke website), serta kredit dengan link WhatsApp di halaman offline. Teks dapat diubah pada konstanta `DEV_CREDIT` di `.github/workflows/build-apk.yml`.

## Scan soal otomatis (di dalam APK)
Jika asisten AI aktif, panel AI punya tombol **Scan soal** dan sakelar **Auto scan**.
- Setelah halaman selesai dimuat (atau isinya berubah), aplikasi memeriksa teks halaman secara lokal. Hanya halaman yang tampak seperti soal (pilihan A/B/C, radio button, benar/salah) yang dikirim ke server AI (`/api/solve`).
- Hasilnya tampil sebagai kartu: teks soal, opsi (mis. A. ... / B. ... atau Benar / Salah) dan jawaban saran AI ditandai ✓.
- Mengetuk sebuah opsi di panel akan memilih opsi yang sama di halaman website. Soal isian menampilkan jawaban yang bisa disalin.
- Auto scan bisa dimatikan dari panel (disimpan di perangkat). Jeda minimal 5 detik antar scan otomatis, dan teks yang sama tidak dikirim ulang.
- Perlu deploy ulang Vercel (ada file baru `api/solve.js`) dan `GEMINI_API_KEY` atau `OPENAI_API_KEY`. Endpoint `/api/solve` diturunkan otomatis dari `/api/chat`, jadi form build tidak berubah.
- Keterbatasan: soal di dalam iframe lintas-domain tidak terbaca; jawaban AI bisa salah, selalu periksa lagi; halaman dengan hitung mundur yang terus berubah hanya discan saat dimuat atau lewat tombol Scan soal.
- Gunakan untuk latihan dan belajar. Jangan dipakai pada ujian yang melarang bantuan alat.

## Tombol "Soal berikutnya"
Panel AI punya tombol **Soal berikutnya →**. Satu ketukan menekan satu tombol lanjut di halaman (teks seperti Next/Selanjutnya/Berikutnya/Lanjut), lalu soal baru discan lagi jika Auto scan aktif. Untuk menjalankan semuanya berurutan, ketuk **Jalankan otomatis ▶**: panel memindai soal, memilih jawaban saran AI lewat `__w2aPick`, menekan tombol lanjut lewat `__w2aNext`, lalu mengulang. Otomatis berhenti hanya jika soal benar-benar habis (halaman tidak berganti setelah tombol lanjut ditekan 5 kali, ±1 menit), 4 soal berturut-turut tidak bisa diproses, atau mencapai 2000 soal. Soal yang gagal (AI error/limit sesaat) dicoba ulang 3 kali lalu dilewati; soal isian atau jawaban yang tak cocok opsi dilewati, tidak menghentikan proses. Penjaga juga memindai ulang bila proses macet tanpa kegiatan; ketuk **Stop ■** kapan saja. Tombol Kirim/Selesai tidak pernah ditekan otomatis. Hanya `yasam/panel.html` yang berubah, jadi cukup deploy ulang Vercel tanpa build APK baru.

## Key akses sebelum masuk aplikasi
APK bisa meminta key sebelum WebView dibuka. Key diatur di Vercel, bukan di APK.

- Tambahkan Environment Variable `APP_ACCESS_KEY` di Vercel (contoh: `rahasia123`). Untuk beberapa key sekaligus, pisahkan dengan koma: `key1,key2,key3`. Hapus satu key untuk mencabut aksesnya.
- `KEY_ENDPOINT` (opsional) = URL penuh `https://domain-kamu.vercel.app/api/verify-key`. Jika kosong, diambil dari domain yang dipakai saat menekan Mulai Build.
- **Redeploy Vercel, lalu build APK baru.** Gerbang key hanya ada di APK yang dibuild setelah `APP_ACCESS_KEY` terisi. Jika `APP_ACCESS_KEY` kosong saat build, APK langsung terbuka tanpa key.
- Setiap kali APK dibuka, pengguna wajib mengisi key lagi. Key tidak disimpan di perangkat, dan setiap key diperiksa ke server, jadi mengganti `APP_ACCESS_KEY` di Vercel (cukup redeploy, tanpa build APK baru) langsung membuat key lama tidak berlaku.
- Percobaan key salah dibatasi 8 kali per menit per IP (best-effort).
- Perlu internet untuk memeriksa key. Tanpa koneksi, aplikasi tetap di layar key.
- Matikan Deployment Protection untuk `/api/verify-key`, sama seperti `/api/chat`.
- Batasan: ini gerbang di sisi aplikasi. Alamat website tujuan tetap ada di dalam APK, jadi orang yang membongkar APK masih bisa membuka website itu langsung. Jika website perlu benar-benar tertutup, pasang autentikasi di website tujuan.

## Key VIP dan key user biasa
Ada dua tingkatan akses, diatur lewat Environment Variables di Vercel (key tidak pernah ada di kode atau APK):

| Variabel | Contoh nilai | Tingkatan |
|---|---|---|
| `APP_VIP_KEY` | `yasamdev` | VIP: semua fitur, tanpa antrean, batas 120 permintaan/menit |
| `APP_ACCESS_KEY` | `travzz` | User biasa: **Scan soal** dan **Jalankan otomatis** (jeda ±3 detik per soal), **Soal berikutnya**, dan **tanya AI** (antre ±5 detik), batas 15 permintaan/menit |

- Beberapa key per tingkatan dipisah koma, mis. `APP_ACCESS_KEY=travzz,budi123`. Hapus satu key untuk mencabut aksesnya.
- User biasa tidak mendapat Auto scan, Salin teks layar/foto (OCR), dan membaca soal dari gambar. Pembatasan dipaksa di server, jadi tidak bisa dilewati dengan mengubah panel.
- Ubah isi paket tiap tingkatan di `api/_tier.js` (objek `PLANS`: `solve`, `chat`, `ocr`, `delayMs`, `chatDelayMs`, `perMin`).
- Lama tunggu user biasa diatur lewat Vercel: `USER_SCAN_DELAY_SEC` (Scan soal + Jalankan otomatis, bawaan 3) dan `USER_CHAT_DELAY_SEC` (tanya AI, bawaan 5), dalam detik, batas 0-20. Redeploy setelah mengubah.
- Jika kedua variabel kosong, gerbang key mati dan semua orang dianggap VIP.

### Token & model AI per tingkatan
Token disimpan di Vercel (Environment Variables), tidak pernah masuk APK. Semua bersifat opsional:

| Variabel | Fungsi |
|---|---|
| `GEMINI_API_KEY_VIP` / `OPENAI_API_KEY_VIP` | Token khusus **VIP** |
| `GEMINI_API_KEY_USER` / `OPENAI_API_KEY_USER` | Token khusus **user biasa** |
| `GEMINI_MODEL_VIP` / `OPENAI_MODEL_VIP` | Model khusus VIP |
| `GEMINI_MODEL_USER` / `OPENAI_MODEL_USER` | Model khusus user biasa |
| `GEMINI_API_KEY` / `OPENAI_API_KEY` / `GEMINI_MODEL` / `OPENAI_MODEL` | **Cadangan bersama** (Gemini dan GPT): dipakai bila token tingkatan habis/limit |
| `AI_COOLDOWN_SEC` | Lama token yang kena limit dilewati dulu, detik (bawaan 60, `0` = mati) |

Semua token boleh diisi sekaligus (Gemini dan GPT, di tiap kelompok). Redeploy setelah mengubah.

**Urutan pemakaian token** (pindah ke berikutnya hanya bila kena limit/kuota 429/402 atau ditolak 401/403; di tiap kelompok Gemini dicoba dulu, lalu GPT):
- **VIP:** token VIP, lalu cadangan bersama, lalu token user biasa.
- **User biasa:** token user biasa, lalu cadangan bersama. Tidak pernah memakai token VIP.

Token yang baru kena limit dilewati selama `AI_COOLDOWN_SEC` supaya permintaan berikutnya tidak menunggu. Error lain (mis. 500) tidak memicu pindah token.

**Penanda di log:** buka Vercel → project → **Logs**, lalu cari `[AI]`. Isi token tidak pernah ditulis ke log. Nama token yang tampil: `VIP`, `USER`, atau `CADANGAN`, diikuti `Gemini` atau `OpenAI`.

| Penanda | Artinya |
|---|---|
| `[AI] OK ... token=VIP/Gemini` | Permintaan berhasil memakai token itu |
| `... PAKAI TOKEN CADANGAN` | Berhasil, tapi lewat token cadangan karena token sebelumnya habis/limit |
| `[AI] HABIS/LIMIT ... pindah ke CADANGAN/Gemini` | Token kena limit/kuota (429/402), lanjut ke token berikutnya |
| `[AI] DITOLAK ...` | Token salah atau dicabut (401/403), lanjut ke token berikutnya |
| `[AI] LEWATI ...` | Token dilewati karena masih masa cooldown |
| `[AI] SEMUA TOKEN HABIS` | Tidak ada token yang bisa dipakai, pengguna mendapat error |

**Label di aplikasi:** di bawah setiap jawaban chat, kartu soal (Scan soal), dan hasil OCR, panel Yasam AI menampilkan token yang menjawab. Server mengirimnya lewat field `src` (hanya nama, tidak pernah isi token). Tidak perlu build APK baru karena panel dimuat dari server.
- `AI VIP · Gemini`: dijawab token VIP. `AI pengguna · GPT`: dijawab token user biasa.
- `⚠ AI cadangan · GPT — VIP Gemini, VIP GPT habis/limit` (warna kuning): dijawab token cadangan karena token yang disebutkan habis, limit, atau ditolak.
- Bila semua token habis, pengguna melihat pesan "Semua token AI sedang habis/limit".
- **Wajib build APK baru** setelah update ini (aplikasi perlu mengirim key ke server). APK lama akan ditolak server dengan pesan "Key tidak valid".

## Animasi pembuka (splash) YasamDev
Setiap kali APK dibuka, tampil animasi sekitar 2 detik: logo "Y" muncul dengan efek membal, cincin berdenyut, tulisan **YasamDev** muncul huruf demi huruf, tagline "Powered by YasamDev", dan bilah progres, lalu memudar ke website. Animasi hanya tampil saat aplikasi dibuka (bukan saat layar diputar). Teks dan durasi diubah di fungsi `showSplash` dan `DEV_CREDIT` pada `.github/workflows/build-apk.yml`.

## Yasam AI dari server (update tanpa build ulang)
Mulai versi ini, hampir semua isi Yasam AI dijalankan dari server (Vercel), bukan di dalam APK:

| Bagian | File di server | Berubah lewat |
| --- | --- | --- |
| Tampilan panel, chat, kartu soal, tombol | `yasam/panel.html` | Deploy Vercel |
| Skrip scan/pilih opsi/soal berikutnya di halaman | `yasam/scan.js` | Deploy Vercel |
| Skrip salin teks (buka blokir) | `yasam/unlock.js` | Deploy Vercel |
| Jawaban AI | `api/chat.js`, `api/solve.js` | Deploy Vercel |
| OCR teks pada foto/layar | `api/ocr.js` (memakai Gemini/OpenAI vision) | Deploy Vercel |

APK hanya berisi cangkang kecil: WebView website, tombol melayang "Y", dan jembatan ke panel. Jadi mengubah desain panel, teks, warna, prompt AI, atau cara kerja scan/OCR cukup dengan mengubah file di repo lalu deploy ulang Vercel; APK yang sudah terpasang langsung memakai versi terbaru (tanpa build ulang).

Yang tetap butuh build APK baru: perubahan di `MainActivity` (animasi splash, tombol melayang, gerbang key, jembatan native).

Catatan:
- OCR memakai `GEMINI_API_KEY` atau `OPENAI_API_KEY` yang sama dengan chat. Gambar diperkecil (maks sisi 1800 px, JPEG) sebelum dikirim. Tidak ada OCR cadangan di perangkat; jika server OCR gagal atau tidak ada internet, OCR tidak berjalan.
- Matikan Deployment Protection untuk `/yasam/*` dan `/api/ocr` (sama seperti `/api/chat`), kalau tidak panel tidak bisa dimuat.
- Skrip scan/unlock diunduh dari server saat aplikasi dibuka. Jika gagal, skrip bawaan APK dipakai.
- Karena kode panel dimuat dari server, jaga akun GitHub/Vercel dengan 2FA: siapa pun yang bisa mengubah file di `yasam/` bisa mengubah perilaku aplikasi.

## Soal matematika / angka
Perbaikan supaya soal hitungan terbaca dan dijawab lebih tepat (semuanya di server, **tanpa build APK baru**, cukup deploy Vercel):

- **Rumus terbaca benar.** Rumus KaTeX / MathJax / MathML diubah ke bentuk LaTeX `\( ... \)` sebelum dikirim ke AI, dan pangkat/indeks `<sup>`/`<sub>` ditulis `^` / `_`. Sebelumnya rumus terbaca rusak (mis. `x²` jadi `x2x2`, pecahan `1/2` jadi `12`).
- **Soal isian hitungan dikenali** (mis. `25 × 4 = ...` dengan kolom isian), selain soal pilihan ganda.
- **Gambar dicatat.** Jika soal bergantung pada gambar/grafik yang tidak bisa dibaca sebagai teks, AI diberi tahu (`[GAMBAR: ...]`) dan tetap menjawab dengan perkiraan terbaiknya; untuk VIP gambarnya ikut dibaca (lihat bagian di bawah).
- **Hitung ulang di server.** Untuk jawaban satu angka, AI juga menuliskan ekspresi hitungannya; server menghitung ulang (`api/_math.js`, pemeriksa aritmetika tanpa `eval`) lalu mencocokkan dengan opsi. Cocok → ditandai ✓; cocok dengan opsi lain → jawaban dikoreksi otomatis; tidak cocok dengan opsi mana pun → jawaban AI dibiarkan apa adanya (tanpa peringatan).
- **Anggaran berpikir lebih besar** untuk halaman bermuatan hitungan (user biasa naik dari `low` ke `medium`).
- Memilih opsi berrumus di halaman memakai teks LaTeX yang sama, dengan cadangan lewat urutan huruf A, B, C, ...

## AI selalu menjawab
AI tidak lagi menulis bahwa ia bingung / kurang yakin / tidak bisa menjawab: untuk setiap soal ia memilih jawaban paling mungkin. Catatan bernada ragu dibuang di server, label "kurang yakin" dihapus dari panel, dan **Jalankan otomatis** tidak lagi berhenti karena kepercayaan rendah (hanya berhenti untuk soal isian tanpa opsi, tidak ada soal baru, atau 100 soal). Tanda ✓ tetap hanya muncul bila jawaban terbukti lewat hitung ulang, jadi jawaban tanpa ✓ adalah perkiraan.

## Soal yang seluruhnya berupa gambar (khusus VIP)
Bila soal dan opsi A, B, C berada di dalam gambar, panel memotret layar (`captureScreen`) dan mengirimnya ke `/api/solve` (field `image`) agar AI membaca soal + opsi dari gambar lalu menjawab.
- Otomatis saat **Scan soal** manual atau **Jalankan otomatis** menemukan halaman bergambar tanpa teks soal, atau tekan tombol **Jawab dari gambar**.
- Mengetuk jawaban memilih opsi di halaman lewat huruf (A/B/C) atau urutan tombol pilihan; jika tidak ada yang bisa diklik, jawaban tetap tampil di kartu.
- User biasa tidak mendapat fitur ini (server membalas 403). Hanya server dan panel yang berubah, **tanpa build APK baru**.

Batas: hasil bergantung pada kejelasan gambar di layar dan struktur halaman; hitung ulang hanya berlaku bila jawabannya satu angka.


## Jalankan otomatis untuk user biasa (dengan status)
Tombol **Jalankan otomatis ▶** sekarang tersedia untuk semua tingkatan, dengan kecepatan berbeda:

| | VIP | User biasa |
|---|---|---|
| Antrean AI per soal | tidak ada (cepat) | ±3 detik (`USER_SCAN_DELAY_SEC`) |
| Batas permintaan | 120/menit | 15/menit |
| Soal bergambar (baca dari layar) | bisa | dilewati |

- Jeda user biasa dipaksa di server (`api/_tier.js` + `api/solve.js`), jadi tidak bisa dilewati dari sisi panel. Server juga mengirim lama antrean (`queue`) agar panel menampilkan hitung mundur yang sesuai.
- Di atas daftar pesan muncul **bilah status** dengan lampu indikator, label tingkatan (`⚡ VIP · CEPAT` atau `USER · ±3 DTK`), dan jumlah soal. Tahapnya: Memindai soal, Antre pengguna biasa (hitung mundur, khusus user), AI menjawab soal, Memilih jawaban, Menunggu tombol lanjut, Pindah ke soal berikutnya, Mencoba lagi / Soal dilewati, lalu Dihentikan / Selesai / Berhenti.
- Perubahan ada di `yasam/panel.html`, `api/_tier.js`, dan `api/solve.js`: cukup **deploy ulang Vercel**, tanpa build APK baru.
