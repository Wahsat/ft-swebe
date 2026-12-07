# FT SWEBE Member Auth Setup

Fitur Member menggunakan Supabase Auth yang sudah ada. Tidak ada migration database baru untuk dashboard Member atau Manajemen Member.

## Supabase Auth settings

Sebelum fitur dipakai di domain publik, pastikan:

1. Buka Supabase Dashboard untuk project FT SWEBE.
2. Masuk ke **Authentication → Providers → Email**.
3. Aktifkan **Confirm email** agar akun baru harus mengonfirmasi alamat email.
4. Buka **Authentication → URL Configuration**.
5. Atur **Site URL** ke `https://swebe.site`.
6. Tambahkan `https://swebe.site/**` ke daftar **Redirect URLs**. Tambahkan domain produksi lain hanya jika memang digunakan.
7. Pastikan SMTP email produksi sudah dikonfigurasi dan uji email konfirmasi serta reset password. SMTP bawaan memiliki batasan pengiriman; untuk penggunaan publik gunakan SMTP khusus yang sudah diverifikasi.

## Perilaku aplikasi

- Registrasi Member memakai `supabase.auth.signUp` dan menyertakan `emailRedirectTo`.
- Login Member hanya diteruskan jika email telah dikonfirmasi.
- Dashboard Member mengambil riwayat melalui API yang memverifikasi token dan hanya mengembalikan data milik user yang sedang login.
- Manajemen Member hanya untuk Owner. Owner dapat melihat email, nama, WhatsApp, waktu pendaftaran/login, status verifikasi, menonaktifkan/mengaktifkan akun, dan mengirim tautan reset password.
- Password asli tidak pernah dapat dibaca. Supabase menyimpan kredensial secara aman; pemulihan dilakukan melalui email.
- Menonaktifkan akun memakai Supabase Auth ban. Endpoint Member menolak akun yang sedang diblokir.

## Validasi sebelum production

- Daftar Member baru dengan alamat email yang bisa diakses.
- Pastikan email konfirmasi diterima dan tautannya kembali ke `https://swebe.site`.
- Coba login sebelum konfirmasi: harus ditolak.
- Konfirmasi email lalu login: header harus menampilkan nama Member.
- Buka Dashboard Member dan pastikan riwayat FT 5K / Tour Offline milik akun tampil.
- Dari Owner, uji pencarian, reset password, nonaktifkan, dan aktifkan akun uji.
- Pastikan Guest tetap dapat mendaftar tanpa akun dan fitur pembayaran FT 5K serta Tour Offline tidak berubah.
Preview deployment preparation.
