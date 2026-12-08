-- ==============================================================================
-- SNAPRINT GWISATA - DATABASE MULTI-CABANG BUKU KAS HARIAN & KAS KECIL (SOP-FIN-01)
-- Engine: MariaDB / MySQL Relational Database
-- ==============================================================================

CREATE DATABASE IF NOT EXISTS `db_snaprint_kas` 
  DEFAULT CHARACTER SET utf8mb4 
  COLLATE utf8mb4_unicode_ci;

USE `db_snaprint_kas`;

-- 0. TABEL CABANG (MULTI-BRANCH)
CREATE TABLE IF NOT EXISTS `branches` (
  `id` VARCHAR(64) NOT NULL PRIMARY KEY,
  `code` VARCHAR(32) NOT NULL UNIQUE,
  `name` VARCHAR(120) NOT NULL,
  `tagline` VARCHAR(200) DEFAULT 'DIGITAL PRINTING, OFFSET & ADVERTISING',
  `address` TEXT,
  `phone` VARCHAR(64) DEFAULT '',
  `supervisor_name` VARCHAR(100) DEFAULT 'Eki Dwi Saputra',
  `shift_name` VARCHAR(64) DEFAULT 'Shift 1 / Pagi - Sore',
  `default_modal_awal` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
  `petty_cash_limit` DECIMAL(15, 2) NOT NULL DEFAULT 250000.00,
  `supervisor_pin` VARCHAR(32) DEFAULT '2209',
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_branches_active` (`is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 1. TABEL TRANSAKSI MUTASI BUKU KAS (PER CABANG)
CREATE TABLE IF NOT EXISTS `transactions` (
  `id` VARCHAR(64) NOT NULL PRIMARY KEY,
  `branch_id` VARCHAR(64) NOT NULL DEFAULT 'br-gwisata',
  `date` DATE NOT NULL,
  `time` VARCHAR(10) NOT NULL,
  `receipt_no` VARCHAR(64) NOT NULL,
  `description` TEXT NOT NULL,
  `category` VARCHAR(64) NOT NULL,
  `channel` VARCHAR(32) NOT NULL DEFAULT 'Tunai',
  `type` ENUM('income', 'expense') NOT NULL,
  `is_cash` BOOLEAN NOT NULL DEFAULT TRUE,
  `is_modal` BOOLEAN NOT NULL DEFAULT FALSE,
  `amount_in` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
  `amount_out` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
  `verified` BOOLEAN NOT NULL DEFAULT TRUE,
  `shift` VARCHAR(64) DEFAULT 'Shift 1 / Pagi - Sore',
  `cashier` VARCHAR(100) DEFAULT 'Aninditha Aisya Puteri',
  `created_by_id` VARCHAR(64) DEFAULT NULL,
  `created_by_name` VARCHAR(100) DEFAULT NULL,
  `verified_by` VARCHAR(100) DEFAULT NULL,
  `updated_by` VARCHAR(100) DEFAULT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_tx_branch_date` (`branch_id`, `date`),
  INDEX `idx_tx_date` (`date`),
  INDEX `idx_tx_type` (`type`),
  INDEX `idx_tx_channel` (`channel`),
  INDEX `idx_tx_created_by` (`created_by_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. TABEL REKONSILIASI FISIK UANG LACI (PER CABANG & TANGGAL)
CREATE TABLE IF NOT EXISTS `denominations` (
  `branch_id` VARCHAR(64) NOT NULL DEFAULT 'br-gwisata',
  `date` DATE NOT NULL,
  `k100k` INT NOT NULL DEFAULT 0,
  `k50k` INT NOT NULL DEFAULT 0,
  `k20k` INT NOT NULL DEFAULT 0,
  `k10k` INT NOT NULL DEFAULT 0,
  `k5k` INT NOT NULL DEFAULT 0,
  `k2k` INT NOT NULL DEFAULT 0,
  `k1k` INT NOT NULL DEFAULT 0,
  `c1000` INT NOT NULL DEFAULT 0,
  `c500` INT NOT NULL DEFAULT 0,
  `c200` INT NOT NULL DEFAULT 0,
  `c100` INT NOT NULL DEFAULT 0,
  `c1` INT NOT NULL DEFAULT 0,
  `total_amount` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`branch_id`, `date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. TABEL PENGATURAN GLOBAL
CREATE TABLE IF NOT EXISTS `settings` (
  `setting_key` VARCHAR(64) NOT NULL PRIMARY KEY,
  `setting_value` LONGTEXT NOT NULL,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. TABEL KATEGORI MUTASI (PENGELUARAN & PEMASUKAN)
CREATE TABLE IF NOT EXISTS `categories` (
  `id` VARCHAR(64) NOT NULL PRIMARY KEY,
  `type` ENUM('income', 'expense') NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `group_name` VARCHAR(100) DEFAULT '',
  `description` TEXT,
  `icon` VARCHAR(64) DEFAULT 'fa-tag',
  `color` VARCHAR(32) DEFAULT 'emerald',
  `is_cash` BOOLEAN DEFAULT TRUE,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. TABEL PENGGUNA (1 SUPER ADMIN PUSAT + OWNER / SUPERVISOR & KASIR PER CABANG)
CREATE TABLE IF NOT EXISTS `users` (
  `id` VARCHAR(64) NOT NULL PRIMARY KEY,
  `username` VARCHAR(64) NOT NULL UNIQUE,
  `full_name` VARCHAR(100) NOT NULL,
  `role` ENUM('super_admin', 'owner', 'supervisor', 'cashier') NOT NULL DEFAULT 'cashier',
  `branch_id` VARCHAR(64) DEFAULT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `pin_code` VARCHAR(32) DEFAULT NULL,
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_users_role` (`role`),
  INDEX `idx_users_branch` (`branch_id`),
  INDEX `idx_users_active` (`is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. TABEL SESI LOGIN PENGGUNA
CREATE TABLE IF NOT EXISTS `sessions` (
  `token` VARCHAR(128) NOT NULL PRIMARY KEY,
  `user_id` VARCHAR(64) NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_sessions_user` (`user_id`),
  INDEX `idx_sessions_expires` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
