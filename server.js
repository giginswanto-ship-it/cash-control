/**
 * ==============================================================================
 * SNAPRINT GWISATA - SERVER API & DATABASE TERPUSAT (MARIADB / MYSQL)
 * Mendukung Multi-Cabang, 1 Super Admin Pusat, Multi-User & Role Access Control
 * Standar Operasional Prosedur Kasir & Kas Kecil (SOP-FIN-01)
 * ==============================================================================
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const mysql = require('mysql2/promise');

const PORT = process.env.PORT || 3333;
const DB_CONFIG = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '123456',
  database: process.env.DB_NAME || 'db_snaprint_kas',
  port: Number(process.env.DB_PORT) || 3306,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  dateStrings: true
};

const DEFAULT_BRANCH_ID = 'br-gwisata';
const SESSION_TTL_HOURS = 24;
const MANAGER_ROLES = ['super_admin', 'owner', 'supervisor'];

function isManagerRole(role) {
  return MANAGER_ROLES.includes(role);
}

function isBranchManagerRole(role) {
  return role === 'owner' || role === 'supervisor';
}
let pool;
let schemaReady = false;
let schemaInitPromise = null;

try {
  pool = mysql.createPool(DB_CONFIG);
  console.log(`🔌 Database Pool MariaDB terinisialisasi untuk database: ${DB_CONFIG.database}`);
} catch (err) {
  console.error('❌ Gagal inisialisasi pool database:', err.message);
}

// ==============================================================================
// SECURITY & PASSWORD HASHING HELPERS
// ==============================================================================

function hashPassword(plainText) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plainText), salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(plainText, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  if (storedHash.startsWith('scrypt:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 3) return false;
    const [, salt, originalHex] = parts;
    const derived = crypto.scryptSync(String(plainText), salt, 64);
    const originalBuf = Buffer.from(originalHex, 'hex');
    if (derived.length !== originalBuf.length) return false;
    return crypto.timingSafeEqual(derived, originalBuf);
  }
  return false;
}

const DEFAULT_BRANCH_SEED = {
  id: DEFAULT_BRANCH_ID,
  code: 'GWS',
  name: 'SNAPRINT GWISATA',
  tagline: 'DIGITAL PRINTING, OFFSET & ADVERTISING',
  address: 'Grand Wisata, Jl. Sunset Avenue Tambun Selatan, Bekasi',
  phone: '0813-1193-3172',
  supervisorName: 'Eki Dwi Saputra',
  shiftName: 'Shift 1 / Pagi - Sore',
  defaultModalAwal: 0,
  pettyCashLimit: 250000,
  supervisorPin: '2209'
};

const SUPER_ADMIN_SEED = {
  id: 'usr-superadmin',
  username: 'superadmin',
  fullName: 'Super Admin Pusat',
  role: 'super_admin',
  branchId: null,
  password: 'admin123',
  pinCode: '2209'
};

const DEFAULT_BRANCH_USERS_SEED = [
  { id: 'usr-eki', username: 'eki', fullName: 'Eki Dwi Saputra', role: 'supervisor', branchId: DEFAULT_BRANCH_ID, password: '2209', pinCode: '2209' },
  { id: 'usr-aninditha', username: 'aninditha', fullName: 'Aninditha Aisya Puteri', role: 'cashier', branchId: DEFAULT_BRANCH_ID, password: '1234', pinCode: null },
  { id: 'usr-yudhistira', username: 'yudhistira', fullName: 'Yudhistira Alfajri Irwan', role: 'cashier', branchId: DEFAULT_BRANCH_ID, password: '1234', pinCode: null },
  { id: 'usr-fahrel', username: 'fahrel', fullName: 'Fahrel Ferdiansyah', role: 'cashier', branchId: DEFAULT_BRANCH_ID, password: '1234', pinCode: null },
  { id: 'usr-satria', username: 'satria', fullName: 'Satria Adi Rangga', role: 'cashier', branchId: DEFAULT_BRANCH_ID, password: '1234', pinCode: null },
  { id: 'usr-arif', username: 'arif', fullName: 'Arif Furqan', role: 'cashier', branchId: DEFAULT_BRANCH_ID, password: '1234', pinCode: null },
  { id: 'usr-sakha', username: 'sakha', fullName: 'Sakha Arlin Azhar', role: 'cashier', branchId: DEFAULT_BRANCH_ID, password: '1234', pinCode: null }
];

// ==============================================================================
// AUTO SCHEMA MIGRATION & INITIAL SEEDING (LOSSLESS)
// ==============================================================================

async function getTableColumns(tableName) {
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?`,
    [DB_CONFIG.database, tableName]
  );
  return new Set(cols.map(c => c.COLUMN_NAME));
}

async function ensureDatabaseSchema() {
  if (schemaReady) return;
  if (schemaInitPromise) return schemaInitPromise;

  schemaInitPromise = (async () => {
    try {
      const bootstrapConn = await mysql.createConnection({
        host: DB_CONFIG.host,
        user: DB_CONFIG.user,
        password: DB_CONFIG.password,
        port: DB_CONFIG.port
      });
      await bootstrapConn.query(
        `CREATE DATABASE IF NOT EXISTS \`${DB_CONFIG.database}\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
      await bootstrapConn.end();

      // 0. Tabel branches
      await pool.query(`
        CREATE TABLE IF NOT EXISTS \`branches\` (
          \`id\` VARCHAR(64) NOT NULL PRIMARY KEY,
          \`code\` VARCHAR(32) NOT NULL UNIQUE,
          \`name\` VARCHAR(120) NOT NULL,
          \`tagline\` VARCHAR(200) DEFAULT 'DIGITAL PRINTING, OFFSET & ADVERTISING',
          \`address\` TEXT,
          \`phone\` VARCHAR(64) DEFAULT '',
          \`supervisor_name\` VARCHAR(100) DEFAULT 'Eki Dwi Saputra',
          \`shift_name\` VARCHAR(64) DEFAULT 'Shift 1 / Pagi - Sore',
          \`default_modal_awal\` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
          \`petty_cash_limit\` DECIMAL(15, 2) NOT NULL DEFAULT 250000.00,
          \`supervisor_pin\` VARCHAR(32) DEFAULT '2209',
          \`is_active\` BOOLEAN NOT NULL DEFAULT TRUE,
          \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX \`idx_branches_active\` (\`is_active\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      // Seed cabang default jika belum ada
      const [brCount] = await pool.query('SELECT COUNT(*) AS cnt FROM branches');
      if (brCount[0].cnt === 0) {
        const b = DEFAULT_BRANCH_SEED;
        await pool.query(
          `INSERT INTO branches (id, code, name, tagline, address, phone, supervisor_name, shift_name, default_modal_awal, petty_cash_limit, supervisor_pin, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [b.id, b.code, b.name, b.tagline, b.address, b.phone, b.supervisorName, b.shiftName, b.defaultModalAwal, b.pettyCashLimit, b.supervisorPin]
        );
        console.log(`🏢 Seeded cabang default: ${b.name} (${b.code})`);
      }

      // 1. Tabel transactions
      await pool.query(`
        CREATE TABLE IF NOT EXISTS \`transactions\` (
          \`id\` VARCHAR(64) NOT NULL PRIMARY KEY,
          \`branch_id\` VARCHAR(64) NOT NULL DEFAULT 'br-gwisata',
          \`date\` DATE NOT NULL,
          \`time\` VARCHAR(10) NOT NULL,
          \`receipt_no\` VARCHAR(64) NOT NULL,
          \`description\` TEXT NOT NULL,
          \`category\` VARCHAR(64) NOT NULL,
          \`channel\` VARCHAR(32) NOT NULL DEFAULT 'Tunai',
          \`type\` ENUM('income', 'expense') NOT NULL,
          \`is_cash\` BOOLEAN NOT NULL DEFAULT TRUE,
          \`is_modal\` BOOLEAN NOT NULL DEFAULT FALSE,
          \`amount_in\` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
          \`amount_out\` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
          \`verified\` BOOLEAN NOT NULL DEFAULT TRUE,
          \`shift\` VARCHAR(64) DEFAULT 'Shift 1 / Pagi - Sore',
          \`cashier\` VARCHAR(100) DEFAULT 'Aninditha Aisya Puteri',
          \`created_by_id\` VARCHAR(64) DEFAULT NULL,
          \`created_by_name\` VARCHAR(100) DEFAULT NULL,
          \`verified_by\` VARCHAR(100) DEFAULT NULL,
          \`updated_by\` VARCHAR(100) DEFAULT NULL,
          \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX \`idx_tx_branch_date\` (\`branch_id\`, \`date\`),
          INDEX \`idx_tx_date\` (\`date\`),
          INDEX \`idx_tx_type\` (\`type\`),
          INDEX \`idx_tx_channel\` (\`channel\`),
          INDEX \`idx_tx_created_by\` (\`created_by_id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      const txCols = await getTableColumns('transactions');
      const missingTxCols = [
        { name: 'branch_id', def: `VARCHAR(64) NOT NULL DEFAULT '${DEFAULT_BRANCH_ID}' AFTER \`id\`` },
        { name: 'created_by_id', def: 'VARCHAR(64) DEFAULT NULL' },
        { name: 'created_by_name', def: 'VARCHAR(100) DEFAULT NULL' },
        { name: 'verified_by', def: 'VARCHAR(100) DEFAULT NULL' },
        { name: 'updated_by', def: 'VARCHAR(100) DEFAULT NULL' }
      ];
      for (const col of missingTxCols) {
        if (!txCols.has(col.name)) {
          await pool.query(`ALTER TABLE \`transactions\` ADD COLUMN \`${col.name}\` ${col.def}`);
        }
      }

      // 2. Tabel denominations (komposit branch_id + date)
      await pool.query(`
        CREATE TABLE IF NOT EXISTS \`denominations\` (
          \`branch_id\` VARCHAR(64) NOT NULL DEFAULT 'br-gwisata',
          \`date\` DATE NOT NULL,
          \`k100k\` INT NOT NULL DEFAULT 0,
          \`k50k\` INT NOT NULL DEFAULT 0,
          \`k20k\` INT NOT NULL DEFAULT 0,
          \`k10k\` INT NOT NULL DEFAULT 0,
          \`k5k\` INT NOT NULL DEFAULT 0,
          \`k2k\` INT NOT NULL DEFAULT 0,
          \`k1k\` INT NOT NULL DEFAULT 0,
          \`c1000\` INT NOT NULL DEFAULT 0,
          \`c500\` INT NOT NULL DEFAULT 0,
          \`c200\` INT NOT NULL DEFAULT 0,
          \`c100\` INT NOT NULL DEFAULT 0,
          \`c1\` INT NOT NULL DEFAULT 0,
          \`total_amount\` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
          \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (\`branch_id\`, \`date\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      const denomCols = await getTableColumns('denominations');
      if (!denomCols.has('branch_id')) {
        await pool.query(
          `ALTER TABLE \`denominations\` ADD COLUMN \`branch_id\` VARCHAR(64) NOT NULL DEFAULT '${DEFAULT_BRANCH_ID}' FIRST, DROP PRIMARY KEY, ADD PRIMARY KEY (\`branch_id\`, \`date\`)`
        );
      }
      if (!denomCols.has('c1')) {
        await pool.query('ALTER TABLE `denominations` ADD COLUMN `c1` INT NOT NULL DEFAULT 0 AFTER `c100`');
      }

      // 3. Tabel settings & categories
      await pool.query(`
        CREATE TABLE IF NOT EXISTS \`settings\` (
          \`setting_key\` VARCHAR(64) NOT NULL PRIMARY KEY,
          \`setting_value\` LONGTEXT NOT NULL,
          \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS \`categories\` (
          \`id\` VARCHAR(64) NOT NULL PRIMARY KEY,
          \`type\` ENUM('income', 'expense') NOT NULL,
          \`name\` VARCHAR(100) NOT NULL,
          \`group_name\` VARCHAR(100) DEFAULT '',
          \`description\` TEXT,
          \`icon\` VARCHAR(64) DEFAULT 'fa-tag',
          \`color\` VARCHAR(32) DEFAULT 'emerald',
          \`is_cash\` BOOLEAN DEFAULT TRUE,
          \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      // 4. Tabel users (super_admin + owner + supervisor + cashier, terhubung ke branch_id)
      await pool.query(`
        CREATE TABLE IF NOT EXISTS \`users\` (
          \`id\` VARCHAR(64) NOT NULL PRIMARY KEY,
          \`username\` VARCHAR(64) NOT NULL UNIQUE,
          \`full_name\` VARCHAR(100) NOT NULL,
          \`role\` ENUM('super_admin', 'owner', 'supervisor', 'cashier') NOT NULL DEFAULT 'cashier',
          \`branch_id\` VARCHAR(64) DEFAULT NULL,
          \`password_hash\` VARCHAR(255) NOT NULL,
          \`pin_code\` VARCHAR(32) DEFAULT NULL,
          \`is_active\` BOOLEAN NOT NULL DEFAULT TRUE,
          \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          \`updated_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX \`idx_users_role\` (\`role\`),
          INDEX \`idx_users_branch\` (\`branch_id\`),
          INDEX \`idx_users_active\` (\`is_active\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      const userCols = await getTableColumns('users');
      await pool.query(
        `ALTER TABLE \`users\` MODIFY COLUMN \`role\` ENUM('super_admin', 'owner', 'supervisor', 'cashier') NOT NULL DEFAULT 'cashier'`
      );
      if (!userCols.has('branch_id')) {
        await pool.query(`ALTER TABLE \`users\` ADD COLUMN \`branch_id\` VARCHAR(64) DEFAULT NULL AFTER \`role\``);
        await pool.query(
          `UPDATE \`users\` SET \`branch_id\` = ? WHERE \`role\` IN ('owner', 'supervisor', 'cashier') AND \`branch_id\` IS NULL`,
          [DEFAULT_BRANCH_ID]
        );
      }

      // Pastikan ada tepat 1 Super Admin
      const [saRows] = await pool.query(`SELECT id FROM users WHERE role = 'super_admin' LIMIT 1`);
      if (saRows.length === 0) {
        await pool.query(
          `INSERT INTO users (id, username, full_name, role, branch_id, password_hash, pin_code, is_active)
           VALUES (?, ?, ?, 'super_admin', NULL, ?, ?, 1)
           ON DUPLICATE KEY UPDATE role = 'super_admin', branch_id = NULL, is_active = 1`,
          [
            SUPER_ADMIN_SEED.id,
            SUPER_ADMIN_SEED.username,
            SUPER_ADMIN_SEED.fullName,
            hashPassword(SUPER_ADMIN_SEED.password),
            SUPER_ADMIN_SEED.pinCode
          ]
        );
        console.log('👑 Seeded akun tunggal Super Admin Pusat (username: superadmin).');
      }

      // Seed user cabang awal jika belum ada user cabang sama sekali
      const [branchUserRows] = await pool.query(
        `SELECT COUNT(*) AS cnt FROM users WHERE role IN ('owner', 'supervisor', 'cashier')`
      );
      if (branchUserRows[0].cnt === 0) {
        for (const u of DEFAULT_BRANCH_USERS_SEED) {
          await pool.query(
            `INSERT INTO users (id, username, full_name, role, branch_id, password_hash, pin_code, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
            [u.id, u.username, u.fullName, u.role, u.branchId, hashPassword(u.password), u.pinCode]
          );
        }
        console.log(`👥 Seeded ${DEFAULT_BRANCH_USERS_SEED.length} akun cabang awal ke MariaDB.`);
      }

      // Seed satu kali cabang SNAPRINT MANGUNJAYA (TBN01) + akun Owner Cabang jika belum pernah dijalankan
      const [seedFlag] = await pool.query(
        `SELECT setting_value FROM settings WHERE setting_key = 'seed_tbn01_owner_v1' LIMIT 1`
      );
      if (seedFlag.length === 0) {
        const [tbnRows] = await pool.query(
          `SELECT id FROM branches WHERE UPPER(code) = 'TBN01' OR LOWER(name) LIKE '%mangunjaya%' LIMIT 1`
        );
        let tbnBranchId = tbnRows.length > 0 ? tbnRows[0].id : 'br-tbn01';
        if (tbnRows.length === 0) {
          await pool.query(
            `INSERT INTO branches (id, code, name, tagline, address, phone, supervisor_name, shift_name, default_modal_awal, petty_cash_limit, supervisor_pin, is_active)
             VALUES (?, 'TBN01', 'SNAPRINT MANGUNJAYA', 'DIGITAL PRINTING, OFFSET & ADVERTISING', 'Mangunjaya, Tambun Selatan, Bekasi', '', 'Owner Snaprint Mangunjaya', 'Shift 1 / Pagi - Sore', 0, 250000, '2209', 1)`,
            [tbnBranchId]
          );
        }
        const [ownerRows] = await pool.query(
          `SELECT id FROM users WHERE branch_id = ? AND role = 'owner' LIMIT 1`,
          [tbnBranchId]
        );
        if (ownerRows.length === 0) {
          const [dupUser] = await pool.query(`SELECT id FROM users WHERE LOWER(username) = 'owner_tbn01' LIMIT 1`);
          if (dupUser.length === 0) {
            await pool.query(
              `INSERT INTO users (id, username, full_name, role, branch_id, password_hash, pin_code, is_active)
               VALUES (?, 'owner_tbn01', 'Owner Snaprint Mangunjaya', 'owner', ?, ?, '2209', 1)`,
              [`usr-owner-tbn01`, tbnBranchId, hashPassword('2209')]
            );
          }
        }
        await pool.query(
          `INSERT INTO settings (setting_key, setting_value) VALUES ('seed_tbn01_owner_v1', '1')
           ON DUPLICATE KEY UPDATE setting_value = '1'`
        );
      }

      // Migrasi satu kali: nolkan saldo awal 04/10/2026 (2026-10-04) & default_modal_awal untuk semua cabang aktif
      const [zeroModalFlag] = await pool.query(
        `SELECT setting_value FROM settings WHERE setting_key = 'migrate_zero_modal_20261004_v1' LIMIT 1`
      );
      if (zeroModalFlag.length === 0) {
        await pool.query('UPDATE branches SET default_modal_awal = 0 WHERE is_active = 1');
        const [activeBranches] = await pool.query('SELECT id, shift_name FROM branches WHERE is_active = 1');
        for (const br of activeBranches) {
          await pool.query(
            `DELETE FROM transactions WHERE branch_id = ? AND date = '2026-10-04' AND is_modal = 1`,
            [br.id]
          );
          await pool.query(
            `INSERT INTO transactions
             (id, branch_id, date, time, receipt_no, description, category, channel, type, is_cash, is_modal, amount_in, amount_out, verified, shift, cashier, created_by_id, created_by_name, verified_by)
             VALUES (?, ?, '2026-10-04', '08:00', 'MODAL-01', 'Penyesuaian Modal Awal Manual (Rp 0)', 'Modal Kerja Kas', 'Tunai', 'income', 1, 1, 0, 0, 1, ?, 'System', 'usr-superadmin', 'Super Admin Pusat', 'Super Admin Pusat')
             ON DUPLICATE KEY UPDATE amount_in = 0, amount_out = 0, is_cash = 1, is_modal = 1, description = VALUES(description)`,
            [`tx-modal-zero-20261004-${br.id}`, br.id, br.shift_name || 'Shift 1 / Pagi - Sore']
          );
        }
        await pool.query(
          `INSERT INTO settings (setting_key, setting_value) VALUES ('migrate_zero_modal_20261004_v1', '1')
           ON DUPLICATE KEY UPDATE setting_value = '1'`
        );
        console.log(`🔄 Migrasi saldo awal 04/10/2026 = Rp 0 diterapkan untuk ${activeBranches.length} cabang aktif.`);
      }

      // Migrasi satu kali: putus carryover saldo lama dari <= 04/10/2026 agar Saldo Modal Kas Awal berikutnya dimulai dari Rp 0
      const [resetAfter0410Flag] = await pool.query(
        `SELECT setting_value FROM settings WHERE setting_key = 'migrate_reset_after_20261004_v1' LIMIT 1`
      );
      if (resetAfter0410Flag.length === 0) {
        await pool.query('UPDATE branches SET default_modal_awal = 0 WHERE is_active = 1');
        const [activeBranches] = await pool.query('SELECT id, shift_name FROM branches WHERE is_active = 1');
        for (const br of activeBranches) {
          const [priorRows] = await pool.query(
            `SELECT COUNT(*) AS cnt FROM transactions WHERE branch_id = ? AND date <= '2026-10-04'`,
            [br.id]
          );
          if (priorRows[0].cnt > 0) {
            await pool.query(
              `DELETE FROM transactions WHERE branch_id = ? AND date = '2026-10-05' AND is_modal = 1`,
              [br.id]
            );
            await pool.query(
              `INSERT INTO transactions
               (id, branch_id, date, time, receipt_no, description, category, channel, type, is_cash, is_modal, amount_in, amount_out, verified, shift, cashier, created_by_id, created_by_name, verified_by)
               VALUES (?, ?, '2026-10-05', '08:00', 'MODAL-01', 'Reset Saldo Modal Kas Awal (Rp 0)', 'Modal Kerja Kas', 'Tunai', 'income', 1, 1, 0, 0, 1, ?, 'System', 'usr-superadmin', 'Super Admin Pusat', 'Super Admin Pusat')
               ON DUPLICATE KEY UPDATE amount_in = 0, amount_out = 0, is_cash = 1, is_modal = 1, description = VALUES(description)`,
              [`tx-modal-zero-20261005-${br.id}`, br.id, br.shift_name || 'Shift 1 / Pagi - Sore']
            );
          }
        }
        await pool.query(
          `INSERT INTO settings (setting_key, setting_value) VALUES ('migrate_reset_after_20261004_v1', '1')
           ON DUPLICATE KEY UPDATE setting_value = '1'`
        );
        console.log('🔄 Migrasi reset Saldo Modal Kas Awal pasca 04/10/2026 = Rp 0 selesai diterapkan.');
      }

      // 5. Tabel sessions
      await pool.query(`
        CREATE TABLE IF NOT EXISTS \`sessions\` (
          \`token\` VARCHAR(128) NOT NULL PRIMARY KEY,
          \`user_id\` VARCHAR(64) NOT NULL,
          \`expires_at\` DATETIME NOT NULL,
          \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          INDEX \`idx_sessions_user\` (\`user_id\`),
          INDEX \`idx_sessions_expires\` (\`expires_at\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      schemaReady = true;
    } finally {
      schemaInitPromise = null;
    }
  })();

  return schemaInitPromise;
}

ensureDatabaseSchema().catch(err => {
  console.warn('⚠️ Inisialisasi skema MariaDB tertunda (akan dicoba ulang saat request masuk):', err.message);
});

// ==============================================================================
// HTTP, AUTH & MULTI-BRANCH HELPERS
// ==============================================================================

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.csv': 'text/csv; charset=utf-8'
};

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk.toString();
      if (body.length > 10 * 1024 * 1024) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (!body.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (err) {
        reject(new Error('Format JSON tidak valid: ' + err.message));
      }
    });
    req.on('error', err => reject(err));
  });
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
  });
  res.end(JSON.stringify(data));
}

function mapBranchRow(b, includePin = false) {
  const mapped = {
    id: b.id,
    code: b.code,
    name: b.name,
    tagline: b.tagline || 'DIGITAL PRINTING, OFFSET & ADVERTISING',
    address: b.address || '',
    phone: b.phone || '',
    supervisorName: b.supervisor_name || 'Supervisor',
    shiftName: b.shift_name || 'Shift 1 / Pagi - Sore',
    defaultModalAwal: Number(b.default_modal_awal) || 0,
    pettyCashLimit: Number(b.petty_cash_limit) || 250000,
    isActive: Boolean(b.is_active)
  };
  if (includePin) {
    mapped.supervisorPin = b.supervisor_pin || '2209';
  }
  return mapped;
}

function mapUserRow(u) {
  return {
    id: u.id,
    username: u.username,
    fullName: u.full_name,
    role: u.role,
    branchId: u.branch_id || null,
    branchCode: u.branch_code || null,
    branchName: u.branch_name || null,
    isActive: Boolean(u.is_active),
    hasPin: Boolean(u.pin_code),
    createdAt: u.created_at
  };
}

function mapTransactionRow(r) {
  return {
    id: r.id,
    branchId: r.branch_id || DEFAULT_BRANCH_ID,
    branchCode: r.branch_code || null,
    branchName: r.branch_name || null,
    date: r.date,
    time: r.time,
    receiptNo: r.receipt_no,
    description: r.description,
    category: r.category,
    channel: r.channel,
    type: r.type,
    isCash: Boolean(r.is_cash),
    isModal: Boolean(r.is_modal),
    amountIn: Number(r.amount_in),
    amountOut: Number(r.amount_out),
    verified: Boolean(r.verified),
    shift: r.shift,
    cashier: r.cashier,
    createdById: r.created_by_id || null,
    createdByName: r.created_by_name || r.cashier || null,
    verifiedBy: r.verified_by || null,
    updatedBy: r.updated_by || null
  };
}

function extractBearerToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

async function requireAuth(req, res, allowedRoles = null) {
  const token = extractBearerToken(req);
  if (!token) {
    sendJson(res, 401, {
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Autentikasi diperlukan. Silakan login terlebih dahulu.'
    });
    return null;
  }

  const [rows] = await pool.query(
    `SELECT u.id, u.username, u.full_name, u.role, u.branch_id, u.is_active, u.pin_code, u.created_at,
            b.code AS branch_code, b.name AS branch_name, b.is_active AS branch_active
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN branches b ON b.id = u.branch_id
     WHERE s.token = ? AND s.expires_at > NOW() AND u.is_active = 1
     LIMIT 1`,
    [token]
  );

  if (rows.length === 0) {
    sendJson(res, 401, {
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Sesi login tidak valid atau telah berakhir. Silakan login ulang.'
    });
    return null;
  }

  const row = rows[0];
  if (row.role !== 'super_admin' && row.branch_id && row.branch_active === 0) {
    sendJson(res, 403, {
      success: false,
      code: 'BRANCH_INACTIVE',
      message: 'Cabang untuk akun Anda sedang dinonaktifkan oleh Super Admin.'
    });
    return null;
  }

  const authUser = mapUserRow(row);
  if (allowedRoles) {
    const rolesArr = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
    if (!rolesArr.includes(authUser.role)) {
      sendJson(res, 403, {
        success: false,
        code: 'FORBIDDEN',
        message: 'Akses ditolak: Anda tidak memiliki izin untuk fitur ini.'
      });
      return null;
    }
  }

  return authUser;
}

async function resolveBranchScope(authUser, requestedBranchId, { allowAll = false } = {}) {
  const reqId = requestedBranchId ? String(requestedBranchId).trim() : '';

  if (authUser.role === 'super_admin') {
    if (reqId === 'all') {
      if (allowAll) return { branchId: 'all' };
      return { errorStatus: 400, message: 'Pilih cabang spesifik terlebih dahulu untuk melakukan aksi ini.' };
    }
    if (reqId) {
      const [rows] = await pool.query('SELECT id, is_active FROM branches WHERE id = ? LIMIT 1', [reqId]);
      if (rows.length === 0) {
        return { errorStatus: 404, message: 'Cabang yang dipilih tidak ditemukan.' };
      }
      if (!allowAll && !rows[0].is_active) {
        return { errorStatus: 400, message: 'Cabang sedang nonaktif dan tidak menerima input baru.' };
      }
      return { branchId: reqId };
    }
    if (allowAll) return { branchId: 'all' };
    const [firstActive] = await pool.query('SELECT id FROM branches WHERE is_active = 1 ORDER BY created_at ASC LIMIT 1');
    if (firstActive.length > 0) return { branchId: firstActive[0].id };
    return { errorStatus: 400, message: 'Belum ada cabang aktif yang tersedia.' };
  }

  // Supervisor & Kasir selalu terkunci ke cabangnya sendiri
  if (!authUser.branchId) {
    return { errorStatus: 403, message: 'Akun Anda belum terikat ke cabang manapun.' };
  }
  if (reqId && reqId !== authUser.branchId) {
    return { errorStatus: 403, message: 'Akses ditolak: tidak dapat mengakses data cabang lain.' };
  }
  return { branchId: authUser.branchId };
}

async function getBranchProfile(branchId) {
  const [rows] = await pool.query('SELECT * FROM branches WHERE id = ? LIMIT 1', [branchId]);
  if (rows.length > 0) return rows[0];
  return null;
}

async function verifySupervisorPinInDb(pin, branchId) {
  const cleanPin = String(pin || '').trim();
  if (!cleanPin) return { authorized: false, supervisorName: null };

  // Cek owner/supervisor cabang terkait atau Super Admin tunggal
  const [supRows] = await pool.query(
    `SELECT full_name FROM users
     WHERE is_active = 1 AND pin_code = ?
       AND (role = 'super_admin' OR (role IN ('owner', 'supervisor') AND branch_id = ?))
     ORDER BY FIELD(role, 'owner', 'supervisor', 'super_admin')
     LIMIT 1`,
    [cleanPin, branchId]
  );
  if (supRows.length > 0) {
    return { authorized: true, supervisorName: supRows[0].full_name };
  }

  // Cek PIN pada pengaturan cabang terkait
  const branch = await getBranchProfile(branchId);
  if (branch && String(branch.supervisor_pin || '') === cleanPin) {
    return { authorized: true, supervisorName: branch.supervisor_name || 'Supervisor' };
  }

  return { authorized: false, supervisorName: null };
}

function isOwnerWithdrawalRow(t) {
  if (!t || t.type !== 'expense' || !Boolean(t.is_cash)) return false;
  const cat = String(t.category || '').trim().toLowerCase();
  return cat === 'tarik kas owner' ||
    cat === 'penarikan tunai owner' ||
    cat.includes('tarik kas owner') ||
    cat.includes('penarikan tunai owner') ||
    cat.includes('penarikan owner') ||
    cat.includes('penarikan cash owner');
}

function resolveBranchModalAwalSql(branchTxRows, anchorDate, endDate, defaultModalAwal = 0) {
  const fallback = Number(defaultModalAwal) || 0;
  if (!anchorDate) {
    const modalTxs = branchTxRows.filter(t => Boolean(t.is_modal) && Boolean(t.is_cash));
    return modalTxs.length > 0
      ? modalTxs.reduce((s, t) => s + Number(t.amount_in || 0), 0)
      : fallback;
  }

  const anchorModals = branchTxRows.filter(t => t.date === anchorDate && Boolean(t.is_modal) && Boolean(t.is_cash));
  if (anchorModals.length > 0) {
    return anchorModals.reduce((s, t) => s + Number(t.amount_in || 0), 0);
  }

  const priorTx = branchTxRows.filter(t => t.date && t.date < anchorDate);
  if (priorTx.length > 0) {
    const byDate = new Map();
    for (const tx of priorTx) {
      if (!byDate.has(tx.date)) byDate.set(tx.date, []);
      byDate.get(tx.date).push(tx);
    }
    const sortedDates = Array.from(byDate.keys()).sort();
    let runningSaldo = fallback;
    for (const d of sortedDates) {
      const dayTxs = byDate.get(d);
      const modalTxs = dayTxs.filter(t => Boolean(t.is_modal) && Boolean(t.is_cash));
      const dayModal = modalTxs.length > 0
        ? modalTxs.reduce((s, t) => s + Number(t.amount_in || 0), 0)
        : runningSaldo;

      let dayTunaiIn = 0;
      let dayCashOut = 0;
      for (const t of dayTxs) {
        if (t.type === 'income' && !Boolean(t.is_modal)) {
          if (t.channel !== 'QRIS' && t.channel !== 'Transfer') {
            dayTunaiIn += Number(t.amount_in || 0);
          }
        } else if (t.type === 'expense' && Boolean(t.is_cash)) {
          dayCashOut += Number(t.amount_out || 0);
        }
      }
      runningSaldo = dayModal + dayTunaiIn - dayCashOut;
    }
    return runningSaldo;
  }

  if (endDate && endDate !== anchorDate) {
    const rangeTxs = branchTxRows.filter(t => t.date >= anchorDate && t.date <= endDate);
    if (rangeTxs.length > 0) {
      const earliestDate = rangeTxs.map(t => t.date).sort()[0];
      const earliestModals = rangeTxs.filter(t => t.date === earliestDate && Boolean(t.is_modal) && Boolean(t.is_cash));
      if (earliestModals.length > 0) {
        return earliestModals.reduce((s, t) => s + Number(t.amount_in || 0), 0);
      }
    }
  }

  return fallback;
}

// ==============================================================================
// MAIN HTTP REQUEST HANDLER
// ==============================================================================

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400'
    });
    res.end();
    return;
  }

  const urlObj = new URL(req.url, `http://${req.headers.host}`);
  const pathname = urlObj.pathname;

  if (pathname.startsWith('/api/')) {
    try {
      await ensureDatabaseSchema();

      // 1. GET /api/status (Public)
      if (pathname === '/api/status' && req.method === 'GET') {
        const [rows] = await pool.query('SELECT 1 + 1 AS check_val, NOW() AS server_time');
        const [countRes] = await pool.query('SELECT COUNT(*) AS total_tx FROM transactions');
        const [userRes] = await pool.query('SELECT COUNT(*) AS active_users FROM users WHERE is_active = 1');
        const [branchRes] = await pool.query('SELECT COUNT(*) AS active_branches FROM branches WHERE is_active = 1');
        sendJson(res, 200, {
          status: 'connected',
          database: DB_CONFIG.database,
          engine: 'MariaDB / MySQL',
          host: DB_CONFIG.host,
          port: DB_CONFIG.port,
          serverTime: rows[0].server_time,
          totalTransactions: countRes[0].total_tx,
          activeUsers: userRes[0].active_users,
          activeBranches: branchRes[0].active_branches,
          multiUser: true,
          multiBranch: true,
          version: '3.0.0-multibranch-sql'
        });
        return;
      }

      // ========================================================================
      // AUTHENTICATION ENDPOINTS
      // ========================================================================

      if (pathname === '/api/auth/login' && req.method === 'POST') {
        const body = await parseJsonBody(req);
        const username = String(body.username || '').trim().toLowerCase();
        const password = String(body.password || '');

        if (!username || !password) {
          sendJson(res, 400, { success: false, message: 'Username dan password wajib diisi.' });
          return;
        }

        const [rows] = await pool.query(
          `SELECT u.*, b.code AS branch_code, b.name AS branch_name, b.is_active AS branch_active
           FROM users u
           LEFT JOIN branches b ON b.id = u.branch_id
           WHERE LOWER(u.username) = ? LIMIT 1`,
          [username]
        );

        if (rows.length === 0) {
          sendJson(res, 401, { success: false, message: 'Username atau password salah.' });
          return;
        }

        const userRow = rows[0];
        if (!userRow.is_active) {
          sendJson(res, 403, { success: false, message: 'Akun ini sedang dinonaktifkan.' });
          return;
        }
        if (userRow.role !== 'super_admin' && userRow.branch_id && userRow.branch_active === 0) {
          sendJson(res, 403, { success: false, message: 'Cabang untuk akun ini sedang dinonaktifkan oleh Super Admin.' });
          return;
        }
        if (!verifyPassword(password, userRow.password_hash)) {
          sendJson(res, 401, { success: false, message: 'Username atau password salah.' });
          return;
        }

        await pool.query('DELETE FROM sessions WHERE expires_at <= NOW()');
        const token = crypto.randomBytes(32).toString('hex');
        await pool.query(
          `INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR))`,
          [token, userRow.id, SESSION_TTL_HOURS]
        );

        sendJson(res, 200, {
          success: true,
          token,
          user: mapUserRow(userRow)
        });
        return;
      }

      if (pathname === '/api/auth/logout' && req.method === 'POST') {
        const token = extractBearerToken(req);
        if (token) {
          await pool.query('DELETE FROM sessions WHERE token = ?', [token]);
        }
        sendJson(res, 200, { success: true, message: 'Berhasil keluar dari sesi.' });
        return;
      }

      if (pathname === '/api/auth/me' && req.method === 'GET') {
        const authUser = await requireAuth(req, res);
        if (!authUser) return;
        sendJson(res, 200, { success: true, user: authUser });
        return;
      }

      if (pathname === '/api/auth/change-password' && req.method === 'POST') {
        const authUser = await requireAuth(req, res);
        if (!authUser) return;

        const body = await parseJsonBody(req);
        const currentPassword = String(body.currentPassword || '');
        const newPassword = String(body.newPassword || '');
        const newPin = body.newPin !== undefined ? String(body.newPin || '').trim() : undefined;

        if (!currentPassword || !newPassword || newPassword.length < 4) {
          sendJson(res, 400, { success: false, message: 'Password lama dan password baru (min. 4 karakter) wajib diisi.' });
          return;
        }

        const [rows] = await pool.query('SELECT password_hash FROM users WHERE id = ? LIMIT 1', [authUser.id]);
        if (rows.length === 0 || !verifyPassword(currentPassword, rows[0].password_hash)) {
          sendJson(res, 400, { success: false, message: 'Password saat ini tidak cocok.' });
          return;
        }

        const nextHash = hashPassword(newPassword);
        if (isManagerRole(authUser.role) && newPin !== undefined) {
          await pool.query('UPDATE users SET password_hash = ?, pin_code = ? WHERE id = ?', [
            nextHash,
            newPin || null,
            authUser.id
          ]);
        } else {
          await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [nextHash, authUser.id]);
        }

        sendJson(res, 200, { success: true, message: 'Password berhasil diperbarui.' });
        return;
      }

      if (pathname === '/api/auth/verify-supervisor' && req.method === 'POST') {
        const authUser = await requireAuth(req, res);
        if (!authUser) return;

        const body = await parseJsonBody(req);
        const scope = await resolveBranchScope(authUser, body.branchId, { allowAll: false });
        if (scope.errorStatus) {
          sendJson(res, scope.errorStatus, { success: false, message: scope.message });
          return;
        }

        const check = await verifySupervisorPinInDb(body.pin, scope.branchId);
        if (!check.authorized) {
          sendJson(res, 403, { success: false, authorized: false, message: 'PIN Supervisor salah atau tidak aktif.' });
          return;
        }

        sendJson(res, 200, {
          success: true,
          authorized: true,
          supervisorName: check.supervisorName
        });
        return;
      }

      // ========================================================================
      // BRANCH MANAGEMENT ENDPOINTS (MULTI-CABANG)
      // ========================================================================

      // GET /api/branches
      if (pathname === '/api/branches' && req.method === 'GET') {
        const authUser = await requireAuth(req, res);
        if (!authUser) return;

        const includePin = isManagerRole(authUser.role);
        if (authUser.role === 'super_admin') {
          const [rows] = await pool.query('SELECT * FROM branches ORDER BY is_active DESC, created_at ASC');
          sendJson(res, 200, { success: true, data: rows.map(r => mapBranchRow(r, includePin)) });
        } else {
          const [rows] = await pool.query('SELECT * FROM branches WHERE id = ? LIMIT 1', [authUser.branchId]);
          sendJson(res, 200, { success: true, data: rows.map(r => mapBranchRow(r, includePin)) });
        }
        return;
      }

      // GET /api/branches/summary (Super Admin Only - Rekap Gabungan Semua Cabang)
      if (pathname === '/api/branches/summary' && req.method === 'GET') {
        const authUser = await requireAuth(req, res, 'super_admin');
        if (!authUser) return;

        const date = urlObj.searchParams.get('date');
        const startDate = urlObj.searchParams.get('start');
        const endDate = urlObj.searchParams.get('end');

        const [branches] = await pool.query('SELECT * FROM branches ORDER BY is_active DESC, created_at ASC');

        // Ambil transaksi hingga batas akhir periode agar saldo laci hari sebelumnya bisa dihitung otomatis
        let txWhere = '';
        const txParams = [];
        if (date) {
          txWhere = 'WHERE date <= ?';
          txParams.push(date);
        } else if (startDate && endDate) {
          txWhere = 'WHERE date <= ?';
          txParams.push(endDate);
        }

        const [allTxRows] = await pool.query(`SELECT * FROM transactions ${txWhere}`, txParams);

        let denomRows = [];
        if (date) {
          const [dRows] = await pool.query('SELECT branch_id, total_amount FROM denominations WHERE date = ?', [date]);
          denomRows = dRows;
        } else if (startDate && endDate) {
          const [dRows] = await pool.query(
            `SELECT d.branch_id, d.total_amount FROM denominations d
             INNER JOIN (SELECT branch_id, MAX(date) AS max_date FROM denominations WHERE date >= ? AND date <= ? GROUP BY branch_id) m
               ON m.branch_id = d.branch_id AND m.max_date = d.date`,
            [startDate, endDate]
          );
          denomRows = dRows;
        }

        const anchorDate = date || startDate || null;
        const periodEndDate = date || endDate || null;

        const summaryList = branches.map(b => {
          const bAllTx = allTxRows.filter(t => t.branch_id === b.id);
          const bTx = bAllTx.filter(t => {
            if (date) return t.date === date;
            if (startDate && endDate) return t.date >= startDate && t.date <= endDate;
            return true;
          });

          const modalAwal = resolveBranchModalAwalSql(
            bAllTx,
            anchorDate,
            periodEndDate,
            Number(b.default_modal_awal || 0)
          );

          let tunai = 0, qris = 0, transfer = 0, kasKecil = 0, penarikanOwner = 0, unverifiedCount = 0;
          bTx.forEach(t => {
            if (!t.verified) unverifiedCount++;
            if (t.type === 'income' && !t.is_modal) {
              const val = Number(t.amount_in || 0);
              if (t.channel === 'QRIS') qris += val;
              else if (t.channel === 'Transfer') transfer += val;
              else tunai += val;
            } else if (t.type === 'expense' && t.is_cash) {
              const outVal = Number(t.amount_out || 0);
              if (isOwnerWithdrawalRow(t)) penarikanOwner += outVal;
              else kasKecil += outVal;
            }
          });

          const totalOmset = tunai + qris + transfer;
          const saldoLaci = modalAwal + tunai - kasKecil - penarikanOwner;
          const dMatch = denomRows.find(d => d.branch_id === b.id);
          const fisikLaci = dMatch ? Number(dMatch.total_amount || 0) : 0;
          const selisih = fisikLaci - saldoLaci;

          return {
            branchId: b.id,
            code: b.code,
            name: b.name,
            isActive: Boolean(b.is_active),
            supervisorName: b.supervisor_name,
            modalAwal,
            tunai,
            qris,
            transfer,
            totalOmset,
            kasKecil,
            penarikanOwner,
            saldoLaci,
            fisikLaci,
            selisih,
            txCount: bTx.length,
            unverifiedCount
          };
        });

        sendJson(res, 200, { success: true, data: summaryList });
        return;
      }

      // POST /api/branches (Super Admin Only)
      if (pathname === '/api/branches' && req.method === 'POST') {
        const authUser = await requireAuth(req, res, 'super_admin');
        if (!authUser) return;

        const body = await parseJsonBody(req);
        const code = String(body.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        const name = String(body.name || '').trim();

        if (!code || !name) {
          sendJson(res, 400, { success: false, message: 'Kode cabang dan nama cabang wajib diisi.' });
          return;
        }

        const [dup] = await pool.query('SELECT id FROM branches WHERE UPPER(code) = ? LIMIT 1', [code]);
        if (dup.length > 0) {
          sendJson(res, 409, { success: false, message: `Kode cabang "${code}" sudah digunakan.` });
          return;
        }

        const id = `br-${code.toLowerCase()}-${Date.now().toString().slice(-4)}`;
        await pool.query(
          `INSERT INTO branches (id, code, name, tagline, address, phone, supervisor_name, shift_name, default_modal_awal, petty_cash_limit, supervisor_pin, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [
            id,
            code,
            name,
            String(body.tagline || 'DIGITAL PRINTING, OFFSET & ADVERTISING').trim(),
            String(body.address || '').trim(),
            String(body.phone || '').trim(),
            String(body.supervisorName || 'Supervisor Cabang').trim(),
            String(body.shiftName || 'Shift 1 / Pagi - Sore').trim(),
            Number(body.defaultModalAwal) || 0,
            Number(body.pettyCashLimit) || 250000,
            String(body.supervisorPin || '2209').trim()
          ]
        );

        const [created] = await pool.query('SELECT * FROM branches WHERE id = ?', [id]);
        sendJson(res, 201, {
          success: true,
          message: `Cabang ${name} (${code}) berhasil ditambahkan.`,
          data: mapBranchRow(created[0], true)
        });
        return;
      }

      // PUT /api/branches/:id (Super Admin Only)
      if (pathname.startsWith('/api/branches/') && req.method === 'PUT') {
        const authUser = await requireAuth(req, res, 'super_admin');
        if (!authUser) return;

        const targetId = pathname.replace('/api/branches/', '');
        const [rows] = await pool.query('SELECT * FROM branches WHERE id = ? LIMIT 1', [targetId]);
        if (rows.length === 0) {
          sendJson(res, 404, { success: false, message: 'Cabang tidak ditemukan.' });
          return;
        }

        const existing = rows[0];
        const body = await parseJsonBody(req);
        const nextCode = body.code !== undefined
          ? String(body.code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')
          : existing.code;
        const nextName = body.name !== undefined ? String(body.name).trim() : existing.name;
        const nextActive = body.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.is_active;

        if (!nextCode || !nextName) {
          sendJson(res, 400, { success: false, message: 'Kode dan nama cabang tidak boleh kosong.' });
          return;
        }

        if (nextCode !== existing.code) {
          const [dup] = await pool.query('SELECT id FROM branches WHERE UPPER(code) = ? AND id != ? LIMIT 1', [nextCode, targetId]);
          if (dup.length > 0) {
            sendJson(res, 409, { success: false, message: `Kode cabang "${nextCode}" sudah digunakan.` });
            return;
          }
        }

        if (existing.is_active && !nextActive) {
          const [cnt] = await pool.query('SELECT COUNT(*) AS c FROM branches WHERE is_active = 1 AND id != ?', [targetId]);
          if (cnt[0].c === 0) {
            sendJson(res, 400, { success: false, message: 'Tidak dapat menonaktifkan cabang aktif terakhir.' });
            return;
          }
        }

        await pool.query(
          `UPDATE branches
           SET code = ?, name = ?, tagline = ?, address = ?, phone = ?, supervisor_name = ?,
               shift_name = ?, default_modal_awal = ?, petty_cash_limit = ?, supervisor_pin = ?, is_active = ?
           WHERE id = ?`,
          [
            nextCode,
            nextName,
            body.tagline !== undefined ? String(body.tagline).trim() : existing.tagline,
            body.address !== undefined ? String(body.address).trim() : existing.address,
            body.phone !== undefined ? String(body.phone).trim() : existing.phone,
            body.supervisorName !== undefined ? String(body.supervisorName).trim() : existing.supervisor_name,
            body.shiftName !== undefined ? String(body.shiftName).trim() : existing.shift_name,
            body.defaultModalAwal !== undefined ? (Number(body.defaultModalAwal) || 0) : existing.default_modal_awal,
            body.pettyCashLimit !== undefined ? (Number(body.pettyCashLimit) || 250000) : existing.petty_cash_limit,
            body.supervisorPin !== undefined ? (String(body.supervisorPin).trim() || existing.supervisor_pin) : existing.supervisor_pin,
            nextActive,
            targetId
          ]
        );

        const [updated] = await pool.query('SELECT * FROM branches WHERE id = ?', [targetId]);
        sendJson(res, 200, {
          success: true,
          message: `Cabang ${nextName} berhasil diperbarui.`,
          data: mapBranchRow(updated[0], true)
        });
        return;
      }

      // DELETE /api/branches/:id (Super Admin Only)
      if (pathname.startsWith('/api/branches/') && req.method === 'DELETE') {
        const authUser = await requireAuth(req, res, 'super_admin');
        if (!authUser) return;

        const targetId = pathname.replace('/api/branches/', '');
        const [brRows] = await pool.query('SELECT * FROM branches WHERE id = ? LIMIT 1', [targetId]);
        if (brRows.length === 0) {
          sendJson(res, 404, { success: false, message: 'Cabang tidak ditemukan.' });
          return;
        }

        const [activeCount] = await pool.query('SELECT COUNT(*) AS c FROM branches WHERE id != ?', [targetId]);
        if (activeCount[0].c === 0) {
          sendJson(res, 400, { success: false, message: 'Tidak dapat menghapus satu-satunya cabang.' });
          return;
        }

        const [txCount] = await pool.query('SELECT COUNT(*) AS c FROM transactions WHERE branch_id = ?', [targetId]);
        const [uCount] = await pool.query('SELECT COUNT(*) AS c FROM users WHERE branch_id = ?', [targetId]);
        if (txCount[0].c > 0 || uCount[0].c > 0) {
          sendJson(res, 400, {
            success: false,
            message: `Cabang masih memiliki ${txCount[0].c} transaksi dan ${uCount[0].c} user. Silakan nonaktifkan cabang saja.`
          });
          return;
        }

        await pool.query('DELETE FROM denominations WHERE branch_id = ?', [targetId]);
        await pool.query('DELETE FROM branches WHERE id = ?', [targetId]);
        sendJson(res, 200, { success: true, message: 'Cabang berhasil dihapus.' });
        return;
      }

      // ========================================================================
      // USER MANAGEMENT ENDPOINTS (1 SUPER ADMIN + SUPERVISOR PER CABANG)
      // ========================================================================

      if (pathname === '/api/users' && req.method === 'GET') {
        const authUser = await requireAuth(req, res);
        if (!authUser) return;

        const filterBranch = urlObj.searchParams.get('branchId');

        if (authUser.role === 'super_admin') {
          let query = `
            SELECT u.id, u.username, u.full_name, u.role, u.branch_id, u.is_active, u.pin_code, u.created_at,
                   b.code AS branch_code, b.name AS branch_name
            FROM users u
            LEFT JOIN branches b ON b.id = u.branch_id
          `;
          const params = [];
          if (filterBranch && filterBranch !== 'all') {
            query += ` WHERE (u.branch_id = ? OR u.role = 'super_admin')`;
            params.push(filterBranch);
          }
          query += ` ORDER BY FIELD(u.role, 'super_admin', 'owner', 'supervisor', 'cashier'), u.full_name ASC`;
          const [rows] = await pool.query(query, params);
          sendJson(res, 200, { success: true, data: rows.map(mapUserRow) });
        } else if (isBranchManagerRole(authUser.role)) {
          const [rows] = await pool.query(
            `SELECT u.id, u.username, u.full_name, u.role, u.branch_id, u.is_active, u.pin_code, u.created_at,
                    b.code AS branch_code, b.name AS branch_name
             FROM users u
             LEFT JOIN branches b ON b.id = u.branch_id
             WHERE u.branch_id = ? AND u.role IN ('owner', 'supervisor', 'cashier')
             ORDER BY FIELD(u.role, 'owner', 'supervisor', 'cashier'), u.full_name ASC`,
            [authUser.branchId]
          );
          sendJson(res, 200, { success: true, data: rows.map(mapUserRow) });
        } else {
          const [rows] = await pool.query(
            `SELECT u.id, u.username, u.full_name, u.role, u.branch_id, u.is_active, u.created_at,
                    b.code AS branch_code, b.name AS branch_name
             FROM users u
             LEFT JOIN branches b ON b.id = u.branch_id
             WHERE u.branch_id = ? AND u.is_active = 1
             ORDER BY u.full_name ASC`,
            [authUser.branchId]
          );
          sendJson(res, 200, { success: true, data: rows.map(mapUserRow) });
        }
        return;
      }

      if (pathname === '/api/users' && req.method === 'POST') {
        const authUser = await requireAuth(req, res, MANAGER_ROLES);
        if (!authUser) return;

        const body = await parseJsonBody(req);
        const username = String(body.username || '').trim().toLowerCase().replace(/\s+/g, '');
        const fullName = String(body.fullName || '').trim();
        const requestedRole = body.role;
        const password = String(body.password || '');

        if (requestedRole === 'super_admin') {
          sendJson(res, 400, { success: false, message: 'Sistem hanya mengizinkan satu akun Super Admin.' });
          return;
        }

        let role = requestedRole === 'owner' ? 'owner' : (requestedRole === 'supervisor' ? 'supervisor' : 'cashier');
        let branchId = body.branchId ? String(body.branchId).trim() : null;

        if (isBranchManagerRole(authUser.role)) {
          if (role !== 'cashier') {
            sendJson(res, 403, { success: false, message: 'Owner / Supervisor cabang hanya dapat menambahkan akun Kasir.' });
            return;
          }
          branchId = authUser.branchId;
        } else {
          // Super Admin wajib menugaskan ke cabang valid
          if (!branchId || branchId === 'all') {
            sendJson(res, 400, { success: false, message: 'Pilih cabang penempatan untuk akun user ini.' });
            return;
          }
          const [br] = await pool.query('SELECT id FROM branches WHERE id = ? LIMIT 1', [branchId]);
          if (br.length === 0) {
            sendJson(res, 404, { success: false, message: 'Cabang penempatan tidak ditemukan.' });
            return;
          }
        }

        const pinCode = isBranchManagerRole(role) ? (String(body.pinCode || '').trim() || null) : null;
        if (!username || !fullName || password.length < 4) {
          sendJson(res, 400, {
            success: false,
            message: 'Username, nama lengkap, dan password (minimal 4 karakter) wajib diisi.'
          });
          return;
        }

        const [existing] = await pool.query('SELECT id FROM users WHERE LOWER(username) = ? LIMIT 1', [username]);
        if (existing.length > 0) {
          sendJson(res, 409, { success: false, message: `Username "${username}" sudah digunakan.` });
          return;
        }

        const id = `usr-${Date.now()}`;
        await pool.query(
          `INSERT INTO users (id, username, full_name, role, branch_id, password_hash, pin_code, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
          [id, username, fullName, role, branchId, hashPassword(password), pinCode]
        );

        const [created] = await pool.query(
          `SELECT u.*, b.code AS branch_code, b.name AS branch_name
           FROM users u LEFT JOIN branches b ON b.id = u.branch_id WHERE u.id = ?`,
          [id]
        );
        sendJson(res, 201, {
          success: true,
          message: `User ${fullName} berhasil ditambahkan.`,
          data: mapUserRow(created[0])
        });
        return;
      }

      if (pathname.startsWith('/api/users/') && req.method === 'PUT') {
        const authUser = await requireAuth(req, res, MANAGER_ROLES);
        if (!authUser) return;

        const targetId = pathname.replace('/api/users/', '');
        const [rows] = await pool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [targetId]);
        if (rows.length === 0) {
          sendJson(res, 404, { success: false, message: 'User tidak ditemukan.' });
          return;
        }

        const existingUser = rows[0];
        const body = await parseJsonBody(req);

        // Proteksi Super Admin tunggal
        if (existingUser.role === 'super_admin') {
          if (authUser.role !== 'super_admin') {
            sendJson(res, 403, { success: false, message: 'Hanya Super Admin yang dapat mengubah akun Super Admin.' });
            return;
          }
          if ((body.role && body.role !== 'super_admin') || body.isActive === false) {
            sendJson(res, 400, { success: false, message: 'Akun Super Admin tunggal tidak dapat dinonaktifkan atau diturunkan rolenya.' });
            return;
          }
        } else if (body.role === 'super_admin') {
          sendJson(res, 400, { success: false, message: 'Sistem hanya mengizinkan satu akun Super Admin.' });
          return;
        }

        // Batasan Owner / Supervisor Cabang
        if (isBranchManagerRole(authUser.role)) {
          if (existingUser.branch_id !== authUser.branchId || existingUser.role !== 'cashier') {
            sendJson(res, 403, { success: false, message: 'Owner / Supervisor cabang hanya dapat mengelola akun Kasir di cabangnya sendiri.' });
            return;
          }
          if (body.role && body.role !== 'cashier') {
            sendJson(res, 403, { success: false, message: 'Owner / Supervisor cabang tidak dapat mengubah role user.' });
            return;
          }
          if (body.branchId && body.branchId !== authUser.branchId) {
            sendJson(res, 403, { success: false, message: 'Owner / Supervisor cabang tidak dapat memindahkan user ke cabang lain.' });
            return;
          }
        }

        const fullName = String(body.fullName || existingUser.full_name).trim();
        const nextUsername = body.username !== undefined
          ? String(body.username).trim().toLowerCase().replace(/\s+/g, '')
          : existingUser.username;

        if (!nextUsername) {
          sendJson(res, 400, { success: false, message: 'Username tidak boleh kosong.' });
          return;
        }
        if (nextUsername !== existingUser.username) {
          if (isBranchManagerRole(authUser.role) && existingUser.role !== 'cashier') {
            sendJson(res, 403, { success: false, message: 'Tidak dapat mengubah username user ini.' });
            return;
          }
          const [dupUser] = await pool.query(
            'SELECT id FROM users WHERE LOWER(username) = ? AND id != ? LIMIT 1',
            [nextUsername, targetId]
          );
          if (dupUser.length > 0) {
            sendJson(res, 409, { success: false, message: `Username "${nextUsername}" sudah digunakan.` });
            return;
          }
        }

        const nextRole = existingUser.role === 'super_admin'
          ? 'super_admin'
          : (['owner', 'supervisor', 'cashier'].includes(body.role) ? body.role : existingUser.role);
        const nextBranchId = nextRole === 'super_admin'
          ? null
          : (authUser.role === 'super_admin' && body.branchId ? String(body.branchId).trim() : existingUser.branch_id);
        const nextActive = body.isActive !== undefined ? (body.isActive ? 1 : 0) : existingUser.is_active;

        const updates = ['username = ?', 'full_name = ?', 'role = ?', 'branch_id = ?', 'is_active = ?'];
        const params = [nextUsername, fullName, nextRole, nextBranchId, nextActive];

        if (body.password && String(body.password).length >= 4) {
          updates.push('password_hash = ?');
          params.push(hashPassword(body.password));
        }

        if (isManagerRole(nextRole) && body.pinCode !== undefined) {
          updates.push('pin_code = ?');
          params.push(String(body.pinCode || '').trim() || null);
        } else if (nextRole === 'cashier') {
          updates.push('pin_code = NULL');
        }

        params.push(targetId);
        await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);

        if (!nextActive) {
          await pool.query('DELETE FROM sessions WHERE user_id = ?', [targetId]);
        }

        const [updated] = await pool.query(
          `SELECT u.*, b.code AS branch_code, b.name AS branch_name
           FROM users u LEFT JOIN branches b ON b.id = u.branch_id WHERE u.id = ?`,
          [targetId]
        );
        sendJson(res, 200, {
          success: true,
          message: `Data user ${fullName} diperbarui.`,
          data: mapUserRow(updated[0])
        });
        return;
      }

      if (pathname.startsWith('/api/users/') && req.method === 'DELETE') {
        const authUser = await requireAuth(req, res, MANAGER_ROLES);
        if (!authUser) return;

        const targetId = pathname.replace('/api/users/', '');
        if (targetId === authUser.id) {
          sendJson(res, 400, { success: false, message: 'Tidak dapat menghapus akun Anda sendiri yang sedang login.' });
          return;
        }

        const [rows] = await pool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [targetId]);
        if (rows.length === 0) {
          sendJson(res, 404, { success: false, message: 'User tidak ditemukan.' });
          return;
        }

        const targetUser = rows[0];
        if (targetUser.role === 'super_admin') {
          sendJson(res, 400, { success: false, message: 'Akun Super Admin tunggal tidak dapat dihapus.' });
          return;
        }
        if (isBranchManagerRole(authUser.role) && (targetUser.branch_id !== authUser.branchId || targetUser.role !== 'cashier')) {
          sendJson(res, 403, { success: false, message: 'Owner / Supervisor cabang hanya dapat menghapus Kasir di cabangnya sendiri.' });
          return;
        }

        await pool.query('DELETE FROM sessions WHERE user_id = ?', [targetId]);
        await pool.query('DELETE FROM users WHERE id = ?', [targetId]);
        sendJson(res, 200, { success: true, message: 'User berhasil dihapus.' });
        return;
      }

      // ========================================================================
      // TRANSACTION ENDPOINTS (MULTI-CABANG)
      // ========================================================================

      if (pathname === '/api/transactions' && req.method === 'GET') {
        const authUser = await requireAuth(req, res);
        if (!authUser) return;

        const requestedBranch = urlObj.searchParams.get('branchId');
        const scope = await resolveBranchScope(authUser, requestedBranch, { allowAll: true });
        if (scope.errorStatus) {
          sendJson(res, scope.errorStatus, { success: false, message: scope.message });
          return;
        }

        const date = urlObj.searchParams.get('date');
        const startDate = urlObj.searchParams.get('start');
        const endDate = urlObj.searchParams.get('end');

        let query = `
          SELECT t.*, b.code AS branch_code, b.name AS branch_name
          FROM transactions t
          LEFT JOIN branches b ON b.id = t.branch_id
          WHERE 1=1
        `;
        const params = [];

        if (scope.branchId !== 'all') {
          query += ' AND t.branch_id = ?';
          params.push(scope.branchId);
        }

        if (date) {
          query += ' AND t.date = ?';
          params.push(date);
        } else if (startDate && endDate) {
          query += ' AND t.date >= ? AND t.date <= ?';
          params.push(startDate, endDate);
        }

        query += ' ORDER BY t.date DESC, t.time DESC, t.created_at DESC';
        const [rows] = await pool.query(query, params);
        const transactions = rows.map(mapTransactionRow);

        sendJson(res, 200, { success: true, count: transactions.length, data: transactions });
        return;
      }

      if (pathname === '/api/transactions' && req.method === 'POST') {
        const authUser = await requireAuth(req, res);
        if (!authUser) return;

        const body = await parseJsonBody(req);
        if (!body.description || (!body.amountIn && !body.amountOut)) {
          sendJson(res, 400, { success: false, message: 'Data transaksi tidak lengkap.' });
          return;
        }

        const scope = await resolveBranchScope(authUser, body.branchId, { allowAll: false });
        if (scope.errorStatus) {
          sendJson(res, scope.errorStatus, { success: false, message: scope.message });
          return;
        }

        const branchProfile = await getBranchProfile(scope.branchId);
        const pettyLimit = branchProfile ? Number(branchProfile.petty_cash_limit) || 250000 : 250000;
        const txType = body.type || (Number(body.amountIn) > 0 ? 'income' : 'expense');
        const isCash = body.isCash !== undefined ? Boolean(body.isCash) : true;
        const amountOut = Number(body.amountOut) || 0;
        const isManager = isManagerRole(authUser.role);

        let isVerified = isManager ? (body.verified !== false) : false;
        let verifiedBy = isVerified ? authUser.fullName : null;

        if (txType === 'expense' && isCash && amountOut >= pettyLimit) {
          if (isManager) {
            isVerified = true;
            verifiedBy = authUser.fullName;
          } else {
            const check = await verifySupervisorPinInDb(body.supervisorPin, scope.branchId);
            if (!check.authorized) {
              sendJson(res, 403, {
                success: false,
                code: 'SOP_LIMIT_EXCEEDED',
                message: `Pengeluaran >= Rp ${pettyLimit.toLocaleString('id-ID')} memerlukan otorisasi PIN Supervisor.`
              });
              return;
            }
            isVerified = true;
            verifiedBy = check.supervisorName;
          }
        }

        const id = body.id || `tx-${Date.now()}`;
        const query = `
          INSERT INTO transactions 
          (id, branch_id, date, time, receipt_no, description, category, channel, type, is_cash, is_modal, amount_in, amount_out, verified, shift, cashier, created_by_id, created_by_name, verified_by)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `;
        const params = [
          id,
          scope.branchId,
          body.date,
          body.time || '00:00',
          body.receiptNo || 'STR-00',
          body.description,
          body.category || 'Operasional',
          body.channel || (isCash ? 'Tunai' : 'Non-Tunai'),
          txType,
          isCash ? 1 : 0,
          body.isModal ? 1 : 0,
          Number(body.amountIn) || 0,
          amountOut,
          isVerified ? 1 : 0,
          body.shift || (branchProfile?.shift_name || 'Shift 1 / Pagi - Sore'),
          authUser.fullName,
          authUser.id,
          authUser.fullName,
          verifiedBy
        ];

        await pool.query(query, params);
        const [inserted] = await pool.query(
          `SELECT t.*, b.code AS branch_code, b.name AS branch_name
           FROM transactions t LEFT JOIN branches b ON b.id = t.branch_id WHERE t.id = ?`,
          [id]
        );
        sendJson(res, 201, {
          success: true,
          id,
          data: mapTransactionRow(inserted[0]),
          message: 'Transaksi berhasil disimpan ke SQL.'
        });
        return;
      }

      if (pathname.startsWith('/api/transactions/') && req.method === 'PUT') {
        const authUser = await requireAuth(req, res, MANAGER_ROLES);
        if (!authUser) return;

        const txId = pathname.replace('/api/transactions/', '');
        const [rows] = await pool.query('SELECT * FROM transactions WHERE id = ? LIMIT 1', [txId]);
        if (rows.length === 0) {
          sendJson(res, 404, { success: false, message: 'Transaksi tidak ditemukan.' });
          return;
        }

        const existing = rows[0];
        if (isBranchManagerRole(authUser.role) && existing.branch_id !== authUser.branchId) {
          sendJson(res, 403, { success: false, message: 'Akses ditolak: transaksi milik cabang lain.' });
          return;
        }

        const body = await parseJsonBody(req);
        const nextReceipt = body.receiptNo !== undefined ? String(body.receiptNo).trim() : existing.receipt_no;
        const nextDesc = body.description !== undefined ? String(body.description).trim() : existing.description;
        const nextAmountIn = body.amountIn !== undefined ? Number(body.amountIn) || 0 : Number(existing.amount_in);
        const nextAmountOut = body.amountOut !== undefined ? Number(body.amountOut) || 0 : Number(existing.amount_out);
        const nextVerified = body.verified !== undefined ? Boolean(body.verified) : Boolean(existing.verified);
        const nextVerifiedBy = body.verified !== undefined
          ? (nextVerified ? authUser.fullName : null)
          : existing.verified_by;

        await pool.query(
          `UPDATE transactions
           SET receipt_no = ?, description = ?, amount_in = ?, amount_out = ?, verified = ?, verified_by = ?, updated_by = ?
           WHERE id = ?`,
          [nextReceipt, nextDesc, nextAmountIn, nextAmountOut, nextVerified ? 1 : 0, nextVerifiedBy, authUser.fullName, txId]
        );

        const [updated] = await pool.query(
          `SELECT t.*, b.code AS branch_code, b.name AS branch_name
           FROM transactions t LEFT JOIN branches b ON b.id = t.branch_id WHERE t.id = ?`,
          [txId]
        );
        sendJson(res, 200, {
          success: true,
          data: mapTransactionRow(updated[0]),
          message: 'Perubahan transaksi disimpan ke SQL.'
        });
        return;
      }

      if (pathname.startsWith('/api/transactions/') && req.method === 'DELETE') {
        const authUser = await requireAuth(req, res, MANAGER_ROLES);
        if (!authUser) return;

        const txId = pathname.replace('/api/transactions/', '');
        const [rows] = await pool.query('SELECT branch_id FROM transactions WHERE id = ? LIMIT 1', [txId]);
        if (rows.length === 0) {
          sendJson(res, 200, { success: true, deleted: false });
          return;
        }
        if (isBranchManagerRole(authUser.role) && rows[0].branch_id !== authUser.branchId) {
          sendJson(res, 403, { success: false, message: 'Akses ditolak: transaksi milik cabang lain.' });
          return;
        }

        const [result] = await pool.query('DELETE FROM transactions WHERE id = ?', [txId]);
        sendJson(res, 200, { success: true, deleted: result.affectedRows > 0 });
        return;
      }

      if (pathname === '/api/transactions' && req.method === 'DELETE') {
        const authUser = await requireAuth(req, res, MANAGER_ROLES);
        if (!authUser) return;

        const requestedBranch = urlObj.searchParams.get('branchId');
        const scope = await resolveBranchScope(authUser, requestedBranch, { allowAll: true });
        if (scope.errorStatus) {
          sendJson(res, scope.errorStatus, { success: false, message: scope.message });
          return;
        }

        if (scope.branchId === 'all') {
          await pool.query('DELETE FROM transactions');
          await pool.query('DELETE FROM denominations');
        } else {
          await pool.query('DELETE FROM transactions WHERE branch_id = ?', [scope.branchId]);
          await pool.query('DELETE FROM denominations WHERE branch_id = ?', [scope.branchId]);
        }

        sendJson(res, 200, { success: true, message: 'Data transaksi dan denominasi cabang telah dikosongkan.' });
        return;
      }

      if (pathname === '/api/transactions/set-totals' && req.method === 'POST') {
        const authUser = await requireAuth(req, res);
        if (!authUser) return;

        const body = await parseJsonBody(req);
        const { date, tunai, qris, transfer, shift } = body;
        if (!date) {
          sendJson(res, 400, { success: false, message: 'Tanggal wajib disertakan.' });
          return;
        }

        const scope = await resolveBranchScope(authUser, body.branchId, { allowAll: false });
        if (scope.errorStatus) {
          sendJson(res, scope.errorStatus, { success: false, message: scope.message });
          return;
        }

        const isManager = isManagerRole(authUser.role);
        const isVerified = isManager ? 1 : 0;
        const verifiedBy = isManager ? authUser.fullName : null;

        const conn = await pool.getConnection();
        try {
          await conn.beginTransaction();

          await conn.query(
            "DELETE FROM transactions WHERE branch_id = ? AND date = ? AND type = 'income' AND is_modal = 0",
            [scope.branchId, date]
          );

          const now = new Date();
          const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
          const currentShift = shift || 'Shift 1 / Pagi - Sore';
          const currentCashier = authUser.fullName;

          if (Number(tunai) > 0) {
            await conn.query(
              `INSERT INTO transactions (id, branch_id, date, time, receipt_no, description, category, channel, type, is_cash, is_modal, amount_in, amount_out, verified, shift, cashier, created_by_id, created_by_name, verified_by)
               VALUES (?, ?, ?, ?, 'TOT-TUNAI', 'Total Pemasukan Tunai Hari Ini', 'Tunai', 'Tunai', 'income', 1, 0, ?, 0, ?, ?, ?, ?, ?, ?)`,
              [`tx-tot-tunai-${Date.now()}`, scope.branchId, date, time, Number(tunai), isVerified, currentShift, currentCashier, authUser.id, currentCashier, verifiedBy]
            );
          }

          if (Number(qris) > 0) {
            await conn.query(
              `INSERT INTO transactions (id, branch_id, date, time, receipt_no, description, category, channel, type, is_cash, is_modal, amount_in, amount_out, verified, shift, cashier, created_by_id, created_by_name, verified_by)
               VALUES (?, ?, ?, ?, 'TOT-QRIS', 'Total Pemasukan QRIS Hari Ini', 'QRIS', 'QRIS', 'income', 0, 0, ?, 0, ?, ?, ?, ?, ?, ?)`,
              [`tx-tot-qris-${Date.now() + 1}`, scope.branchId, date, time, Number(qris), isVerified, currentShift, currentCashier, authUser.id, currentCashier, verifiedBy]
            );
          }

          if (Number(transfer) > 0) {
            await conn.query(
              `INSERT INTO transactions (id, branch_id, date, time, receipt_no, description, category, channel, type, is_cash, is_modal, amount_in, amount_out, verified, shift, cashier, created_by_id, created_by_name, verified_by)
               VALUES (?, ?, ?, ?, 'TOT-TRF', 'Total Pemasukan Transfer Hari Ini', 'Transfer', 'Transfer', 'income', 0, 0, ?, 0, ?, ?, ?, ?, ?, ?)`,
              [`tx-tot-trf-${Date.now() + 2}`, scope.branchId, date, time, Number(transfer), isVerified, currentShift, currentCashier, authUser.id, currentCashier, verifiedBy]
            );
          }

          await conn.commit();
          sendJson(res, 200, { success: true, message: 'Total pemasukan 3 saluran berhasil disinkronkan ke SQL.' });
        } catch (txErr) {
          await conn.rollback();
          throw txErr;
        } finally {
          conn.release();
        }
        return;
      }

      if (pathname === '/api/transactions/set-modal-awal' && req.method === 'POST') {
        const authUser = await requireAuth(req, res);
        if (!authUser) return;

        const body = await parseJsonBody(req);
        const { date, amount, shift, resetToAuto, forceManualZero } = body;
        const val = Number(amount) || 0;
        if (!date) {
          sendJson(res, 400, { success: false, message: 'Tanggal wajib disertakan.' });
          return;
        }

        const scope = await resolveBranchScope(authUser, body.branchId, { allowAll: false });
        if (scope.errorStatus) {
          sendJson(res, scope.errorStatus, { success: false, message: scope.message });
          return;
        }

        const isManager = isManagerRole(authUser.role);
        const isVerified = isManager ? 1 : 0;
        const verifiedBy = isManager ? authUser.fullName : null;

        const conn = await pool.getConnection();
        try {
          await conn.beginTransaction();

          await conn.query(
            "DELETE FROM transactions WHERE branch_id = ? AND date = ? AND is_modal = 1",
            [scope.branchId, date]
          );

          if (!resetToAuto && (val > 0 || forceManualZero)) {
            const modalDesc = val === 0
              ? 'Penyesuaian Modal Awal Manual (Rp 0)'
              : 'Modal awal uang receh kasir di laci kas';
            await conn.query(
              `INSERT INTO transactions (id, branch_id, date, time, receipt_no, description, category, channel, type, is_cash, is_modal, amount_in, amount_out, verified, shift, cashier, created_by_id, created_by_name, verified_by)
               VALUES (?, ?, ?, '08:00', 'MODAL-01', ?, 'Modal Kerja Kas', 'Tunai', 'income', 1, 1, ?, 0, ?, ?, ?, ?, ?, ?)`,
              [`tx-modal-${Date.now()}`, scope.branchId, date, modalDesc, val, isVerified, shift || 'Shift 1 / Pagi - Sore', authUser.fullName, authUser.id, authUser.fullName, verifiedBy]
            );
          }

          await conn.commit();
          sendJson(res, 200, { success: true, message: resetToAuto ? 'Modal awal dikembalikan ke otomatis (saldo sebelumnya).' : 'Modal awal berhasil disimpan ke SQL.' });
        } catch (txErr) {
          await conn.rollback();
          throw txErr;
        } finally {
          conn.release();
        }
        return;
      }

      // ========================================================================
      // DENOMINATIONS & SETTINGS PER CABANG
      // ========================================================================

      if (pathname.startsWith('/api/denominations/') && req.method === 'GET') {
        const authUser = await requireAuth(req, res);
        if (!authUser) return;

        const date = pathname.replace('/api/denominations/', '');
        const requestedBranch = urlObj.searchParams.get('branchId');
        const scope = await resolveBranchScope(authUser, requestedBranch, { allowAll: true });
        if (scope.errorStatus) {
          sendJson(res, scope.errorStatus, { success: false, message: scope.message });
          return;
        }

        if (scope.branchId === 'all') {
          const [rows] = await pool.query(
            `SELECT SUM(k100k) AS k100k, SUM(k50k) AS k50k, SUM(k20k) AS k20k, SUM(k10k) AS k10k,
                    SUM(k5k) AS k5k, SUM(k2k) AS k2k, SUM(k1k) AS k1k,
                    SUM(c1000) AS c1000, SUM(c500) AS c500, SUM(c200) AS c200, SUM(c100) AS c100, SUM(c1) AS c1
             FROM denominations WHERE date = ?`,
            [date]
          );
          const r = rows[0];
          const hasData = r && Object.values(r).some(v => Number(v) > 0);
          sendJson(res, 200, {
            success: true,
            data: hasData ? {
              k100k: Number(r.k100k) || 0, k50k: Number(r.k50k) || 0, k20k: Number(r.k20k) || 0,
              k10k: Number(r.k10k) || 0, k5k: Number(r.k5k) || 0, k2k: Number(r.k2k) || 0, k1k: Number(r.k1k) || 0,
              c1000: Number(r.c1000) || 0, c500: Number(r.c500) || 0, c200: Number(r.c200) || 0, c100: Number(r.c100) || 0, c1: Number(r.c1) || 0
            } : null
          });
          return;
        }

        const [rows] = await pool.query('SELECT * FROM denominations WHERE branch_id = ? AND date = ?', [scope.branchId, date]);
        if (rows.length > 0) {
          const r = rows[0];
          sendJson(res, 200, {
            success: true,
            data: {
              k100k: r.k100k, k50k: r.k50k, k20k: r.k20k, k10k: r.k10k,
              k5k: r.k5k, k2k: r.k2k, k1k: r.k1k,
              c1000: r.c1000, c500: r.c500, c200: r.c200, c100: r.c100, c1: r.c1 || 0
            }
          });
        } else {
          sendJson(res, 200, { success: true, data: null });
        }
        return;
      }

      if (pathname === '/api/denominations' && req.method === 'POST') {
        const authUser = await requireAuth(req, res);
        if (!authUser) return;

        const body = await parseJsonBody(req);
        const { date, counts, total, branchId } = body;
        if (!date || !counts) {
          sendJson(res, 400, { success: false, message: 'Data denominasi tidak lengkap.' });
          return;
        }

        const scope = await resolveBranchScope(authUser, branchId, { allowAll: false });
        if (scope.errorStatus) {
          sendJson(res, scope.errorStatus, { success: false, message: scope.message });
          return;
        }

        const query = `
          INSERT INTO denominations 
          (branch_id, date, k100k, k50k, k20k, k10k, k5k, k2k, k1k, c1000, c500, c200, c100, c1, total_amount)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            k100k = VALUES(k100k), k50k = VALUES(k50k), k20k = VALUES(k20k), k10k = VALUES(k10k),
            k5k = VALUES(k5k), k2k = VALUES(k2k), k1k = VALUES(k1k),
            c1000 = VALUES(c1000), c500 = VALUES(c500), c200 = VALUES(c200), c100 = VALUES(c100), c1 = VALUES(c1),
            total_amount = VALUES(total_amount)
        `;

        await pool.query(query, [
          scope.branchId,
          date,
          counts.k100k || 0, counts.k50k || 0, counts.k20k || 0, counts.k10k || 0,
          counts.k5k || 0, counts.k2k || 0, counts.k1k || 0,
          counts.c1000 || 0, counts.c500 || 0, counts.c200 || 0, counts.c100 || 0, counts.c1 || 0,
          Number(total) || 0
        ]);

        sendJson(res, 200, { success: true, message: 'Hitungan fisik laci tersimpan di SQL.' });
        return;
      }

      if (pathname === '/api/settings' && req.method === 'GET') {
        const authUser = await requireAuth(req, res);
        if (!authUser) return;

        const requestedBranch = urlObj.searchParams.get('branchId');
        const scope = await resolveBranchScope(authUser, requestedBranch, { allowAll: true });
        if (scope.errorStatus) {
          sendJson(res, scope.errorStatus, { success: false, message: scope.message });
          return;
        }

        const includePin = isManagerRole(authUser.role);
        if (scope.branchId === 'all') {
          sendJson(res, 200, {
            success: true,
            data: {
              shopProfile: {
                id: 'all',
                code: 'ALL',
                name: 'SEMUA CABANG (REKAP PUSAT)',
                tagline: 'DIGITAL PRINTING, OFFSET & ADVERTISING',
                address: 'Konsolidasi Multi-Cabang Snaprint',
                phone: '-',
                supervisorName: authUser.fullName,
                shiftName: 'Semua Shift',
                defaultModalAwal: 0,
                pettyCashLimit: 250000
              }
            }
          });
          return;
        }

        const branch = await getBranchProfile(scope.branchId);
        sendJson(res, 200, {
          success: true,
          data: {
            shopProfile: branch ? mapBranchRow(branch, includePin) : null
          }
        });
        return;
      }

      if (pathname === '/api/settings' && req.method === 'POST') {
        const authUser = await requireAuth(req, res, MANAGER_ROLES);
        if (!authUser) return;

        const body = await parseJsonBody(req);
        const profile = body.shopProfile || body;
        const scope = await resolveBranchScope(authUser, body.branchId || profile.id, { allowAll: false });
        if (scope.errorStatus) {
          sendJson(res, scope.errorStatus, { success: false, message: scope.message });
          return;
        }

        const existing = await getBranchProfile(scope.branchId);
        if (!existing) {
          sendJson(res, 404, { success: false, message: 'Cabang tidak ditemukan.' });
          return;
        }

        await pool.query(
          `UPDATE branches
           SET name = ?, tagline = ?, address = ?, phone = ?, supervisor_name = ?,
               shift_name = ?, default_modal_awal = ?, petty_cash_limit = ?, supervisor_pin = ?
           WHERE id = ?`,
          [
            String(profile.name || existing.name).trim(),
            profile.tagline !== undefined ? String(profile.tagline).trim() : existing.tagline,
            profile.address !== undefined ? String(profile.address).trim() : existing.address,
            profile.phone !== undefined ? String(profile.phone).trim() : existing.phone,
            String(profile.supervisorName || existing.supervisor_name).trim(),
            String(profile.shiftName || existing.shift_name).trim(),
            profile.defaultModalAwal !== undefined ? (Number(profile.defaultModalAwal) || 0) : existing.default_modal_awal,
            profile.pettyCashLimit !== undefined ? (Number(profile.pettyCashLimit) || 250000) : existing.petty_cash_limit,
            profile.supervisorPin ? String(profile.supervisorPin).trim() : existing.supervisor_pin,
            scope.branchId
          ]
        );

        sendJson(res, 200, { success: true, message: 'Pengaturan cabang berhasil disimpan ke SQL.' });
        return;
      }

      if (pathname === '/api/sync-from-local' && req.method === 'POST') {
        const authUser = await requireAuth(req, res, MANAGER_ROLES);
        if (!authUser) return;

        const body = await parseJsonBody(req);
        const { transactions, settings, denominations, denominationDate, branchId } = body;
        const scope = await resolveBranchScope(authUser, branchId, { allowAll: false });
        if (scope.errorStatus) {
          sendJson(res, scope.errorStatus, { success: false, message: scope.message });
          return;
        }

        let importedTx = 0;
        if (Array.isArray(transactions) && transactions.length > 0) {
          const conn = await pool.getConnection();
          try {
            await conn.beginTransaction();
            for (const tx of transactions) {
              const targetBranch = authUser.role === 'super_admin' && tx.branchId ? tx.branchId : scope.branchId;
              await conn.query(
                `INSERT INTO transactions 
                 (id, branch_id, date, time, receipt_no, description, category, channel, type, is_cash, is_modal, amount_in, amount_out, verified, shift, cashier, created_by_id, created_by_name, verified_by, updated_by)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE
                   date = VALUES(date), time = VALUES(time), receipt_no = VALUES(receipt_no),
                   description = VALUES(description), category = VALUES(category), channel = VALUES(channel),
                   type = VALUES(type), is_cash = VALUES(is_cash), is_modal = VALUES(is_modal),
                   amount_in = VALUES(amount_in), amount_out = VALUES(amount_out), verified = VALUES(verified),
                   verified_by = VALUES(verified_by), updated_by = VALUES(updated_by)`,
                [
                  tx.id, targetBranch, tx.date, tx.time || '00:00', tx.receiptNo || 'STR-00', tx.description,
                  tx.category || 'Operasional', tx.channel || (tx.isCash ? 'Tunai' : 'Non-Tunai'),
                  tx.type, tx.isCash ? 1 : 0, tx.isModal ? 1 : 0,
                  Number(tx.amountIn) || 0, Number(tx.amountOut) || 0,
                  tx.verified !== false ? 1 : 0, tx.shift || 'Shift 1 / Pagi - Sore',
                  tx.cashier || authUser.fullName,
                  tx.createdById || authUser.id,
                  tx.createdByName || tx.cashier || authUser.fullName,
                  tx.verifiedBy || (tx.verified !== false ? authUser.fullName : null),
                  authUser.fullName
                ]
              );
              importedTx++;
            }
            await conn.commit();
          } catch (err) {
            await conn.rollback();
            throw err;
          } finally {
            conn.release();
          }
        }

        if (settings) {
          await pool.query(
            `UPDATE branches
             SET name = COALESCE(?, name), tagline = COALESCE(?, tagline),
                 address = COALESCE(?, address), phone = COALESCE(?, phone),
                 supervisor_name = COALESCE(?, supervisor_name), shift_name = COALESCE(?, shift_name)
             WHERE id = ?`,
            [
              settings.name || null, settings.tagline || null, settings.address || null,
              settings.phone || null, settings.supervisorName || null, settings.shiftName || null,
              scope.branchId
            ]
          );
        }

        if (denominations && denominationDate) {
          const values = {
            k100k: 100000, k50k: 50000, k20k: 20000, k10k: 10000,
            k5k: 5000, k2k: 2000, k1k: 1000,
            c1000: 1000, c500: 500, c200: 200, c100: 100, c1: 1
          };
          let denomTotal = 0;
          for (const k of Object.keys(values)) {
            denomTotal += (Number(denominations[k]) || 0) * values[k];
          }
          await pool.query(
            `INSERT INTO denominations
             (branch_id, date, k100k, k50k, k20k, k10k, k5k, k2k, k1k, c1000, c500, c200, c100, c1, total_amount)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               k100k = VALUES(k100k), k50k = VALUES(k50k), k20k = VALUES(k20k), k10k = VALUES(k10k),
               k5k = VALUES(k5k), k2k = VALUES(k2k), k1k = VALUES(k1k),
               c1000 = VALUES(c1000), c500 = VALUES(c500), c200 = VALUES(c200), c100 = VALUES(c100), c1 = VALUES(c1),
               total_amount = VALUES(total_amount)`,
            [
              scope.branchId, denominationDate,
              denominations.k100k || 0, denominations.k50k || 0, denominations.k20k || 0,
              denominations.k10k || 0, denominations.k5k || 0, denominations.k2k || 0, denominations.k1k || 0,
              denominations.c1000 || 0, denominations.c500 || 0, denominations.c200 || 0, denominations.c100 || 0, denominations.c1 || 0,
              denomTotal
            ]
          );
        }

        sendJson(res, 200, {
          success: true,
          message: `Sinkronisasi selesai! ${importedTx} transaksi masuk ke MariaDB.`,
          importedTransactions: importedTx
        });
        return;
      }

      sendJson(res, 404, { success: false, message: 'API Endpoint tidak ditemukan.' });
      return;

    } catch (apiErr) {
      console.error('API Error:', apiErr);
      sendJson(res, 500, { success: false, message: apiErr.message });
      return;
    }
  }

  // ============================================================================
  // STATIC FILE SERVER
  // ============================================================================

  let safePath = pathname;
  if (safePath === '/' || safePath === '') {
    safePath = '/index.html';
  }

  const filePath = path.join(__dirname, safePath);

  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Access Denied');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404 Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    });
    fs.createReadStream(filePath).pipe(res);
  });
});

function getLocalIpAddress() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

server.listen(PORT, () => {
  const localIp = getLocalIpAddress();
  console.log('\n================================================================');
  console.log('🚀 SNAPRINT GWISATA - SERVER MULTI-CABANG & SUPER ADMIN AKTIF!');
  console.log('================================================================');
  console.log(`📡 Komputer Kasir Lokal : http://localhost:${PORT}`);
  console.log(`🌐 Komputer / HP Toko   : http://${localIp}:${PORT}`);
  console.log(`💾 Database Terhubung   : MariaDB / MySQL (${DB_CONFIG.database})`);
  console.log('================================================================\n');
});
