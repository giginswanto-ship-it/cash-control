/**
 * ==============================================================================
 * SNAPRINT GWISATA - BUKU KAS HARIAN TUNAI & FORMULIR KAS KECIL (SOP-FIN-01)
 * Master Data, Multi-Cabang, Multi-User Seed & Configurations
 * ==============================================================================
 */

const STORAGE_KEYS = {
  TRANSACTIONS: 'snaprint_transactions_production_v1',
  SETTINGS: 'snaprint_settings_production_v1',
  CATEGORIES: 'snaprint_categories_production_v1',
  DENOMINATIONS: 'snaprint_cash_denominations_production_v1',
  OPERATIONAL: 'snaprint_operational_shift_production_v1',
  USERS: 'snaprint_users_production_v1',
  BRANCHES: 'snaprint_branches_production_v1',
  SESSION: 'snaprint_auth_session_production_v1'
};

const DEFAULT_BRANCH_ID = 'br-gwisata';

const DEFAULT_BRANCHES_SEED = [
  {
    id: 'br-gwisata',
    code: 'GWS',
    name: 'SNAPRINT GWISATA',
    tagline: 'DIGITAL PRINTING, OFFSET & ADVERTISING',
    address: 'Grand Wisata, Jl. Sunset Avenue Tambun Selatan, Bekasi',
    phone: '0813-1193-3172',
    supervisorName: 'Eki Dwi Saputra',
    shiftName: 'Shift 1 / Pagi - Sore',
    defaultModalAwal: 0,
    pettyCashLimit: 250000,
    supervisorPin: '2209',
    isActive: true
  },
  {
    id: 'br-tbn01',
    code: 'TBN01',
    name: 'SNAPRINT MANGUNJAYA',
    tagline: 'DIGITAL PRINTING, OFFSET & ADVERTISING',
    address: 'Mangunjaya, Tambun Selatan, Bekasi',
    phone: '',
    supervisorName: 'Owner Snaprint Mangunjaya',
    shiftName: 'Shift 1 / Pagi - Sore',
    defaultModalAwal: 0,
    pettyCashLimit: 250000,
    supervisorPin: '2209',
    isActive: true
  }
];

const DEFAULT_PEMBUAT_LAPORAN_LIST = [
  'Aninditha Aisya Puteri',
  'Yudhistira Alfajri Irwan',
  'Fahrel Ferdiansyah',
  'Satria Adi Rangga',
  'Arif Furqan',
  'Sakha Arlin Azhar',
  'Eki Dwi Saputra'
];

const DEFAULT_SHOP_PROFILE = {
  id: 'br-gwisata',
  code: 'GWS',
  name: 'SNAPRINT GWISATA',
  tagline: 'DIGITAL PRINTING, OFFSET & ADVERTISING',
  subTitle: 'BUKU KAS HARIAN TUNAI • FORMULIR KAS KECIL',
  sopDocCode: 'SOP-FIN-01',
  sopDocVersion: 'Dokumen: SOP-FIN-01 • Halaman 1 dari 2',
  pettyCashLimit: 250000,
  address: 'Grand Wisata, Jl. Sunset Avenue Tambun Selatan, Bekasi',
  phone: '0813-1193-3172',
  supervisorName: 'Eki Dwi Saputra',
  cashierName: 'Aninditha Aisya Puteri',
  pembuatLaporanList: DEFAULT_PEMBUAT_LAPORAN_LIST,
  shiftName: 'Shift 1 / Pagi - Sore',
  defaultModalAwal: 0,
  supervisorPin: '2209'
};

/**
 * Hash ringan deterministik untuk mode offline (file:// / LocalStorage)
 * Ketika server Node.js/MariaDB aktif, server memakai crypto.scryptSync.
 */
function hashLocalCredential(username, secret) {
  const input = `snaprint_local_v1:${String(username || '').toLowerCase()}:${String(secret || '')}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i * 31);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `loc1:${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Daftar pengguna awal (Multi-Cabang + 1 Super Admin Tunggal)
 * - Super Admin tunggal: username `superadmin`, password `admin123`, PIN `2209`
 * - Supervisor cabang GWS: username `eki`, password/PIN `2209`
 * - Kasir cabang GWS: username masing-masing (huruf kecil), password `1234`
 */
const DEFAULT_USERS_SEED = [
  {
    id: 'usr-superadmin',
    username: 'superadmin',
    fullName: 'Super Admin Pusat',
    role: 'super_admin',
    branchId: null,
    passwordHash: hashLocalCredential('superadmin', 'admin123'),
    pinCode: '2209',
    isActive: true
  },
  {
    id: 'usr-eki',
    username: 'eki',
    fullName: 'Eki Dwi Saputra',
    role: 'supervisor',
    branchId: 'br-gwisata',
    passwordHash: hashLocalCredential('eki', '2209'),
    pinCode: '2209',
    isActive: true
  },
  {
    id: 'usr-aninditha',
    username: 'aninditha',
    fullName: 'Aninditha Aisya Puteri',
    role: 'cashier',
    branchId: 'br-gwisata',
    passwordHash: hashLocalCredential('aninditha', '1234'),
    pinCode: null,
    isActive: true
  },
  {
    id: 'usr-yudhistira',
    username: 'yudhistira',
    fullName: 'Yudhistira Alfajri Irwan',
    role: 'cashier',
    branchId: 'br-gwisata',
    passwordHash: hashLocalCredential('yudhistira', '1234'),
    pinCode: null,
    isActive: true
  },
  {
    id: 'usr-fahrel',
    username: 'fahrel',
    fullName: 'Fahrel Ferdiansyah',
    role: 'cashier',
    branchId: 'br-gwisata',
    passwordHash: hashLocalCredential('fahrel', '1234'),
    pinCode: null,
    isActive: true
  },
  {
    id: 'usr-satria',
    username: 'satria',
    fullName: 'Satria Adi Rangga',
    role: 'cashier',
    branchId: 'br-gwisata',
    passwordHash: hashLocalCredential('satria', '1234'),
    pinCode: null,
    isActive: true
  },
  {
    id: 'usr-arif',
    username: 'arif',
    fullName: 'Arif Furqan',
    role: 'cashier',
    branchId: 'br-gwisata',
    passwordHash: hashLocalCredential('arif', '1234'),
    pinCode: null,
    isActive: true
  },
  {
    id: 'usr-sakha',
    username: 'sakha',
    fullName: 'Sakha Arlin Azhar',
    role: 'cashier',
    branchId: 'br-gwisata',
    passwordHash: hashLocalCredential('sakha', '1234'),
    pinCode: null,
    isActive: true
  },
  {
    id: 'usr-owner-tbn01',
    username: 'owner_tbn01',
    fullName: 'Owner Snaprint Mangunjaya',
    role: 'owner',
    branchId: 'br-tbn01',
    passwordHash: hashLocalCredential('owner_tbn01', '2209'),
    pinCode: '2209',
    isActive: true
  }
];

const DEFAULT_EXPENSE_CATEGORIES = [
  {
    id: 'exp_finishing',
    name: 'Finishing Produksi',
    group: '1. Finishing & Tools Habis Pakai',
    description: 'Lakban, cutter, lem tembak, double tape, mika jilid, staples, kawat',
    icon: 'fa-scissors',
    color: 'amber'
  },
  {
    id: 'exp_emergency',
    name: 'Kebutuhan Darurat Cetak',
    group: '2. Kebutuhan Darurat Cetak',
    description: 'Kertas eceran darurat, plastik pembungkus, bubble wrap, tali rafia, cleaner',
    icon: 'fa-triangle-exclamation',
    color: 'orange'
  },
  {
    id: 'exp_maintenance',
    name: 'Perawatan Mesin',
    group: '3. Perawatan Mesin & Kebersihan Toko',
    description: 'Alkohol 70%, lap microfiber, cleaner printhead, minyak roller',
    icon: 'fa-wrench',
    color: 'blue'
  },
  {
    id: 'exp_hygiene',
    name: 'Kebersihan & Toko',
    group: '3. Perawatan Mesin & Kebersihan Toko',
    description: 'Sabun cuci tangan, karbol lantai, plastik sampah, baterai remote AC/mouse',
    icon: 'fa-broom',
    color: 'cyan'
  },
  {
    id: 'exp_facility',
    name: 'Peralatan & Tamu',
    group: '4. Operasional, Kurir & Fasilitas Tamu',
    description: 'Air mineral galon toko, tisu pembersih head/tamu, gula kopi',
    icon: 'fa-mug-hot',
    color: 'teal'
  },
  {
    id: 'exp_logistics',
    name: 'Logistik & Kurir',
    group: '4. Operasional, Kurir & Fasilitas Tamu',
    description: 'Bensin operasional kirim pesanan urgent, ongkir GoSend, uang parkir',
    icon: 'fa-motorcycle',
    color: 'purple'
  },
  {
    id: 'exp_overtime',
    name: 'Konsumsi Lembur',
    group: '4. Operasional, Kurir & Fasilitas Tamu',
    description: 'Uang lembur makan ringan saat mengejar deadline cetak malam',
    icon: 'fa-burger',
    color: 'indigo'
  },
  {
    id: 'exp_owner',
    name: 'Tarik Kas Owner',
    group: 'Penarikan Kasir',
    description: 'Penarikan uang tunai laci oleh pemilik / setoran kantor',
    icon: 'fa-hand-holding-dollar',
    color: 'rose'
  }
];

const DEFAULT_INCOME_CATEGORIES = [
  {
    id: 'inc_tunai',
    name: 'Tunai',
    isCash: true,
    description: 'Pemasukan uang tunai langsung laci kasir',
    icon: 'fa-money-bill-wave',
    color: 'emerald'
  },
  {
    id: 'inc_qris',
    name: 'QRIS',
    isCash: false,
    description: 'Pemasukan non-tunai scan QRIS toko',
    icon: 'fa-qrcode',
    color: 'violet'
  },
  {
    id: 'inc_transfer',
    name: 'Transfer',
    isCash: false,
    description: 'Pemasukan non-tunai transfer bank resmi',
    icon: 'fa-building-columns',
    color: 'blue'
  },
  {
    id: 'inc_modal',
    name: 'Modal Kerja Kas',
    isCash: true,
    description: 'Modal awal uang receh kasir di laci kas pada awal buka shift',
    icon: 'fa-vault',
    color: 'sky'
  }
];

const SEED_TRANSACTIONS_20261010 = [];

const DEFAULT_DENOMINATIONS_DATA = {
  k100k: 0,
  k50k: 0,
  k20k: 0,
  k10k: 0,
  k5k: 0,
  k2k: 0,
  k1k: 0,
  c1000: 0,
  c500: 0,
  c200: 0,
  c100: 0,
  c1: 0
};
