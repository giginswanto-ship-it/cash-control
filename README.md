# SISTEM BUKU KAS HARIAN TUNAI & FORMULIR KAS KECIL (SOP-FIN-01)
## SNAPRINT MULTI-CABANG — DIGITAL PRINTING, OFFSET & ADVERTISING

Aplikasi web modern, terstruktur, rapi, dan dinamis untuk pencatatan transaksi kasir, pemantauan **Saldo Tunai Hari Ini (Laci)** dan **Total Pemasukan Hari Ini (Tunai, QRIS, Transfer - Tanpa Detail Berbelit)** secara real-time, lengkap dengan **Arsitektur Multi-Cabang, 1 Super Admin Pusat, & Kontrol Akses Multi-User**.

---

## 🌟 Fitur Utama

### 1. 💵 Saldo Tunai Hari Ini (Laci Kasir)
- Ditampilkan secara **prominen di hero card utama**:
  $$\text{Saldo Tunai Laci} = \text{Modal Awal Kas (A)} + \text{Pemasukan Tunai (B)} - \text{Kas Kecil (<250rb) (D)}$$
- Memantau status selisih fisik laci terhadap buku kas sistem per cabang (atau gabungan semua cabang untuk Super Admin).

### 2. 📊 Total Pemasukan Hari Ini (Tunai, QRIS, Transfer)
- 💵 **Tunai** *(Menambah uang fisik di laci kasir)*
- 📱 **QRIS** *(Non-tunai / Masuk settlement bank)*
- 🏦 **Transfer** *(Non-tunai / Rekening bank)*
- **2 Cara Input Fleksibel**: *Input Pemasukan Cepat* per transaksi dan *Set Total Harian Langsung*.

### 3. 🛡️ Kepatuhan Kas Kecil SOP-FIN-01 (< Rp 250.000)
- Pengeluaran tunai kasir dibatasi maksimal **< Rp 250.000 per nota** (dapat diatur per cabang).
- Belanja $\ge$ Rp 250.000 otomatis dialihkan ke Purchase Order (PO) kantor pusat atau otorisasi Supervisor cabang / Super Admin.

### 4. 🧮 Rekonsiliasi Kas Fisik Laci (Closing Shift)
- Hitung uang kertas & koin per tanggal dan per cabang (`PRIMARY KEY (branch_id, date)`).

### 5. 🖨️ Cetak Ganda (A4 SOP Form & Thermal POS)
- **A4 Formulir Kas Kecil Resmi (SOP-FIN-01)** & **Struk Thermal POS (58mm/80mm)**.

### 6. 🏢 Sistem Multi-Cabang & 1 Super Admin Pusat
- **1 Super Admin Pusat (`super_admin`) — Tunggal**:
  - Dapat berpindah antar cabang melalui dropdown di header atau memilih **Semua Cabang (Rekap Gabungan)** untuk memantau omset, saldo laci, dan status paraf seluruh cabang sekaligus.
  - Dapat menambah, mengubah, mengaktifkan/menonaktifkan, dan menghapus cabang (Menu **Cabang**).
  - Dapat mengelola seluruh akun **Supervisor Cabang** dan **Kasir** serta menugaskannya ke cabang masing-masing.
  - Sistem menjaga agar hanya ada **1 akun Super Admin** dan tidak dapat dihapus/dinonaktifkan.
- **Supervisor Cabang (`supervisor`)**:
  - Terikat ke 1 cabang. Dapat verifikasi/paraf (`✓`), edit/hapus transaksi cabangnya, override limit kas kecil, atur profil cabang, dan mengelola akun **Kasir** di cabangnya sendiri.
- **Kasir / Pembuat Laporan (`cashier`)**:
  - Terikat ke 1 cabang. Dapat mencatat pemasukan, modal awal, kas kecil `< Rp 250.000`, hitung fisik laci, cetak, dan ekspor Excel.

### 🔑 Akun Default Awal
- **Super Admin Pusat (Tunggal):** `superadmin` / password: `admin123` (PIN: `2209`)
- **Supervisor Cabang (`GWS`):** `eki` / password: `2209` (PIN: `2209`)
- **Owner Cabang (`TBN01 • SNAPRINT MANGUNJAYA`):** `owner_tbn01` / password: `2209` (PIN: `2209`, role `owner` dengan hak akses sama dengan Supervisor)
- **Kasir Cabang (`GWS`, password default `1234`):** `aninditha`, `yudhistira`, `fahrel`, `satria`, `arif`, `sakha`

*(Disarankan segera mengganti password melalui tombol ikon kunci 🔑 di header setelah login pertama.)*

### 7. 🗄️ Database SQL Terpusat (MariaDB / MySQL)
- **Engine Database**: MariaDB / MySQL (`localhost:3306`, Database: `db_snaprint_kas`)
- **Tabel Relasional**:
  - `branches`: Master profil cabang (`code`, `name`, `address`, `phone`, `supervisor_name`, `default_modal_awal`, `petty_cash_limit`, `supervisor_pin`, `is_active`).
  - `transactions`: Mutasi kas per cabang (`branch_id`) beserta audit pelaku (`created_by_id`, `created_by_name`, `verified_by`, `updated_by`).
  - `denominations`: Rekonsiliasi fisik uang laci per `(branch_id, date)`.
  - `users`: Akun login multi-cabang (`super_admin`, `supervisor`, `cashier`) dengan `branch_id` dan hash `scrypt`.
  - `sessions`: Token sesi login pengguna (berlaku 24 jam).
  - `settings` & `categories`: Konfigurasi tambahan dan kategori kas kecil.
- **Server API & Jaringan**: Node.js (`server.js`) pada Port `3333` dengan dukungan LAN/WiFi & mode offline `localStorage` fallback.

---

## 🚀 Cara Menjalankan Aplikasi

1. Pastikan MariaDB aktif dan jalankan `npm install` (sekali saja saat instalasi pertama).
2. Klik ganda **`Jalankan_Server_SQL.bat`** (atau jalankan `node server.js`).
3. Buka `http://localhost:3333` — server otomatis membuat/memigrasikan seluruh tabel multi-cabang di `db_snaprint_kas`.
