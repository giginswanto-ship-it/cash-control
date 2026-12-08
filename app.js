/**
 * ==============================================================================
 * SNAPRINT MULTI-CABANG - BUKU KAS HARIAN TUNAI & FORMULIR KAS KECIL (SOP-FIN-01)
 * Application Controller, Multi-Branch, 1 Super Admin, Multi-User RBAC & Ledger
 * ==============================================================================
 */

function getSystemTodayString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Global Application State
const AppState = {
  currentUser: null, // { id, username, fullName, role, branchId, branchCode, branchName }
  authToken: null,
  users: [],
  branches: [ ...DEFAULT_BRANCHES_SEED ],
  activeBranchId: DEFAULT_BRANCH_ID, // branch id or 'all' (Super Admin only)
  allBranchesSummary: [],

  selectedDate: getSystemTodayString(),
  periodMode: 'day', // 'day' or 'range'
  rangeStartDate: getSystemTodayString(),
  rangeEndDate: getSystemTodayString(),
  shift: 'Shift 1 / Pagi - Sore',
  cashier: 'Aninditha Aisya Puteri',
  supervisor: 'Eki Dwi Saputra',
  pembuatLaporanList: [ ...DEFAULT_PEMBUAT_LAPORAN_LIST ],
  modalAwal: 0,
  
  shopProfile: { ...DEFAULT_SHOP_PROFILE },
  expenseCategories: [ ...DEFAULT_EXPENSE_CATEGORIES ],
  incomeCategories: [ ...DEFAULT_INCOME_CATEGORIES ],
  transactions: [],
  denominations: { ...DEFAULT_DENOMINATIONS_DATA },
  
  filter: {
    keyword: '',
    category: 'all',
    type: 'all', // 'all', 'income', 'expense'
    channel: 'all', // 'all', 'Tunai', 'QRIS', 'Transfer'
    cashOnly: false,
    verified: 'all'
  },

  editingTransactionId: null
};

let bgSyncTimer = null;

// ==============================================================================
// ROLE & BRANCH CONTEXT HELPERS
// ==============================================================================

const API_CONFIG = {
  baseUrl: window.location.protocol.startsWith('http') 
    ? `${window.location.origin}/api` 
    : 'http://localhost:3333/api',
  isOnline: false,
  lastChecked: null,
  dbEngine: 'LocalStorage'
};

function isSuperAdmin() {
  return Boolean(AppState.currentUser && AppState.currentUser.role === 'super_admin');
}

function isSupervisor() {
  return Boolean(AppState.currentUser && AppState.currentUser.role === 'supervisor');
}

function isOwner() {
  return Boolean(AppState.currentUser && AppState.currentUser.role === 'owner');
}

function isManager() {
  return isSuperAdmin() || isSupervisor() || isOwner();
}

function isAllBranchesMode() {
  return isSuperAdmin() && AppState.activeBranchId === 'all';
}

function requireSpecificBranch(actionLabel = 'melakukan aksi ini') {
  if (isAllBranchesMode()) {
    showToast(`Mode Semua Cabang hanya untuk pantauan. Pilih cabang tertentu untuk ${actionLabel}.`, 'warning');
    return false;
  }
  return true;
}

function getActiveBranchObj() {
  if (AppState.activeBranchId === 'all') return null;
  return AppState.branches.find(b => b.id === AppState.activeBranchId) || AppState.branches[0] || null;
}

function getBranchLabelById(branchId) {
  if (!branchId) return 'Pusat';
  const br = AppState.branches.find(b => b.id === branchId);
  return br ? `${br.code} • ${br.name}` : branchId;
}

async function apiFetch(endpoint, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  if (AppState.authToken) {
    headers['Authorization'] = `Bearer ${AppState.authToken}`;
  }

  const resp = await fetch(`${API_CONFIG.baseUrl}${endpoint}`, {
    ...options,
    headers
  });

  const data = await resp.json().catch(() => ({}));
  if (resp.status === 401 && endpoint !== '/auth/login') {
    clearAuthSession();
    showLoginModal('Sesi Anda telah berakhir. Silakan login kembali.');
  }
  return { ok: resp.ok, status: resp.status, data };
}

// ==============================================================================
// SQL CONNECTION & SYNC ENGINE
// ==============================================================================

async function checkSqlStatus(showNotification = false) {
  const badgeEl = document.getElementById('sqlStatusBadge');
  const dotEl = document.getElementById('sqlStatusDot');
  const textEl = document.getElementById('sqlStatusText');
  const settingsBadgeEl = document.getElementById('settingsSqlBadge');
  const loginBadgeEl = document.getElementById('loginSqlBadge');

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2000);
    const resp = await fetch(`${API_CONFIG.baseUrl}/status`, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (resp.ok) {
      const data = await resp.json();
      API_CONFIG.isOnline = true;
      API_CONFIG.dbEngine = 'MariaDB / MySQL';

      if (badgeEl) {
        badgeEl.className = 'flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer shadow-xs bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100';
      }
      if (dotEl) dotEl.className = 'w-2 h-2 rounded-full bg-emerald-500 animate-pulse';
      if (textEl) textEl.textContent = 'MariaDB Terhubung';
      if (settingsBadgeEl) {
        settingsBadgeEl.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800';
        settingsBadgeEl.textContent = '🟢 Terhubung';
      }
      if (loginBadgeEl) {
        loginBadgeEl.className = 'text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
        loginBadgeEl.textContent = '🟢 MariaDB Online';
      }

      if (showNotification) {
        showToast(`Database SQL terhubung (${data.database})! Cabang aktif: ${data.activeBranches || 1} • Transaksi: ${data.totalTransactions}`, 'success');
      }
      return true;
    } else {
      throw new Error(`HTTP ${resp.status}`);
    }
  } catch (err) {
    API_CONFIG.isOnline = false;
    API_CONFIG.dbEngine = 'LocalStorage';

    if (badgeEl) {
      badgeEl.className = 'flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer shadow-xs bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100';
    }
    if (dotEl) dotEl.className = 'w-2 h-2 rounded-full bg-amber-500';
    if (textEl) textEl.textContent = 'Offline (Local)';
    if (settingsBadgeEl) {
      settingsBadgeEl.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800';
      settingsBadgeEl.textContent = '🟡 Offline';
    }
    if (loginBadgeEl) {
      loginBadgeEl.className = 'text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40';
      loginBadgeEl.textContent = '🟡 Mode Offline';
    }

    if (showNotification) {
      showToast('Server SQL offline. Aplikasi menggunakan penyimpanan lokal (LocalStorage).', 'warning');
    }
    return false;
  }
}

async function loadDenominationsFromSql(dateStr) {
  if (!API_CONFIG.isOnline || !AppState.authToken) return;
  try {
    const brParam = encodeURIComponent(AppState.activeBranchId || DEFAULT_BRANCH_ID);
    const res = await apiFetch(`/denominations/${encodeURIComponent(dateStr)}?branchId=${brParam}`);
    if (res.ok && res.data && res.data.data) {
      AppState.denominations = { ...DEFAULT_DENOMINATIONS_DATA, ...res.data.data };
    } else {
      AppState.denominations = { ...DEFAULT_DENOMINATIONS_DATA };
    }
    localStorage.setItem(STORAGE_KEYS.DENOMINATIONS, JSON.stringify(AppState.denominations));
  } catch (e) {
    console.warn('Gagal memuat denominasi dari SQL:', e);
  }
}

async function loadDataFromSql() {
  if (!API_CONFIG.isOnline || !AppState.authToken) return false;
  try {
    const brRes = await apiFetch('/branches');
    if (brRes.ok && Array.isArray(brRes.data.data)) {
      AppState.branches = brRes.data.data;
      saveLocalBranchesStore(AppState.branches);

      if (isSuperAdmin()) {
        const validIds = new Set(AppState.branches.map(b => b.id));
        if (AppState.activeBranchId !== 'all' && !validIds.has(AppState.activeBranchId)) {
          const firstActive = AppState.branches.find(b => b.isActive) || AppState.branches[0];
          AppState.activeBranchId = firstActive ? firstActive.id : 'all';
        }
      } else if (AppState.currentUser && AppState.currentUser.branchId) {
        AppState.activeBranchId = AppState.currentUser.branchId;
      }
    }

    const brParam = encodeURIComponent(AppState.activeBranchId || DEFAULT_BRANCH_ID);
    const reqs = [
      apiFetch(`/transactions?branchId=${brParam}`),
      apiFetch(`/settings?branchId=${brParam}`),
      apiFetch(`/users?branchId=${brParam}`)
    ];

    if (isAllBranchesMode()) {
      const periodQuery = AppState.periodMode === 'day'
        ? `date=${encodeURIComponent(AppState.selectedDate)}`
        : `start=${encodeURIComponent(AppState.rangeStartDate)}&end=${encodeURIComponent(AppState.rangeEndDate)}`;
      reqs.push(apiFetch(`/branches/summary?${periodQuery}`));
    }

    const [txRes, setRes, usrRes, sumRes] = await Promise.all(reqs);

    if (txRes.ok && Array.isArray(txRes.data.data)) {
      AppState.transactions = txRes.data.data;
      saveTransactionsToStorage();
    }

    if (setRes.ok && setRes.data && setRes.data.data && setRes.data.data.shopProfile) {
      AppState.shopProfile = { ...DEFAULT_SHOP_PROFILE, ...setRes.data.data.shopProfile };
      AppState.supervisor = AppState.shopProfile.supervisorName || 'Supervisor';
      AppState.shift = AppState.shopProfile.shiftName || 'Shift 1 / Pagi - Sore';
      AppState.modalAwal = Number(AppState.shopProfile.defaultModalAwal) || 0;
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(AppState.shopProfile));
    }

    if (usrRes.ok && Array.isArray(usrRes.data.data)) {
      AppState.users = usrRes.data.data;
      populatePembuatLaporanDropdowns();
    }

    if (sumRes && sumRes.ok && Array.isArray(sumRes.data.data)) {
      AppState.allBranchesSummary = sumRes.data.data;
    } else {
      AppState.allBranchesSummary = [];
    }

    await loadDenominationsFromSql(AppState.selectedDate);
    populateBranchDropdowns();
    renderAll();
    return true;
  } catch (e) {
    console.warn('Gagal memuat data dari SQL:', e);
  }
  return false;
}

async function refreshFromSql(showNotif = false) {
  if (!AppState.currentUser) return;
  const online = await checkSqlStatus(false);
  if (online) {
    const ok = await loadDataFromSql();
    if (ok && showNotif) {
      showToast('Data terbaru berhasil dimuat dari MariaDB.', 'success');
    }
  } else if (showNotif) {
    showToast('Server SQL offline, menampilkan data lokal.', 'warning');
  }
}

function startBackgroundSync() {
  stopBackgroundSync();
  bgSyncTimer = setInterval(() => {
    if (!API_CONFIG.isOnline || !AppState.currentUser || !AppState.authToken) return;
    const openModalExists = document.querySelector('.modal-overlay:not(.hidden)') !== null;
    const loginOpen = !document.getElementById('authLoginModal').classList.contains('hidden');
    if (openModalExists || loginOpen) return;
    loadDataFromSql();
  }, 15000);
}

function stopBackgroundSync() {
  if (bgSyncTimer) {
    clearInterval(bgSyncTimer);
    bgSyncTimer = null;
  }
}

async function syncLocalToSql() {
  if (!isManager()) {
    showToast('Hanya Supervisor / Super Admin yang dapat menyinkronkan database.', 'warning');
    return;
  }
  if (!requireSpecificBranch('sinkronisasi data lokal')) return;

  showToast('Memulai sinkronisasi data ke MariaDB...', 'info');
  try {
    const res = await apiFetch('/sync-from-local', {
      method: 'POST',
      body: JSON.stringify({
        branchId: AppState.activeBranchId,
        transactions: AppState.transactions,
        settings: AppState.shopProfile,
        denominations: AppState.denominations,
        denominationDate: AppState.selectedDate
      })
    });

    if (res.ok) {
      showToast(res.data.message || 'Sinkronisasi ke MariaDB berhasil!', 'success');
      await checkSqlStatus();
      await loadDataFromSql();
    } else {
      showToast('Gagal sinkronisasi: ' + (res.data.message || 'Error server'), 'error');
    }
  } catch (err) {
    showToast('Gagal menghubungi server SQL: ' + err.message, 'error');
  }
}

async function initApp() {
  loadDataFromStorage();
  
  const dateInput = document.getElementById('filterDateInput');
  if (dateInput) dateInput.value = AppState.selectedDate;

  const rangeStart = document.getElementById('rangeStartDateInput');
  const rangeEnd = document.getElementById('rangeEndDateInput');
  if (rangeStart && rangeEnd) {
    rangeStart.value = AppState.rangeStartDate;
    rangeEnd.value = AppState.rangeEndDate;
  }

  populateCategoryDropdowns();
  populatePembuatLaporanDropdowns();
  populateBranchDropdowns();
  renderAll();

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && AppState.currentUser) {
      closeAllModals();
    }
  });

  await checkSqlStatus(false);
  await restoreAuthSession();

  console.log('✅ SNAPRINT MULTI-CABANG - Sistem Kasir & 1 Super Admin Siap Digunakan!');
}

function loadLocalBranchesStore() {
  let branches = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.BRANCHES);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) branches = parsed;
    }
  } catch (e) {}
  if (!branches) {
    branches = [ ...DEFAULT_BRANCHES_SEED ];
    localStorage.setItem(STORAGE_KEYS.BRANCHES, JSON.stringify(branches));
  }
  // Pastikan cabang TBN01 (SNAPRINT MANGUNJAYA) tersedia sekali saat migrasi lokal
  if (!localStorage.getItem('snaprint_seed_tbn01_branch_v1')) {
    const hasTbn = branches.some(b =>
      String(b.code || '').toUpperCase() === 'TBN01' ||
      String(b.name || '').toLowerCase().includes('mangunjaya')
    );
    if (!hasTbn) {
      branches.push({ ...DEFAULT_BRANCHES_SEED[1] });
      localStorage.setItem(STORAGE_KEYS.BRANCHES, JSON.stringify(branches));
    }
    localStorage.setItem('snaprint_seed_tbn01_branch_v1', '1');
  }
  return branches;
}

function saveLocalBranchesStore(branchesList) {
  localStorage.setItem(STORAGE_KEYS.BRANCHES, JSON.stringify(branchesList));
}

function loadLocalUsersStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.USERS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        let migrated = false;
        // Pastikan akun super_admin tunggal selalu tersedia di seed lokal
        if (!parsed.some(u => u.role === 'super_admin')) {
          parsed.unshift({ ...DEFAULT_USERS_SEED[0] });
          migrated = true;
        }
        // Pastikan user cabang lama yang belum memiliki branchId diarahkan ke cabang default
        const branches = loadLocalBranchesStore();
        const fallbackBranchId = (branches[0] && branches[0].id) ? branches[0].id : DEFAULT_BRANCH_ID;
        parsed.forEach(u => {
          if (u.role !== 'super_admin' && !u.branchId) {
            u.branchId = fallbackBranchId;
            migrated = true;
          }
        });
        // Seed satu kali akun Owner Cabang untuk Snaprint Mangunjaya (TBN01)
        if (!localStorage.getItem('snaprint_seed_tbn01_owner_v1')) {
          const tbnBranch = branches.find(b =>
            String(b.code || '').toUpperCase() === 'TBN01' ||
            String(b.name || '').toLowerCase().includes('mangunjaya')
          );
          if (tbnBranch && !parsed.some(u => u.branchId === tbnBranch.id && u.role === 'owner')) {
            const ownerSeed = DEFAULT_USERS_SEED.find(u => u.role === 'owner');
            if (ownerSeed && !parsed.some(u => u.username.toLowerCase() === ownerSeed.username)) {
              parsed.push({ ...ownerSeed, branchId: tbnBranch.id });
              migrated = true;
            }
          }
          localStorage.setItem('snaprint_seed_tbn01_owner_v1', '1');
        }
        if (migrated) {
          localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(parsed));
        }
        return parsed;
      }
    }
  } catch (e) {}
  localStorage.setItem('snaprint_seed_tbn01_branch_v1', '1');
  localStorage.setItem('snaprint_seed_tbn01_owner_v1', '1');
  localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(DEFAULT_USERS_SEED));
  return [ ...DEFAULT_USERS_SEED ];
}

function saveLocalUsersStore(usersList) {
  localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(usersList));
}

function loadDataFromStorage() {
  try {
    ['snaprint_transactions_v2026', 'snaprint_transactions_live_clean', 'snaprint_cash_denominations_v2026'].forEach(k => {
      try { localStorage.removeItem(k); } catch (e) {}
    });

    AppState.branches = loadLocalBranchesStore();
    AppState.users = loadLocalUsersStore();

    const storedTx = localStorage.getItem(STORAGE_KEYS.TRANSACTIONS);
    if (storedTx) {
      AppState.transactions = JSON.parse(storedTx).map(t => ({
        ...t,
        branchId: t.branchId || DEFAULT_BRANCH_ID
      }));
    } else {
      AppState.transactions = [];
      saveTransactionsToStorage();
    }

    const storedSettings = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (storedSettings) {
      const parsedSettings = JSON.parse(storedSettings);
      AppState.shopProfile = { ...AppState.shopProfile, ...parsedSettings };
      if (parsedSettings.defaultModalAwal !== undefined) AppState.modalAwal = Number(parsedSettings.defaultModalAwal);
      if (parsedSettings.supervisorName) AppState.supervisor = parsedSettings.supervisorName;
      if (parsedSettings.cashierName) AppState.cashier = parsedSettings.cashierName;
    }

    // Migrasi satu kali (mode offline/localStorage): nolkan saldo awal 04/10/2026 & defaultModalAwal untuk semua cabang aktif
    if (!localStorage.getItem('snaprint_migrate_zero_modal_20261004_v1')) {
      const activeBranches = AppState.branches.filter(b => b.isActive !== false);
      activeBranches.forEach(br => {
        br.defaultModalAwal = 0;
        AppState.transactions = AppState.transactions.filter(tx => !(
          (tx.branchId || DEFAULT_BRANCH_ID) === br.id &&
          tx.date === '2026-10-04' &&
          tx.isModal
        ));
        AppState.transactions.unshift({
          id: `tx-modal-zero-20261004-${br.id}`,
          branchId: br.id,
          branchCode: br.code || null,
          branchName: br.name || null,
          time: '08:00',
          date: '2026-10-04',
          receiptNo: 'MODAL-01',
          description: 'Penyesuaian Modal Awal Manual (Rp 0)',
          category: 'Modal Kerja Kas',
          channel: 'Tunai',
          type: 'income',
          isCash: true,
          isModal: true,
          amountIn: 0,
          amountOut: 0,
          verified: true,
          verifiedBy: 'Super Admin Pusat',
          shift: br.shiftName || 'Shift 1 / Pagi - Sore',
          cashier: 'System',
          createdById: 'usr-superadmin',
          createdByName: 'Super Admin Pusat'
        });
      });
      saveLocalBranchesStore(AppState.branches);
      AppState.modalAwal = 0;
      AppState.shopProfile.defaultModalAwal = 0;
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(AppState.shopProfile));
      saveTransactionsToStorage();
      localStorage.setItem('snaprint_migrate_zero_modal_20261004_v1', '1');
    }

    // Migrasi satu kali (mode offline/localStorage): putus carryover saldo lama dari <= 04/10/2026 agar Saldo Modal Kas Awal berikutnya = Rp 0
    if (!localStorage.getItem('snaprint_migrate_reset_after_20261004_v1')) {
      const activeBranches = AppState.branches.filter(b => b.isActive !== false);
      activeBranches.forEach(br => {
        br.defaultModalAwal = 0;
        const hasPrior = AppState.transactions.some(tx =>
          (tx.branchId || DEFAULT_BRANCH_ID) === br.id && tx.date && tx.date <= '2026-10-04'
        );
        if (hasPrior) {
          AppState.transactions = AppState.transactions.filter(tx => !(
            (tx.branchId || DEFAULT_BRANCH_ID) === br.id &&
            tx.date === '2026-10-05' &&
            tx.isModal
          ));
          AppState.transactions.unshift({
            id: `tx-modal-zero-20261005-${br.id}`,
            branchId: br.id,
            branchCode: br.code || null,
            branchName: br.name || null,
            time: '08:00',
            date: '2026-10-05',
            receiptNo: 'MODAL-01',
            description: 'Reset Saldo Modal Kas Awal (Rp 0)',
            category: 'Modal Kerja Kas',
            channel: 'Tunai',
            type: 'income',
            isCash: true,
            isModal: true,
            amountIn: 0,
            amountOut: 0,
            verified: true,
            verifiedBy: 'Super Admin Pusat',
            shift: br.shiftName || 'Shift 1 / Pagi - Sore',
            cashier: 'System',
            createdById: 'usr-superadmin',
            createdByName: 'Super Admin Pusat'
          });
        }
      });
      saveLocalBranchesStore(AppState.branches);
      AppState.modalAwal = 0;
      AppState.shopProfile.defaultModalAwal = 0;
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(AppState.shopProfile));
      saveTransactionsToStorage();
      localStorage.setItem('snaprint_migrate_reset_after_20261004_v1', '1');
    }

    const storedDenom = localStorage.getItem(STORAGE_KEYS.DENOMINATIONS);
    if (storedDenom) {
      AppState.denominations = { ...DEFAULT_DENOMINATIONS_DATA, ...JSON.parse(storedDenom) };
    } else {
      AppState.denominations = { ...DEFAULT_DENOMINATIONS_DATA };
    }

    const storedCat = localStorage.getItem(STORAGE_KEYS.CATEGORIES);
    if (storedCat) {
      const parsedCat = JSON.parse(storedCat);
      if (parsedCat.expense) AppState.expenseCategories = parsedCat.expense;
      if (parsedCat.income) AppState.incomeCategories = parsedCat.income;
    }

    // Migrasi satu kali daftar kategori Kas Kecil ke daftar terbaru
    if (!localStorage.getItem('snaprint_migrate_exp_categories_v2')) {
      AppState.expenseCategories = [ ...DEFAULT_EXPENSE_CATEGORIES ];
      saveCategoriesToStorage();
      localStorage.setItem('snaprint_migrate_exp_categories_v2', '1');
    }
  } catch (err) {
    console.error('Error loading data from localStorage:', err);
    AppState.transactions = [];
  }
}

function saveTransactionsToStorage() {
  localStorage.setItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify(AppState.transactions));
}

function saveSettingsToStorage() {
  localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(AppState.shopProfile));
  if (API_CONFIG.isOnline && isManager() && !isAllBranchesMode()) {
    apiFetch('/settings', {
      method: 'POST',
      body: JSON.stringify({
        branchId: AppState.activeBranchId,
        shopProfile: AppState.shopProfile
      })
    }).catch(e => console.warn('Gagal simpan settings ke SQL:', e));
  }
}

function saveDenominationsToStorage() {
  localStorage.setItem(STORAGE_KEYS.DENOMINATIONS, JSON.stringify(AppState.denominations));
  if (API_CONFIG.isOnline && AppState.authToken && !isAllBranchesMode()) {
    const summary = calculateCashSummary();
    apiFetch('/denominations', {
      method: 'POST',
      body: JSON.stringify({
        branchId: AppState.activeBranchId,
        date: AppState.selectedDate,
        counts: AppState.denominations,
        total: summary.totalFisikUangLaci
      })
    }).catch(e => console.warn('Gagal simpan denominasi ke SQL:', e));
  }
}

function saveCategoriesToStorage() {
  localStorage.setItem(STORAGE_KEYS.CATEGORIES, JSON.stringify({
    expense: AppState.expenseCategories,
    income: AppState.incomeCategories
  }));
}

// ==============================================================================
// MULTI-CABANG SWITCHER & SUPER ADMIN OVERVIEW
// ==============================================================================

function populateBranchDropdowns() {
  const headerSwitcher = document.getElementById('headerBranchSwitcher');
  if (headerSwitcher) {
    const options = [
      `<option value="all">🌐 Semua Cabang (Rekap Gabungan)</option>`,
      ...AppState.branches.map(b => {
        const tag = b.isActive === false ? ' (Nonaktif)' : '';
        return `<option value="${escapeHtml(b.id)}">${escapeHtml(b.code)} • ${escapeHtml(b.name)}${tag}</option>`;
      })
    ];
    headerSwitcher.innerHTML = options.join('');
    headerSwitcher.value = AppState.activeBranchId;
  }

  const branchBadgeText = document.getElementById('headerBranchBadgeText');
  if (branchBadgeText) {
    if (isAllBranchesMode()) {
      branchBadgeText.textContent = 'SEMUA CABANG';
    } else {
      const br = getActiveBranchObj();
      branchBadgeText.textContent = br ? `${br.code} • ${br.name}` : AppState.shopProfile.name;
    }
  }

  const umBranchSelect = document.getElementById('umBranchSelect');
  if (umBranchSelect) {
    umBranchSelect.innerHTML = AppState.branches.map(b =>
      `<option value="${escapeHtml(b.id)}">${escapeHtml(b.code)} • ${escapeHtml(b.name)}</option>`
    ).join('');
    if (!isAllBranchesMode() && AppState.activeBranchId) {
      umBranchSelect.value = AppState.activeBranchId;
    }
  }
}

async function handleBranchSwitch(nextBranchId) {
  if (!isSuperAdmin()) return;
  AppState.activeBranchId = nextBranchId || DEFAULT_BRANCH_ID;
  try {
    localStorage.setItem('snaprint_active_branch_v1', AppState.activeBranchId);
  } catch (e) {}

  if (API_CONFIG.isOnline) {
    await loadDataFromSql();
  } else {
    syncOfflineProfileFromBranch();
    populateBranchDropdowns();
    renderAll();
  }

  const label = nextBranchId === 'all' ? 'Semua Cabang (Rekap Gabungan)' : getBranchLabelById(nextBranchId);
  showToast(`Tampilan beralih ke: ${label}`, 'info');
}

function syncOfflineProfileFromBranch() {
  if (isAllBranchesMode()) {
    AppState.shopProfile = {
      ...DEFAULT_SHOP_PROFILE,
      id: 'all',
      code: 'ALL',
      name: 'SEMUA CABANG (REKAP PUSAT)',
      address: 'Konsolidasi Multi-Cabang Snaprint',
      supervisorName: getActiveOperatorName()
    };
    AppState.supervisor = AppState.shopProfile.supervisorName;
    AppState.modalAwal = 0;
    return;
  }
  const br = getActiveBranchObj();
  if (br) {
    AppState.shopProfile = { ...AppState.shopProfile, ...br };
    AppState.supervisor = br.supervisorName || 'Supervisor';
    AppState.shift = br.shiftName || 'Shift 1 / Pagi - Sore';
    AppState.modalAwal = Number(br.defaultModalAwal) || 0;
  }
}

function computeLocalBranchesSummary() {
  return AppState.branches.map(b => {
    const bTx = AppState.transactions.filter(tx => {
      if ((tx.branchId || DEFAULT_BRANCH_ID) !== b.id) return false;
      if (AppState.periodMode === 'day') return tx.date === AppState.selectedDate;
      return tx.date >= AppState.rangeStartDate && tx.date <= AppState.rangeEndDate;
    });

    const modalInfo = resolveModalAwalForPeriod(
      AppState.transactions,
      b.id,
      AppState.periodMode,
      AppState.selectedDate,
      AppState.rangeStartDate,
      AppState.rangeEndDate,
      Number(b.defaultModalAwal || 0)
    );
    const modalAwal = modalInfo.amount;

    let tunai = 0, qris = 0, transfer = 0, kasKecil = 0, penarikanOwner = 0, unverifiedCount = 0;
    bTx.forEach(t => {
      if (!t.verified) unverifiedCount++;
      if (t.type === 'income' && !t.isModal) {
        const ch = getTransactionChannel(t);
        const val = Number(t.amountIn || 0);
        if (ch === 'QRIS') qris += val;
        else if (ch === 'Transfer') transfer += val;
        else tunai += val;
      } else if (t.type === 'expense' && t.isCash) {
        const outVal = Number(t.amountOut || 0);
        if (isOwnerWithdrawalTransaction(t)) penarikanOwner += outVal;
        else kasKecil += outVal;
      }
    });

    const totalOmset = tunai + qris + transfer;
    const saldoLaci = modalAwal + tunai - kasKecil - penarikanOwner;
    return {
      branchId: b.id,
      code: b.code,
      name: b.name,
      isActive: b.isActive !== false,
      modalAwal,
      tunai,
      qris,
      transfer,
      totalOmset,
      kasKecil,
      penarikanOwner,
      saldoLaci,
      fisikLaci: 0,
      selisih: -saldoLaci,
      txCount: bTx.length,
      unverifiedCount
    };
  });
}

function renderAllBranchesOverview() {
  const banner = document.getElementById('allBranchesBanner');
  const section = document.getElementById('allBranchesOverviewSection');
  const tbody = document.getElementById('allBranchesSummaryBody');
  const badge = document.getElementById('allBranchesCountBadge');

  if (!isAllBranchesMode()) {
    if (banner) banner.classList.add('hidden');
    if (section) section.classList.add('hidden');
    return;
  }

  if (banner) banner.classList.remove('hidden');
  if (section) section.classList.remove('hidden');

  const rows = (API_CONFIG.isOnline && AppState.allBranchesSummary.length > 0)
    ? AppState.allBranchesSummary
    : computeLocalBranchesSummary();

  if (badge) badge.textContent = `${rows.length} Cabang`;
  if (!tbody) return;

  tbody.innerHTML = rows.map(r => `
    <tr class="hover:bg-slate-50 transition">
      <td class="py-3 px-3">
        <div class="flex items-center space-x-2">
          <span class="px-2 py-0.5 rounded bg-slate-900 text-white font-mono text-[10px] font-black">${escapeHtml(r.code)}</span>
          <div>
            <div class="font-bold text-slate-900 text-xs">${escapeHtml(r.name)}</div>
            <div class="text-[10px] text-slate-400">${r.txCount} mutasi ${r.isActive ? '' : '• Nonaktif'}</div>
          </div>
        </div>
      </td>
      <td class="py-3 px-3 text-right font-mono-num text-xs text-slate-700">${formatRupiah(r.modalAwal)}</td>
      <td class="py-3 px-3 text-right font-mono-num text-xs font-bold text-emerald-700">${formatRupiah(r.tunai)}</td>
      <td class="py-3 px-3 text-right font-mono-num text-xs font-bold text-violet-700">${formatRupiah(r.qris)}</td>
      <td class="py-3 px-3 text-right font-mono-num text-xs font-bold text-blue-700">${formatRupiah(r.transfer)}</td>
      <td class="py-3 px-3 text-right font-mono-num text-xs font-black text-slate-900">${formatRupiah(r.totalOmset)}</td>
      <td class="py-3 px-3 text-right font-mono-num text-xs font-bold text-rose-600">
        <div>${formatRupiah(r.kasKecil)}</div>
        ${Number(r.penarikanOwner || 0) > 0 ? `<div class="text-[10px] font-bold text-amber-700 mt-0.5">Owner: ${formatRupiah(r.penarikanOwner)}</div>` : ''}
      </td>
      <td class="py-3 px-3 text-right font-mono-num text-xs font-black text-emerald-800 bg-slate-50">${formatRupiah(r.saldoLaci)}</td>
      <td class="py-3 px-3 text-right font-mono-num text-xs text-slate-700">${formatRupiah(r.fisikLaci)}</td>
      <td class="py-3 px-3 text-center">
        ${r.unverifiedCount > 0
          ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">${r.unverifiedCount} Pending</span>`
          : `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700">✓ Lengkap</span>`}
      </td>
      <td class="py-3 px-3 text-center">
        <button onclick="handleBranchSwitch('${escapeHtml(r.branchId)}')" class="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[11px] font-bold transition">
          Buka
        </button>
      </td>
    </tr>
  `).join('');
}

// ==============================================================================
// MULTI-USER AUTHENTICATION & ROLE-BASED ACCESS CONTROL (RBAC)
// ==============================================================================

async function restoreAuthSession() {
  let savedSession = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SESSION);
    if (raw) savedSession = JSON.parse(raw);
  } catch (e) {}

  if (API_CONFIG.isOnline) {
    if (savedSession && savedSession.token && savedSession.mode === 'sql') {
      AppState.authToken = savedSession.token;
      try {
        const res = await apiFetch('/auth/me');
        if (res.ok && res.data && res.data.user) {
          applyAuthenticatedUser(res.data.user, savedSession.token, 'sql');
          await loadDataFromSql();
          startBackgroundSync();
          return;
        }
      } catch (e) {}
    }
    clearAuthSession();
    showLoginModal();
    return;
  }

  // Mode Offline (LocalStorage)
  if (savedSession && savedSession.user && savedSession.mode === 'offline') {
    const localUsers = loadLocalUsersStore();
    const matched = localUsers.find(u => u.id === savedSession.user.id && u.isActive !== false);
    if (matched) {
      applyAuthenticatedUser({
        id: matched.id,
        username: matched.username,
        fullName: matched.fullName,
        role: matched.role,
        branchId: matched.branchId || null,
        branchCode: matched.branchCode || null,
        branchName: matched.branchName || null
      }, 'offline-token', 'offline');
      syncOfflineProfileFromBranch();
      populateBranchDropdowns();
      renderAll();
      return;
    }
  }

  clearAuthSession();
  showLoginModal();
}

function applyAuthenticatedUser(user, token, mode) {
  AppState.currentUser = user;
  AppState.authToken = token;
  AppState.cashier = user.fullName;

  if (user.role === 'super_admin') {
    let savedBranch = null;
    try { savedBranch = localStorage.getItem('snaprint_active_branch_v1'); } catch (e) {}
    if (savedBranch && (savedBranch === 'all' || AppState.branches.some(b => b.id === savedBranch))) {
      AppState.activeBranchId = savedBranch;
    } else {
      const firstActive = AppState.branches.find(b => b.isActive !== false) || AppState.branches[0];
      if (!AppState.activeBranchId || (AppState.activeBranchId !== 'all' && !AppState.branches.some(b => b.id === AppState.activeBranchId))) {
        AppState.activeBranchId = firstActive ? firstActive.id : DEFAULT_BRANCH_ID;
      }
    }
  } else {
    AppState.activeBranchId = user.branchId || DEFAULT_BRANCH_ID;
  }

  localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify({ token, user, mode }));

  hideLoginModal();
  applyRolePermissions();
  populateBranchDropdowns();
  renderHeaderMetadata();
}

function clearAuthSession() {
  AppState.currentUser = null;
  AppState.authToken = null;
  AppState.allBranchesSummary = [];
  stopBackgroundSync();
  localStorage.removeItem(STORAGE_KEYS.SESSION);
  applyRolePermissions();
  renderHeaderMetadata();
}

function showLoginModal(errorMsg = '') {
  const modal = document.getElementById('authLoginModal');
  if (!modal) return;
  const errEl = document.getElementById('loginErrorMsg');
  if (errEl) {
    if (errorMsg) {
      errEl.textContent = errorMsg;
      errEl.classList.remove('hidden');
    } else {
      errEl.classList.add('hidden');
    }
  }
  const passEl = document.getElementById('loginPasswordInput');
  if (passEl) passEl.value = '';
  modal.classList.remove('hidden');
  document.body.classList.add('overflow-hidden');
  setTimeout(() => {
    const userEl = document.getElementById('loginUsernameInput');
    if (userEl) userEl.focus();
  }, 50);
}

function hideLoginModal() {
  const modal = document.getElementById('authLoginModal');
  if (modal) modal.classList.add('hidden');
  document.body.classList.remove('overflow-hidden');
}

function togglePasswordField(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const isPass = input.type === 'password';
  input.type = isPass ? 'text' : 'password';
  if (btn) {
    btn.innerHTML = isPass ? '<i class="fa-regular fa-eye-slash"></i>' : '<i class="fa-regular fa-eye"></i>';
  }
}

async function handleLoginSubmit(event) {
  event.preventDefault();
  const username = document.getElementById('loginUsernameInput').value.trim().toLowerCase();
  const password = document.getElementById('loginPasswordInput').value;
  const errEl = document.getElementById('loginErrorMsg');
  const submitBtn = document.getElementById('loginSubmitBtn');

  errEl.classList.add('hidden');
  submitBtn.disabled = true;

  try {
    const isSqlOnline = await checkSqlStatus(false);

    if (isSqlOnline) {
      const res = await fetch(`${API_CONFIG.baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.success) {
        errEl.textContent = data.message || 'Login gagal. Periksa username & password.';
        errEl.classList.remove('hidden');
        return;
      }

      applyAuthenticatedUser(data.user, data.token, 'sql');
      await loadDataFromSql();
      startBackgroundSync();
      const roleLabel = data.user.role === 'super_admin'
        ? 'Super Admin'
        : data.user.role === 'owner'
          ? 'Owner Cabang'
          : data.user.role === 'supervisor'
            ? 'Supervisor'
            : 'Kasir';
      showToast(`Selamat datang, ${data.user.fullName} (${roleLabel})!`, 'success');
    } else {
      const users = loadLocalUsersStore();
      const matched = users.find(u => u.username.toLowerCase() === username);
      const expectedHash = hashLocalCredential(username, password);

      if (!matched || matched.passwordHash !== expectedHash) {
        errEl.textContent = 'Username atau password salah (Mode Offline).';
        errEl.classList.remove('hidden');
        return;
      }
      if (matched.isActive === false) {
        errEl.textContent = 'Akun ini sedang dinonaktifkan.';
        errEl.classList.remove('hidden');
        return;
      }

      const br = matched.branchId ? AppState.branches.find(b => b.id === matched.branchId) : null;
      if (matched.role !== 'super_admin' && br && br.isActive === false) {
        errEl.textContent = 'Cabang untuk akun ini sedang dinonaktifkan.';
        errEl.classList.remove('hidden');
        return;
      }

      const safeUser = {
        id: matched.id,
        username: matched.username,
        fullName: matched.fullName,
        role: matched.role,
        branchId: matched.branchId || null,
        branchCode: br ? br.code : null,
        branchName: br ? br.name : null
      };
      applyAuthenticatedUser(safeUser, 'offline-token', 'offline');
      syncOfflineProfileFromBranch();
      populateBranchDropdowns();
      renderAll();
      showToast(`Login Offline berhasil: ${safeUser.fullName}`, 'success');
    }
  } catch (err) {
    errEl.textContent = 'Terjadi kesalahan saat login: ' + err.message;
    errEl.classList.remove('hidden');
  } finally {
    submitBtn.disabled = false;
  }
}

async function handleLogout() {
  if (API_CONFIG.isOnline && AppState.authToken) {
    apiFetch('/auth/logout', { method: 'POST' }).catch(() => {});
  }
  closeAllModals();
  clearAuthSession();
  showLoginModal();
  showToast('Anda telah keluar dari sesi.', 'info');
}

function applyRolePermissions() {
  const sa = isSuperAdmin();
  const mgr = isManager();

  document.querySelectorAll('[data-super-admin-only="true"]').forEach(el => {
    if (sa) el.classList.remove('hidden');
    else el.classList.add('hidden');
  });

  document.querySelectorAll('[data-manager-only="true"]').forEach(el => {
    if (mgr) el.classList.remove('hidden');
    else el.classList.add('hidden');
  });

  const staticBranchBadge = document.getElementById('headerBranchBadge');
  if (staticBranchBadge) {
    if (sa) staticBranchBadge.classList.add('hidden');
    else staticBranchBadge.classList.remove('hidden');
  }

  const btnSopDirect = document.getElementById('btnSopDirectApprove');
  if (btnSopDirect) {
    if (mgr) btnSopDirect.classList.remove('hidden');
    else btnSopDirect.classList.add('hidden');
  }
}

// Change Password
function openChangePasswordModal() {
  if (!AppState.currentUser) return;
  document.getElementById('cpCurrentPassword').value = '';
  document.getElementById('cpNewPassword').value = '';
  document.getElementById('cpConfirmPassword').value = '';
  document.getElementById('cpNewPin').value = '';

  const pinGroup = document.getElementById('cpPinGroup');
  if (pinGroup) {
    if (isManager()) pinGroup.classList.remove('hidden');
    else pinGroup.classList.add('hidden');
  }
  openModal('changePasswordModal');
}

async function handleChangePasswordSubmit(event) {
  event.preventDefault();
  const currentPassword = document.getElementById('cpCurrentPassword').value;
  const newPassword = document.getElementById('cpNewPassword').value;
  const confirmPassword = document.getElementById('cpConfirmPassword').value;
  const newPin = document.getElementById('cpNewPin').value.trim();

  if (newPassword !== confirmPassword) {
    showToast('Konfirmasi password baru tidak sama!', 'warning');
    return;
  }
  if (newPassword.length < 4) {
    showToast('Password baru minimal 4 karakter.', 'warning');
    return;
  }

  if (API_CONFIG.isOnline) {
    const payload = { currentPassword, newPassword };
    if (isManager() && newPin) payload.newPin = newPin;
    const res = await apiFetch('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      showToast(res.data.message || 'Gagal mengganti password.', 'error');
      return;
    }
    closeModal('changePasswordModal');
    showToast('Password berhasil diperbarui di MariaDB!', 'success');
  } else {
    const users = loadLocalUsersStore();
    const idx = users.findIndex(u => u.id === AppState.currentUser.id);
    if (idx === -1 || users[idx].passwordHash !== hashLocalCredential(users[idx].username, currentPassword)) {
      showToast('Password saat ini tidak cocok.', 'error');
      return;
    }
    users[idx].passwordHash = hashLocalCredential(users[idx].username, newPassword);
    if (isManager() && newPin) users[idx].pinCode = newPin;
    saveLocalUsersStore(users);
    AppState.users = users;
    closeModal('changePasswordModal');
    showToast('Password berhasil diperbarui (Offline)!', 'success');
  }
}

// ==============================================================================
// BRANCH MANAGEMENT (SUPER ADMIN ONLY)
// ==============================================================================

async function openBranchManagementModal() {
  if (!isSuperAdmin()) {
    showToast('Akses ditolak: manajemen cabang khusus Super Admin.', 'warning');
    return;
  }
  resetBranchManagementForm();
  if (API_CONFIG.isOnline) {
    const res = await apiFetch('/branches');
    if (res.ok && Array.isArray(res.data.data)) {
      AppState.branches = res.data.data;
    }
  } else {
    AppState.branches = loadLocalBranchesStore();
  }
  renderBranchesTable();
  openModal('branchManagementModal');
}

function resetBranchManagementForm() {
  document.getElementById('bmEditBranchId').value = '';
  const codeEl = document.getElementById('bmCode');
  codeEl.value = '';
  codeEl.disabled = false;
  document.getElementById('bmName').value = '';
  document.getElementById('bmAddress').value = '';
  document.getElementById('bmPhone').value = '';
  document.getElementById('bmSupervisorName').value = 'Supervisor Cabang';
  document.getElementById('bmDefaultModalAwal').value = 0;
  document.getElementById('bmPettyCashLimit').value = 250000;
  document.getElementById('bmSupervisorPin').value = '2209';
  document.getElementById('bmFormTitle').textContent = 'Tambah Cabang Baru';
  document.getElementById('bmSubmitBtn').textContent = '+ Simpan Cabang';
  document.getElementById('bmCancelEditBtn').classList.add('hidden');
  const formCard = document.getElementById('bmFormCard');
  if (formCard) formCard.className = 'p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 transition-colors';
}

function renderBranchesTable() {
  const tbody = document.getElementById('bmBranchesTableBody');
  if (!tbody) return;

  tbody.innerHTML = AppState.branches.map(b => {
    const active = b.isActive !== false;
    const statusBadge = active
      ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">Aktif</span>'
      : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 border border-slate-200">Nonaktif</span>';

    return `
      <tr class="hover:bg-slate-50">
        <td class="py-2.5 px-3 font-mono font-black text-slate-900">${escapeHtml(b.code)}</td>
        <td class="py-2.5 px-3">
          <div class="font-bold text-slate-900">${escapeHtml(b.name)}</div>
          <div class="text-[10px] text-slate-400">${escapeHtml(b.address || '-')} ${b.phone ? '• ' + escapeHtml(b.phone) : ''}</div>
        </td>
        <td class="py-2.5 px-3 text-slate-700 font-semibold">${escapeHtml(b.supervisorName || '-')}</td>
        <td class="py-2.5 px-3 text-center">${statusBadge}</td>
        <td class="py-2.5 px-3 text-center whitespace-nowrap">
          <div class="flex items-center justify-center space-x-1">
            <button type="button" onclick="closeModal('branchManagementModal'); handleBranchSwitch('${b.id}')" title="Buka Cabang Ini" class="px-2 py-1 text-[10px] font-bold bg-slate-900 text-white rounded hover:bg-slate-700">
              Buka
            </button>
            <button type="button" onclick="editBranchRow('${b.id}')" title="Edit Cabang" class="p-1.5 text-blue-600 bg-blue-50/70 hover:bg-blue-100 rounded transition">
              <i class="fa-regular fa-pen-to-square"></i>
            </button>
            <button type="button" onclick="toggleBranchActive('${b.id}')" title="${active ? 'Nonaktifkan' : 'Aktifkan'}" class="p-1.5 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded">
              <i class="fa-solid ${active ? 'fa-toggle-on text-emerald-600' : 'fa-toggle-off text-slate-400'}"></i>
            </button>
            <button type="button" onclick="deleteBranchRow('${b.id}')" title="Hapus Cabang" class="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded">
              <i class="fa-regular fa-trash-can"></i>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function editBranchRow(branchId) {
  const b = AppState.branches.find(br => br.id === branchId);
  if (!b) return;
  document.getElementById('bmEditBranchId').value = b.id;
  document.getElementById('bmCode').value = b.code;
  document.getElementById('bmName').value = b.name;
  document.getElementById('bmAddress').value = b.address || '';
  document.getElementById('bmPhone').value = b.phone || '';
  document.getElementById('bmSupervisorName').value = b.supervisorName || '';
  document.getElementById('bmDefaultModalAwal').value = Number(b.defaultModalAwal) || 0;
  document.getElementById('bmPettyCashLimit').value = Number(b.pettyCashLimit) || 250000;
  document.getElementById('bmSupervisorPin').value = b.supervisorPin || '2209';
  document.getElementById('bmFormTitle').textContent = `Edit Cabang: ${b.name}`;
  document.getElementById('bmSubmitBtn').textContent = 'Simpan Perubahan';
  document.getElementById('bmCancelEditBtn').classList.remove('hidden');

  const formCard = document.getElementById('bmFormCard');
  if (formCard) formCard.className = 'p-4 rounded-2xl bg-amber-50/70 border-2 border-amber-400 space-y-3 transition-colors';
  const scrollBody = document.getElementById('bmScrollBody');
  if (scrollBody) scrollBody.scrollTo({ top: 0, behavior: 'smooth' });
  setTimeout(() => {
    const nameEl = document.getElementById('bmName');
    if (nameEl) nameEl.focus();
  }, 150);
  showToast(`Mode Edit Cabang: ${b.name}`, 'info');
}

async function handleSaveBranchForm(event) {
  event.preventDefault();
  if (!isSuperAdmin()) return;

  const editId = document.getElementById('bmEditBranchId').value;
  const code = document.getElementById('bmCode').value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const name = document.getElementById('bmName').value.trim();
  const address = document.getElementById('bmAddress').value.trim();
  const phone = document.getElementById('bmPhone').value.trim();
  const supervisorName = document.getElementById('bmSupervisorName').value.trim() || 'Supervisor Cabang';
  const defaultModalAwal = Number(document.getElementById('bmDefaultModalAwal').value) || 0;
  const pettyCashLimit = Number(document.getElementById('bmPettyCashLimit').value) || 250000;
  const supervisorPin = document.getElementById('bmSupervisorPin').value.trim() || '2209';

  if (!code || !name) {
    showToast('Kode cabang dan nama cabang wajib diisi.', 'warning');
    return;
  }

  const payload = { code, name, address, phone, supervisorName, defaultModalAwal, pettyCashLimit, supervisorPin };

  if (API_CONFIG.isOnline) {
    const res = editId
      ? await apiFetch(`/branches/${encodeURIComponent(editId)}`, { method: 'PUT', body: JSON.stringify(payload) })
      : await apiFetch('/branches', { method: 'POST', body: JSON.stringify(payload) });

    if (!res.ok) {
      showToast(res.data.message || 'Gagal menyimpan cabang.', 'error');
      return;
    }
    showToast(res.data.message, 'success');
    await loadDataFromSql();
  } else {
    const branches = loadLocalBranchesStore();
    if (editId) {
      const idx = branches.findIndex(b => b.id === editId);
      if (idx === -1) return;
      if (branches.some(b => b.id !== editId && b.code.toUpperCase() === code)) {
        showToast(`Kode cabang "${code}" sudah digunakan.`, 'error');
        return;
      }
      branches[idx] = { ...branches[idx], ...payload };
      showToast(`Cabang ${name} diperbarui (Offline).`, 'success');
    } else {
      if (branches.some(b => b.code.toUpperCase() === code)) {
        showToast(`Kode cabang "${code}" sudah digunakan.`, 'error');
        return;
      }
      branches.push({
        id: `br-${code.toLowerCase()}-${Date.now().toString().slice(-4)}`,
        tagline: 'DIGITAL PRINTING, OFFSET & ADVERTISING',
        shiftName: 'Shift 1 / Pagi - Sore',
        isActive: true,
        ...payload
      });
      showToast(`Cabang ${name} ditambahkan (Offline).`, 'success');
    }
    saveLocalBranchesStore(branches);
    AppState.branches = branches;
    populateBranchDropdowns();
    renderAll();
  }

  resetBranchManagementForm();
  renderBranchesTable();
}

async function toggleBranchActive(branchId) {
  if (!isSuperAdmin()) return;
  const b = AppState.branches.find(br => br.id === branchId);
  if (!b) return;
  const nextActive = !(b.isActive !== false);

  if (API_CONFIG.isOnline) {
    const res = await apiFetch(`/branches/${encodeURIComponent(branchId)}`, {
      method: 'PUT',
      body: JSON.stringify({ isActive: nextActive })
    });
    if (!res.ok) {
      showToast(res.data.message || 'Gagal mengubah status cabang.', 'error');
      return;
    }
    await loadDataFromSql();
  } else {
    const branches = loadLocalBranchesStore();
    if (!nextActive && branches.filter(x => x.id !== branchId && x.isActive !== false).length === 0) {
      showToast('Tidak dapat menonaktifkan cabang aktif terakhir.', 'error');
      return;
    }
    const idx = branches.findIndex(x => x.id === branchId);
    if (idx !== -1) branches[idx].isActive = nextActive;
    saveLocalBranchesStore(branches);
    AppState.branches = branches;
    populateBranchDropdowns();
  }

  renderBranchesTable();
  showToast(`Cabang ${b.name} diubah menjadi ${nextActive ? 'Aktif' : 'Nonaktif'}.`, 'info');
}

async function deleteBranchRow(branchId) {
  if (!isSuperAdmin()) return;
  const b = AppState.branches.find(br => br.id === branchId);
  if (!b) return;
  if (!confirm(`Yakin ingin menghapus cabang "${b.name}" (${b.code})?`)) return;

  if (API_CONFIG.isOnline) {
    const res = await apiFetch(`/branches/${encodeURIComponent(branchId)}`, { method: 'DELETE' });
    if (!res.ok) {
      showToast(res.data.message || 'Gagal menghapus cabang.', 'error');
      return;
    }
    if (AppState.activeBranchId === branchId) AppState.activeBranchId = 'all';
    await loadDataFromSql();
  } else {
    const branches = loadLocalBranchesStore();
    if (branches.length <= 1) {
      showToast('Tidak dapat menghapus satu-satunya cabang.', 'error');
      return;
    }
    const hasTx = AppState.transactions.some(t => t.branchId === branchId);
    const hasUsr = AppState.users.some(u => u.branchId === branchId);
    if (hasTx || hasUsr) {
      showToast('Cabang masih memiliki transaksi atau user. Silakan nonaktifkan saja.', 'error');
      return;
    }
    const filtered = branches.filter(x => x.id !== branchId);
    saveLocalBranchesStore(filtered);
    AppState.branches = filtered;
    if (AppState.activeBranchId === branchId) AppState.activeBranchId = filtered[0].id;
    populateBranchDropdowns();
  }

  renderBranchesTable();
  showToast(`Cabang ${b.name} telah dihapus.`, 'info');
}

// ==============================================================================
// USER MANAGEMENT (1 SUPER ADMIN + SUPERVISOR PER CABANG)
// ==============================================================================

async function openUserManagementModal() {
  if (!isManager()) {
    showToast('Akses ditolak: manajemen user khusus Super Admin / Supervisor.', 'warning');
    return;
  }
  resetUserManagementForm();

  if (API_CONFIG.isOnline) {
    const brParam = isSuperAdmin() ? 'all' : encodeURIComponent(AppState.activeBranchId);
    const res = await apiFetch(`/users?branchId=${brParam}`);
    if (res.ok && Array.isArray(res.data.data)) {
      AppState.users = res.data.data;
    }
  } else {
    AppState.users = loadLocalUsersStore();
  }

  const subtitle = document.getElementById('umSubtitle');
  if (subtitle) {
    subtitle.textContent = isSuperAdmin()
      ? 'Super Admin dapat mengelola Owner Cabang, Supervisor & Kasir di seluruh cabang (hanya ada 1 Super Admin).'
      : `Owner / Supervisor hanya dapat mengelola Kasir di cabang ${getBranchLabelById(AppState.currentUser.branchId)}.`;
  }

  populateBranchDropdowns();
  renderUsersTable();
  openModal('userManagementModal');
}

function toggleUserFormPinField() {
  const role = document.getElementById('umRole').value;
  const pinGroup = document.getElementById('umPinGroup');
  if (role === 'supervisor' || role === 'owner' || role === 'super_admin') pinGroup.classList.remove('hidden');
  else pinGroup.classList.add('hidden');
}

function resetUserManagementForm() {
  document.getElementById('umEditUserId').value = '';
  document.getElementById('umFullName').value = '';
  const usernameEl = document.getElementById('umUsername');
  usernameEl.value = '';
  usernameEl.disabled = false;

  const branchGroup = document.getElementById('umBranchGroup');
  const branchSelect = document.getElementById('umBranchSelect');
  const roleSelect = document.getElementById('umRole');

  if (isSuperAdmin()) {
    if (branchGroup) branchGroup.classList.remove('hidden');
    if (branchSelect) {
      branchSelect.disabled = false;
      if (!isAllBranchesMode()) branchSelect.value = AppState.activeBranchId;
    }
    roleSelect.innerHTML = `
      <option value="cashier">Kasir / Pembuat Laporan</option>
      <option value="supervisor">Supervisor Cabang</option>
      <option value="owner">Owner Cabang (= Supervisor)</option>
    `;
    roleSelect.disabled = false;
  } else {
    if (branchGroup) branchGroup.classList.add('hidden');
    roleSelect.innerHTML = `<option value="cashier">Kasir / Pembuat Laporan</option>`;
    roleSelect.value = 'cashier';
    roleSelect.disabled = true;
  }

  document.getElementById('umPassword').value = '';
  document.getElementById('umPassword').required = true;
  document.getElementById('umPasswordLabel').textContent = 'Password (Min. 4)';
  document.getElementById('umPinCode').value = '';
  document.getElementById('umFormTitle').textContent = 'Tambah User Baru';
  document.getElementById('umSubmitBtn').textContent = '+ Simpan User';
  document.getElementById('umCancelEditBtn').classList.add('hidden');
  const formCard = document.getElementById('umFormCard');
  if (formCard) formCard.className = 'p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 transition-colors';
  toggleUserFormPinField();
}

function renderUsersTable() {
  const tbody = document.getElementById('umUsersTableBody');
  if (!tbody) return;

  const sa = isSuperAdmin();
  const visibleUsers = sa
    ? AppState.users
    : AppState.users.filter(u => u.branchId === AppState.currentUser.branchId && u.role !== 'super_admin');

  tbody.innerHTML = visibleUsers.map(u => {
    const active = u.isActive !== false;
    const isSelf = AppState.currentUser && u.id === AppState.currentUser.id;
    const canManageRow = sa ? (u.role !== 'super_admin' || isSelf) : (u.role === 'cashier' && u.branchId === AppState.currentUser.branchId);

    const roleBadge = u.role === 'super_admin'
      ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300">SUPER ADMIN</span>'
      : u.role === 'owner'
        ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-purple-100 text-purple-900 border border-purple-300">OWNER CABANG</span>'
        : u.role === 'supervisor'
          ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 text-indigo-800 border border-indigo-200">SUPERVISOR</span>'
          : '<span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">KASIR</span>';

    const statusBadge = active
      ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">Aktif</span>'
      : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 border border-slate-200">Nonaktif</span>';

    const branchText = u.role === 'super_admin'
      ? '<span class="text-[11px] font-bold text-amber-700">Semua Cabang (Pusat)</span>'
      : `<span class="text-[11px] font-semibold text-slate-700">${escapeHtml(u.branchCode ? `${u.branchCode} • ${u.branchName}` : getBranchLabelById(u.branchId))}</span>`;

    return `
      <tr class="hover:bg-slate-50">
        <td class="py-2.5 px-3 font-bold text-slate-900">
          ${escapeHtml(u.fullName)} ${isSelf ? '<span class="text-[10px] text-sky-600">(Anda)</span>' : ''}
        </td>
        <td class="py-2.5 px-3 font-mono text-slate-700">${escapeHtml(u.username)}</td>
        <td class="py-2.5 px-3">${branchText}</td>
        <td class="py-2.5 px-3">${roleBadge}</td>
        <td class="py-2.5 px-3 text-center">${statusBadge}</td>
        <td class="py-2.5 px-3 text-center whitespace-nowrap">
          ${canManageRow ? `
            <div class="flex items-center justify-center space-x-1">
              <button type="button" onclick="editUserRow('${u.id}')" title="Edit User" class="p-1.5 text-blue-600 bg-blue-50/70 hover:bg-blue-100 rounded transition">
                <i class="fa-regular fa-pen-to-square"></i>
              </button>
              ${u.role !== 'super_admin' ? `
                <button type="button" onclick="toggleUserActive('${u.id}')" title="${active ? 'Nonaktifkan' : 'Aktifkan'}" class="p-1.5 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded">
                  <i class="fa-solid ${active ? 'fa-user-slash' : 'fa-user-check'}"></i>
                </button>
                ${!isSelf ? `
                  <button type="button" onclick="deleteUserRow('${u.id}')" title="Hapus User" class="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded">
                    <i class="fa-regular fa-trash-can"></i>
                  </button>
                ` : ''}
              ` : ''}
            </div>
          ` : `<span class="text-slate-300 text-xs"><i class="fa-solid fa-lock"></i></span>`}
        </td>
      </tr>
    `;
  }).join('');
}

function editUserRow(userId) {
  const user = AppState.users.find(u => u.id === userId);
  if (!user) return;
  document.getElementById('umEditUserId').value = user.id;
  document.getElementById('umFullName').value = user.fullName;
  const usernameEl = document.getElementById('umUsername');
  usernameEl.value = user.username;
  usernameEl.disabled = false;

  const branchGroup = document.getElementById('umBranchGroup');
  const branchSelect = document.getElementById('umBranchSelect');
  const roleSelect = document.getElementById('umRole');

  if (user.role === 'super_admin') {
    if (branchGroup) branchGroup.classList.add('hidden');
    roleSelect.innerHTML = `<option value="super_admin">Super Admin Pusat (Tunggal)</option>`;
    roleSelect.value = 'super_admin';
    roleSelect.disabled = true;
  } else if (isSuperAdmin()) {
    if (branchGroup) branchGroup.classList.remove('hidden');
    if (branchSelect) {
      const targetBr = user.branchId || (AppState.branches[0] && AppState.branches[0].id) || DEFAULT_BRANCH_ID;
      branchSelect.value = targetBr;
    }
    roleSelect.innerHTML = `
      <option value="cashier">Kasir / Pembuat Laporan</option>
      <option value="supervisor">Supervisor Cabang</option>
      <option value="owner">Owner Cabang (= Supervisor)</option>
    `;
    roleSelect.value = user.role;
    roleSelect.disabled = false;
  } else {
    if (branchGroup) branchGroup.classList.add('hidden');
    roleSelect.innerHTML = `<option value="cashier">Kasir / Pembuat Laporan</option>`;
    roleSelect.value = 'cashier';
    roleSelect.disabled = true;
  }

  document.getElementById('umPassword').value = '';
  document.getElementById('umPassword').required = false;
  document.getElementById('umPasswordLabel').textContent = 'Reset Password (Opsional)';
  document.getElementById('umPinCode').value = '';
  document.getElementById('umFormTitle').textContent = `Edit User: ${user.fullName}`;
  document.getElementById('umSubmitBtn').textContent = 'Simpan Perubahan';
  document.getElementById('umCancelEditBtn').classList.remove('hidden');

  const pinGroup = document.getElementById('umPinGroup');
  if (user.role === 'owner' || user.role === 'supervisor' || user.role === 'super_admin') pinGroup.classList.remove('hidden');
  else pinGroup.classList.add('hidden');

  const formCard = document.getElementById('umFormCard');
  if (formCard) formCard.className = 'p-4 rounded-2xl bg-indigo-50/70 border-2 border-indigo-400 space-y-3 transition-colors';
  const scrollBody = document.getElementById('umScrollBody');
  if (scrollBody) scrollBody.scrollTo({ top: 0, behavior: 'smooth' });
  setTimeout(() => {
    const nameEl = document.getElementById('umFullName');
    if (nameEl) nameEl.focus();
  }, 150);
  showToast(`Mode Edit User: ${user.fullName}`, 'info');
}

async function handleSaveUserForm(event) {
  event.preventDefault();
  if (!isManager()) return;

  const editId = document.getElementById('umEditUserId').value;
  const fullName = document.getElementById('umFullName').value.trim();
  const username = document.getElementById('umUsername').value.trim().toLowerCase().replace(/\s+/g, '');
  const role = document.getElementById('umRole').value;
  const branchId = isSuperAdmin() ? document.getElementById('umBranchSelect').value : AppState.currentUser.branchId;
  const password = document.getElementById('umPassword').value;
  const pinCode = document.getElementById('umPinCode').value.trim();

  if (!username) {
    showToast('Username tidak boleh kosong.', 'warning');
    return;
  }
  if (!editId && password.length < 4) {
    showToast('Password minimal 4 karakter untuk user baru.', 'warning');
    return;
  }
  if (editId && password && password.length < 4) {
    showToast('Password baru minimal 4 karakter.', 'warning');
    return;
  }

  if (API_CONFIG.isOnline) {
    if (editId) {
      const payload = { username, fullName, role };
      if (isSuperAdmin() && role !== 'super_admin') payload.branchId = branchId;
      if (password) payload.password = password;
      if ((role === 'owner' || role === 'supervisor' || role === 'super_admin') && pinCode) payload.pinCode = pinCode;
      const res = await apiFetch(`/users/${encodeURIComponent(editId)}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        showToast(res.data.message || 'Gagal memperbarui user.', 'error');
        return;
      }
      showToast(res.data.message, 'success');
    } else {
      const res = await apiFetch('/users', {
        method: 'POST',
        body: JSON.stringify({ username, fullName, role, branchId, password, pinCode })
      });
      if (!res.ok) {
        showToast(res.data.message || 'Gagal menambahkan user.', 'error');
        return;
      }
      showToast(res.data.message, 'success');
    }
    const brParam = isSuperAdmin() ? 'all' : encodeURIComponent(AppState.activeBranchId);
    const listRes = await apiFetch(`/users?branchId=${brParam}`);
    if (listRes.ok && Array.isArray(listRes.data.data)) AppState.users = listRes.data.data;
  } else {
    const users = loadLocalUsersStore();
    if (editId) {
      const idx = users.findIndex(u => u.id === editId);
      if (idx === -1) return;
      if (users.some(u => u.id !== editId && u.username.toLowerCase() === username)) {
        showToast(`Username "${username}" sudah digunakan.`, 'error');
        return;
      }
      if (username !== users[idx].username && !password) {
        showToast('Masukkan password baru (min. 4 karakter) saat mengubah username pada mode offline.', 'warning');
        return;
      }
      users[idx].username = username;
      users[idx].fullName = fullName;
      if (users[idx].role !== 'super_admin') {
        users[idx].role = role;
        users[idx].branchId = branchId;
      }
      if (password) users[idx].passwordHash = hashLocalCredential(users[idx].username, password);
      if ((users[idx].role === 'owner' || users[idx].role === 'supervisor' || users[idx].role === 'super_admin') && pinCode) users[idx].pinCode = pinCode;
      if (users[idx].role === 'cashier') users[idx].pinCode = null;
      showToast(`User ${fullName} diperbarui (Offline).`, 'success');
    } else {
      if (role === 'super_admin') {
        showToast('Sistem hanya mengizinkan satu akun Super Admin.', 'error');
        return;
      }
      if (users.some(u => u.username.toLowerCase() === username)) {
        showToast(`Username "${username}" sudah digunakan.`, 'error');
        return;
      }
      const nextRoleOffline = isSuperAdmin() ? role : 'cashier';
      users.push({
        id: `usr-${Date.now()}`,
        username,
        fullName,
        role: nextRoleOffline,
        branchId,
        passwordHash: hashLocalCredential(username, password),
        pinCode: (nextRoleOffline === 'supervisor' || nextRoleOffline === 'owner') ? (pinCode || null) : null,
        isActive: true
      });
      showToast(`User ${fullName} ditambahkan (Offline).`, 'success');
    }
    saveLocalUsersStore(users);
    AppState.users = users;
  }

  resetUserManagementForm();
  renderUsersTable();
  populatePembuatLaporanDropdowns();
}

async function toggleUserActive(userId) {
  if (!isManager()) return;
  const user = AppState.users.find(u => u.id === userId);
  if (!user || user.role === 'super_admin') return;
  const nextActive = !(user.isActive !== false);

  if (API_CONFIG.isOnline) {
    const res = await apiFetch(`/users/${encodeURIComponent(userId)}`, {
      method: 'PUT',
      body: JSON.stringify({ isActive: nextActive })
    });
    if (!res.ok) {
      showToast(res.data.message || 'Gagal mengubah status user.', 'error');
      return;
    }
    const brParam = isSuperAdmin() ? 'all' : encodeURIComponent(AppState.activeBranchId);
    const listRes = await apiFetch(`/users?branchId=${brParam}`);
    if (listRes.ok && Array.isArray(listRes.data.data)) AppState.users = listRes.data.data;
  } else {
    const users = loadLocalUsersStore();
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return;
    users[idx].isActive = nextActive;
    saveLocalUsersStore(users);
    AppState.users = users;
  }

  renderUsersTable();
  showToast(`Status ${user.fullName} diubah menjadi ${nextActive ? 'Aktif' : 'Nonaktif'}.`, 'info');
}

async function deleteUserRow(userId) {
  if (!isManager()) return;
  const user = AppState.users.find(u => u.id === userId);
  if (!user || user.role === 'super_admin') return;
  if (!confirm(`Yakin ingin menghapus akun "${user.fullName}" (@${user.username})?`)) return;

  if (API_CONFIG.isOnline) {
    const res = await apiFetch(`/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
    if (!res.ok) {
      showToast(res.data.message || 'Gagal menghapus user.', 'error');
      return;
    }
    const brParam = isSuperAdmin() ? 'all' : encodeURIComponent(AppState.activeBranchId);
    const listRes = await apiFetch(`/users?branchId=${brParam}`);
    if (listRes.ok && Array.isArray(listRes.data.data)) AppState.users = listRes.data.data;
  } else {
    const users = loadLocalUsersStore();
    const filtered = users.filter(u => u.id !== userId);
    saveLocalUsersStore(filtered);
    AppState.users = filtered;
  }

  renderUsersTable();
  populatePembuatLaporanDropdowns();
  showToast(`User ${user.fullName} telah dihapus.`, 'info');
}

// ==============================================================================
// LEDGER CALCULATION ENGINE (PER CABANG ATAU GABUNGAN SEMUA CABANG)
// ==============================================================================

function getFilteredTransactions() {
  return AppState.transactions.filter(tx => {
    const txBranch = tx.branchId || DEFAULT_BRANCH_ID;
    if (!isAllBranchesMode() && txBranch !== AppState.activeBranchId) {
      return false;
    }

    if (AppState.periodMode === 'day') {
      if (tx.date !== AppState.selectedDate) return false;
    } else {
      if (tx.date < AppState.rangeStartDate || tx.date > AppState.rangeEndDate) return false;
    }

    if (AppState.filter.cashOnly && !tx.isCash) return false;
    if (AppState.filter.type !== 'all' && tx.type !== AppState.filter.type) return false;

    if (AppState.filter.channel !== 'all') {
      const ch = getTransactionChannel(tx);
      if (ch !== AppState.filter.channel) return false;
    }

    if (AppState.filter.category !== 'all' && tx.category !== AppState.filter.category) return false;
    if (AppState.filter.verified === 'yes' && !tx.verified) return false;
    if (AppState.filter.verified === 'no' && tx.verified) return false;

    if (AppState.filter.keyword) {
      const kw = AppState.filter.keyword.toLowerCase();
      const matchDesc = (tx.description || '').toLowerCase().includes(kw);
      const matchReceipt = (tx.receiptNo || '').toLowerCase().includes(kw);
      const matchCat = (tx.category || '').toLowerCase().includes(kw);
      const matchUser = (tx.createdByName || tx.cashier || '').toLowerCase().includes(kw);
      const matchBranch = (tx.branchCode || tx.branchName || '').toLowerCase().includes(kw);
      if (!matchDesc && !matchReceipt && !matchCat && !matchUser && !matchBranch) return false;
    }

    return true;
  });
}

function getTransactionChannel(tx) {
  if (tx.channel) return tx.channel;
  if (tx.category === 'QRIS' || (tx.category || '').toLowerCase().includes('qris')) return 'QRIS';
  if (tx.category === 'Transfer' || (tx.category || '').toLowerCase().includes('transfer')) return 'Transfer';
  return 'Tunai';
}

function isOwnerWithdrawalTransaction(tx) {
  if (!tx || tx.type !== 'expense' || !tx.isCash) return false;
  const cat = String(tx.category || '').trim().toLowerCase();
  return cat === 'tarik kas owner' ||
    cat === 'penarikan tunai owner' ||
    cat.includes('tarik kas owner') ||
    cat.includes('penarikan tunai owner') ||
    cat.includes('penarikan owner') ||
    cat.includes('penarikan cash owner');
}

function calculatePreviousDayClosingBalance(transactions, branchId, targetDate, defaultModalAwal = 0) {
  const priorTx = transactions.filter(tx => {
    const txBranch = tx.branchId || DEFAULT_BRANCH_ID;
    return txBranch === branchId && tx.date && tx.date < targetDate;
  });

  if (priorTx.length === 0) {
    return {
      saldo: Number(defaultModalAwal) || 0,
      sourceDate: null,
      hasPriorHistory: false
    };
  }

  const byDate = new Map();
  priorTx.forEach(tx => {
    if (!byDate.has(tx.date)) byDate.set(tx.date, []);
    byDate.get(tx.date).push(tx);
  });

  const sortedDates = Array.from(byDate.keys()).sort();
  let runningSaldo = Number(defaultModalAwal) || 0;
  let lastDate = null;

  sortedDates.forEach(d => {
    const dayTxs = byDate.get(d);
    const modalTxs = dayTxs.filter(t => t.isModal && t.isCash);
    const dayModal = modalTxs.length > 0
      ? modalTxs.reduce((sum, t) => sum + Number(t.amountIn || 0), 0)
      : runningSaldo;

    let dayTunaiIn = 0;
    let dayCashOut = 0;
    dayTxs.forEach(t => {
      if (t.type === 'income' && !t.isModal) {
        const ch = getTransactionChannel(t);
        if (ch !== 'QRIS' && ch !== 'Transfer') {
          dayTunaiIn += Number(t.amountIn || 0);
        }
      } else if (t.type === 'expense' && t.isCash) {
        dayCashOut += Number(t.amountOut || 0);
      }
    });

    runningSaldo = dayModal + dayTunaiIn - dayCashOut;
    lastDate = d;
  });

  return {
    saldo: runningSaldo,
    sourceDate: lastDate,
    hasPriorHistory: true
  };
}

function resolveModalAwalForPeriod(transactions, branchId, periodMode, selectedDate, rangeStartDate, rangeEndDate, defaultModalAwal = 0) {
  const anchorDate = periodMode === 'day' ? selectedDate : rangeStartDate;
  const prev = calculatePreviousDayClosingBalance(transactions, branchId, anchorDate, defaultModalAwal);

  const anchorModalTxs = transactions.filter(tx =>
    (tx.branchId || DEFAULT_BRANCH_ID) === branchId &&
    tx.date === anchorDate &&
    tx.isModal &&
    tx.isCash
  );

  if (anchorModalTxs.length > 0) {
    return {
      amount: anchorModalTxs.reduce((sum, tx) => sum + Number(tx.amountIn || 0), 0),
      source: 'manual',
      sourceDate: anchorDate,
      prevSaldo: prev.saldo,
      prevDate: prev.sourceDate,
      hasPriorHistory: prev.hasPriorHistory
    };
  }

  if (prev.hasPriorHistory) {
    return {
      amount: prev.saldo,
      source: 'auto',
      sourceDate: prev.sourceDate,
      prevSaldo: prev.saldo,
      prevDate: prev.sourceDate,
      hasPriorHistory: true
    };
  }

  // Untuk rentang tanggal tanpa riwayat sebelumnya, cek apakah hari pertama bertransaksi dalam rentang memiliki modal manual
  if (periodMode === 'range') {
    const rangeTxs = transactions.filter(tx =>
      (tx.branchId || DEFAULT_BRANCH_ID) === branchId &&
      tx.date >= rangeStartDate &&
      tx.date <= rangeEndDate
    );
    if (rangeTxs.length > 0) {
      const earliestDate = rangeTxs.map(t => t.date).sort()[0];
      const earliestModals = rangeTxs.filter(t => t.date === earliestDate && t.isModal && t.isCash);
      if (earliestModals.length > 0) {
        return {
          amount: earliestModals.reduce((sum, tx) => sum + Number(tx.amountIn || 0), 0),
          source: 'manual',
          sourceDate: earliestDate,
          prevSaldo: prev.saldo,
          prevDate: null,
          hasPriorHistory: false
        };
      }
    }
  }

  return {
    amount: Number(defaultModalAwal) || 0,
    source: 'default',
    sourceDate: null,
    prevSaldo: prev.saldo,
    prevDate: null,
    hasPriorHistory: false
  };
}

function calculateCashSummary() {
  if (isAllBranchesMode()) {
    const rows = (API_CONFIG.isOnline && AppState.allBranchesSummary.length > 0)
      ? AppState.allBranchesSummary
      : computeLocalBranchesSummary();

    const saldoModalAwal = rows.reduce((s, r) => s + Number(r.modalAwal || 0), 0);
    const totalPemasukanTunai = rows.reduce((s, r) => s + Number(r.tunai || 0), 0);
    const totalPemasukanQris = rows.reduce((s, r) => s + Number(r.qris || 0), 0);
    const totalPemasukanTransfer = rows.reduce((s, r) => s + Number(r.transfer || 0), 0);
    const totalPengeluaranKasKecil = rows.reduce((s, r) => s + Number(r.kasKecil || 0), 0);
    const totalPenarikanOwner = rows.reduce((s, r) => s + Number(r.penarikanOwner || 0), 0);
    const totalSemuaPengeluaranKas = totalPengeluaranKasKecil + totalPenarikanOwner;
    const totalFisikUangLaci = rows.reduce((s, r) => s + Number(r.fisikLaci || 0), 0);
    const transactionCount = rows.reduce((s, r) => s + Number(r.txCount || 0), 0);

    const totalPemasukanHariIni = totalPemasukanTunai + totalPemasukanQris + totalPemasukanTransfer;
    const totalMutasiMasukKas = saldoModalAwal + totalPemasukanTunai;
    const saldoAkhirBukuKas = saldoModalAwal + totalPemasukanTunai - totalSemuaPengeluaranKas;
    const selisihKasir = totalFisikUangLaci - saldoAkhirBukuKas;

    let statusSelisih = 'SEIMBANG';
    let statusBadgeClass = 'bg-emerald-500 text-white';
    if (selisihKasir > 0) {
      statusSelisih = `SELISIH LEBIH (+${formatRupiah(selisihKasir)})`;
      statusBadgeClass = 'bg-amber-500 text-white';
    } else if (selisihKasir < 0) {
      statusSelisih = `SELISIH KURANG (${formatRupiah(selisihKasir)})`;
      statusBadgeClass = 'bg-rose-500 text-white';
    }

    return {
      saldoModalAwal, totalPemasukanTunai, totalPemasukanQris, totalPemasukanTransfer,
      totalPemasukanHariIni, totalMutasiMasukKas, totalPengeluaranKasKecil,
      totalPenarikanOwner, totalSemuaPengeluaranKas,
      saldoAkhirBukuKas, totalFisikUangLaci, selisihKasir,
      statusSelisih, statusBadgeClass, transactionCount,
      modalAwalSource: 'default', modalAwalSourceDate: null, hasPriorHistory: false, prevDaySaldo: 0
    };
  }

  const activeTxList = AppState.transactions.filter(tx => {
    if ((tx.branchId || DEFAULT_BRANCH_ID) !== AppState.activeBranchId) return false;
    if (AppState.periodMode === 'day') {
      return tx.date === AppState.selectedDate;
    } else {
      return tx.date >= AppState.rangeStartDate && tx.date <= AppState.rangeEndDate;
    }
  });

  const branchDefaultModal = Number(AppState.shopProfile.defaultModalAwal ?? AppState.modalAwal ?? 0);
  const modalInfo = resolveModalAwalForPeriod(
    AppState.transactions,
    AppState.activeBranchId,
    AppState.periodMode,
    AppState.selectedDate,
    AppState.rangeStartDate,
    AppState.rangeEndDate,
    branchDefaultModal
  );
  const saldoModalAwal = modalInfo.amount;

  let totalPemasukanTunai = 0;
  let totalPemasukanQris = 0;
  let totalPemasukanTransfer = 0;
  let totalPengeluaranKasKecil = 0;
  let totalPenarikanOwner = 0;

  activeTxList.forEach(tx => {
    if (tx.type === 'income' && !tx.isModal) {
      const ch = getTransactionChannel(tx);
      const val = Number(tx.amountIn || 0);
      if (ch === 'QRIS') {
        totalPemasukanQris += val;
      } else if (ch === 'Transfer') {
        totalPemasukanTransfer += val;
      } else {
        totalPemasukanTunai += val;
      }
    } else if (tx.isCash && tx.type === 'expense') {
      const outVal = Number(tx.amountOut || 0);
      if (isOwnerWithdrawalTransaction(tx)) {
        totalPenarikanOwner += outVal;
      } else {
        totalPengeluaranKasKecil += outVal;
      }
    }
  });

  const totalPemasukanHariIni = totalPemasukanTunai + totalPemasukanQris + totalPemasukanTransfer;
  const totalMutasiMasukKas = saldoModalAwal + totalPemasukanTunai;
  const totalSemuaPengeluaranKas = totalPengeluaranKasKecil + totalPenarikanOwner;

  const saldoAkhirBukuKas = saldoModalAwal + totalPemasukanTunai - totalSemuaPengeluaranKas;
  const totalFisikUangLaci = calculateDenominationsTotal(AppState.denominations);
  const selisihKasir = totalFisikUangLaci - saldoAkhirBukuKas;

  let statusSelisih = 'SEIMBANG';
  let statusBadgeClass = 'bg-emerald-500 text-white';
  if (selisihKasir > 0) {
    statusSelisih = `SELISIH LEBIH (+${formatRupiah(selisihKasir)})`;
    statusBadgeClass = 'bg-amber-500 text-white';
  } else if (selisihKasir < 0) {
    statusSelisih = `SELISIH KURANG (${formatRupiah(selisihKasir)})`;
    statusBadgeClass = 'bg-rose-500 text-white';
  }

  return {
    saldoModalAwal,
    totalPemasukanTunai,
    totalPemasukanQris,
    totalPemasukanTransfer,
    totalPemasukanHariIni,
    totalMutasiMasukKas,
    totalPengeluaranKasKecil,
    totalPenarikanOwner,
    totalSemuaPengeluaranKas,
    saldoAkhirBukuKas,
    totalFisikUangLaci,
    selisihKasir,
    statusSelisih,
    statusBadgeClass,
    transactionCount: activeTxList.length,
    modalAwalSource: modalInfo.source,
    modalAwalSourceDate: modalInfo.sourceDate,
    hasPriorHistory: modalInfo.hasPriorHistory,
    prevDaySaldo: modalInfo.prevSaldo
  };
}

function calculateDenominationsTotal(denom) {
  const values = {
    k100k: 100000, k50k: 50000, k20k: 20000, k10k: 10000,
    k5k: 5000, k2k: 2000, k1k: 1000,
    c1000: 1000, c500: 500, c200: 200, c100: 100, c1: 1
  };

  let total = 0;
  for (const key in values) {
    total += (Number(denom[key]) || 0) * values[key];
  }
  return total;
}

// ==============================================================================
// RENDER ENGINE
// ==============================================================================

function renderAll() {
  const summary = calculateCashSummary();
  renderHeroCards(summary);
  renderSummaryRecapBoxes(summary);
  renderAllBranchesOverview();
  renderTransactionTable();
  renderDenominationSummary(summary);
  renderHeaderMetadata();
}

function renderHeroCards(summary) {
  const elSaldoHariIni = document.getElementById('heroSaldoTunaiDisplay');
  const elStatusBadge = document.getElementById('heroStatusBadge');
  const elStatusText = document.getElementById('heroStatusText');
  const elDateTitle = document.getElementById('heroDateTitle');
  const elShiftBadge = document.getElementById('heroShiftBadge');

  if (elSaldoHariIni) elSaldoHariIni.textContent = formatRupiah(summary.saldoAkhirBukuKas);

  if (elStatusBadge) {
    elStatusBadge.className = `px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider shadow-sm flex items-center space-x-1.5 ${summary.statusBadgeClass}`;
    elStatusBadge.innerHTML = summary.selisihKasir === 0
      ? `<i class="fa-solid fa-circle-check"></i><span>SEIMBANG (0 SELISIH)</span>`
      : summary.selisihKasir > 0
        ? `<i class="fa-solid fa-triangle-exclamation"></i><span>LEBIH: +${formatRupiah(summary.selisihKasir)}</span>`
        : `<i class="fa-solid fa-circle-xmark"></i><span>KURANG: ${formatRupiah(summary.selisihKasir)}</span>`;
  }

  if (elStatusText) {
    elStatusText.textContent = `Fisik Laci: ${formatRupiah(summary.totalFisikUangLaci)} • Buku: ${formatRupiah(summary.saldoAkhirBukuKas)}`;
  }

  if (elDateTitle) elDateTitle.textContent = formatIndonesianDate(AppState.selectedDate);
  if (elShiftBadge) elShiftBadge.textContent = isAllBranchesMode() ? 'Gabungan Semua Cabang' : AppState.shift;

  document.getElementById('heroModalAwal').textContent = formatRupiah(summary.saldoModalAwal);
  document.getElementById('heroTunaiMasuk').textContent = `(+) ${formatRupiah(summary.totalPemasukanTunai)}`;
  document.getElementById('heroPengeluaranKasKecil').textContent = `(-) ${formatRupiah(summary.totalPengeluaranKasKecil)}`;

  const elModalSource = document.getElementById('heroModalAwalSource');
  if (elModalSource) {
    if (!isAllBranchesMode() && summary.modalAwalSource === 'auto' && summary.modalAwalSourceDate && Number(summary.saldoModalAwal || 0) !== 0) {
      elModalSource.textContent = `Auto • Saldo ${formatIndonesianShortDate(summary.modalAwalSourceDate)}`;
      elModalSource.classList.remove('hidden');
    } else if (!isAllBranchesMode() && summary.modalAwalSource === 'manual') {
      elModalSource.textContent = 'Diatur manual';
      elModalSource.classList.remove('hidden');
    } else {
      elModalSource.classList.add('hidden');
    }
  }

  const elFormulaGrid = document.getElementById('heroFormulaGrid');
  const elOwnerBox = document.getElementById('heroPenarikanOwnerBox');
  const elOwnerVal = document.getElementById('heroPenarikanOwner');
  const hasOwnerWithdrawal = Number(summary.totalPenarikanOwner || 0) > 0;

  if (elOwnerVal) {
    elOwnerVal.textContent = `(-) ${formatRupiah(summary.totalPenarikanOwner || 0)}`;
  }
  if (elOwnerBox) {
    if (hasOwnerWithdrawal) elOwnerBox.classList.remove('hidden');
    else elOwnerBox.classList.add('hidden');
  }
  if (elFormulaGrid) {
    elFormulaGrid.className = hasOwnerWithdrawal
      ? 'grid grid-cols-2 sm:grid-cols-4 gap-2 mt-5 pt-4 border-t border-slate-700/60 text-xs'
      : 'grid grid-cols-3 gap-2 mt-5 pt-4 border-t border-slate-700/60 text-xs';
  }

  const elTotalPemasukan = document.getElementById('cardTotalPemasukanDisplay');
  const elIncomeTunai = document.getElementById('cardIncomeTunaiDisplay');
  const elIncomeQris = document.getElementById('cardIncomeQrisDisplay');
  const elIncomeTransfer = document.getElementById('cardIncomeTransferDisplay');

  if (elTotalPemasukan) elTotalPemasukan.textContent = formatRupiah(summary.totalPemasukanHariIni);
  if (elIncomeTunai) elIncomeTunai.textContent = formatRupiah(summary.totalPemasukanTunai);
  if (elIncomeQris) elIncomeQris.textContent = formatRupiah(summary.totalPemasukanQris);
  if (elIncomeTransfer) elIncomeTransfer.textContent = formatRupiah(summary.totalPemasukanTransfer);
}

function renderSummaryRecapBoxes(summary) {
  document.getElementById('recapModalAwal').textContent = formatRupiah(summary.saldoModalAwal);
  document.getElementById('recapPenjualanTunai').textContent = `(+) ${formatRupiah(summary.totalPemasukanTunai)}`;

  const hasOwnerWithdrawal = Number(summary.totalPenarikanOwner || 0) > 0;
  const elOwnerRow = document.getElementById('recapPenarikanOwnerRow');
  const elOwnerRecap = document.getElementById('recapPenarikanOwner');
  const elFormulaLabel = document.getElementById('recapSaldoAkhirFormulaLabel');
  if (elOwnerRecap) elOwnerRecap.textContent = `(-) ${formatRupiah(summary.totalPenarikanOwner || 0)}`;
  if (elOwnerRow) {
    if (hasOwnerWithdrawal) elOwnerRow.classList.remove('hidden');
    else elOwnerRow.classList.add('hidden');
  }
  if (elFormulaLabel) {
    elFormulaLabel.textContent = hasOwnerWithdrawal
      ? 'E. SALDO AKHIR BUKU KAS (A + B - C - D)'
      : 'E. SALDO AKHIR BUKU KAS (A + B - D)';
  }

  document.getElementById('recapPemasukanQris').textContent = formatRupiah(summary.totalPemasukanQris);
  document.getElementById('recapPemasukanTransfer').textContent = formatRupiah(summary.totalPemasukanTransfer);
  document.getElementById('recapGrandTotalPemasukan').textContent = formatRupiah(summary.totalPemasukanHariIni);
  document.getElementById('recapPengeluaranKasKecil').textContent = `(-) ${formatRupiah(summary.totalPengeluaranKasKecil)}`;
  document.getElementById('recapSaldoAkhirBuku').textContent = formatRupiah(summary.saldoAkhirBukuKas);
  document.getElementById('recapTotalFisikLaci').textContent = formatRupiah(summary.totalFisikUangLaci);
  
  const elSelisih = document.getElementById('recapSelisihKasir');
  elSelisih.textContent = summary.selisihKasir === 0
    ? `Rp 0 (SEIMBANG)`
    : summary.selisihKasir > 0
      ? `+${formatRupiah(summary.selisihKasir)} (LEBIH)`
      : `${formatRupiah(summary.selisihKasir)} (KURANG)`;

  elSelisih.className = `font-bold font-mono-num ${
    summary.selisihKasir === 0
      ? 'text-emerald-700'
      : summary.selisihKasir > 0
        ? 'text-amber-700'
        : 'text-rose-700'
  }`;

  document.getElementById('tableTotalMasuk').textContent = formatRupiah(summary.totalMutasiMasukKas);
  document.getElementById('tableTotalKeluar').textContent = formatRupiah(summary.totalSemuaPengeluaranKas ?? summary.totalPengeluaranKasKecil);
}

function getActiveOperatorName() {
  if (AppState.currentUser && AppState.currentUser.fullName) {
    return AppState.currentUser.fullName;
  }
  return AppState.cashier || 'Kasir';
}

function getActiveBranchDisplayTitle() {
  if (isAllBranchesMode()) return 'SNAPRINT PUSAT (SEMUA CABANG)';
  const br = getActiveBranchObj();
  return (br && br.name) ? br.name : (AppState.shopProfile.name || DEFAULT_SHOP_PROFILE.name);
}

function renderHeaderMetadata() {
  const branchObj = getActiveBranchObj();
  const branchTitle = getActiveBranchDisplayTitle();

  const storeNameEl = document.getElementById('storeHeaderName');
  if (storeNameEl) {
    storeNameEl.textContent = branchTitle;
  }

  const storeSubtitleEl = document.getElementById('storeHeaderSubtitle');
  if (storeSubtitleEl) {
    storeSubtitleEl.textContent = isAllBranchesMode()
      ? 'Konsolidasi Kas & Omset Seluruh Cabang'
      : (branchObj?.address ? branchObj.address : (branchObj?.tagline || 'Buku Kas Harian Tunai'));
  }

  const footerStoreEl = document.getElementById('footerStoreName');
  if (footerStoreEl) {
    footerStoreEl.textContent = branchTitle;
  }

  document.title = AppState.currentUser
    ? `Saldo Tunai & Pemasukan - ${branchTitle}`
    : 'Saldo Tunai & Pemasukan Hari Ini - SNAPRINT MULTI-CABANG';

  const activeName = getActiveOperatorName();
  const userNameEl = document.getElementById('headerActiveUserName');
  const userRoleEl = document.getElementById('headerActiveUserRole');

  if (userNameEl) {
    userNameEl.textContent = AppState.currentUser ? activeName : 'Belum Login';
  }
  if (userRoleEl) {
    if (!AppState.currentUser) {
      userRoleEl.textContent = '-';
      userRoleEl.className = 'px-1.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-slate-200 text-slate-600 whitespace-nowrap';
    } else if (isSuperAdmin()) {
      userRoleEl.textContent = 'SUPER ADMIN';
      userRoleEl.className = 'px-1.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap';
    } else if (isOwner()) {
      userRoleEl.textContent = 'OWNER CABANG';
      userRoleEl.className = 'px-1.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-purple-100 text-purple-900 border border-purple-300 whitespace-nowrap';
    } else if (isSupervisor()) {
      userRoleEl.textContent = 'SUPERVISOR';
      userRoleEl.className = 'px-1.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-indigo-100 text-indigo-800 border border-indigo-200 whitespace-nowrap';
    } else {
      userRoleEl.textContent = 'KASIR';
      userRoleEl.className = 'px-1.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-200 whitespace-nowrap';
    }
  }

  const supervisorEl = document.getElementById('headerSupervisorName');
  if (supervisorEl) supervisorEl.textContent = AppState.supervisor;

  const signBoxSupervisorEl = document.getElementById('signBoxSupervisor');
  if (signBoxSupervisorEl) signBoxSupervisorEl.textContent = `( ${AppState.supervisor} )`;

  const signBoxCashierEl = document.getElementById('signBoxCashier');
  if (signBoxCashierEl) signBoxCashierEl.textContent = `( ${activeName} )`;

  const signBoxSupervisorDateEl = document.getElementById('signBoxSupervisorDate');
  if (signBoxSupervisorDateEl) signBoxSupervisorDateEl.textContent = `Tgl: ${formatIndonesianShortDate(AppState.selectedDate)}`;

  const signBoxCashierDateEl = document.getElementById('signBoxCashierDate');
  if (signBoxCashierDateEl) signBoxCashierDateEl.textContent = `Tgl: ${formatIndonesianShortDate(AppState.selectedDate)}`;
}

function renderTransactionTable() {
  const tbody = document.getElementById('transactionTableBody');
  const emptyState = document.getElementById('tableEmptyState');
  const emptyAutoHint = document.getElementById('tableEmptyAutoModalHint');
  const countBadge = document.getElementById('txCountBadge');
  const summary = calculateCashSummary();
  
  const transactions = getFilteredTransactions();
  if (countBadge) countBadge.textContent = `${transactions.length} Baris`;

  if (transactions.length === 0) {
    tbody.innerHTML = '';
    emptyState.classList.remove('hidden');
    if (emptyAutoHint) {
      if (!isAllBranchesMode() && summary.modalAwalSource === 'auto' && summary.saldoModalAwal !== 0) {
        emptyAutoHint.innerHTML = `<i class="fa-solid fa-vault mr-1"></i>Modal Kas Awal hari ini otomatis terisi <strong>${formatRupiah(summary.saldoModalAwal)}</strong> dari Saldo Tunai (Laci) tgl ${escapeHtml(formatIndonesianShortDate(summary.modalAwalSourceDate))}.`;
        emptyAutoHint.classList.remove('hidden');
      } else {
        emptyAutoHint.classList.add('hidden');
      }
    }
    return;
  }

  emptyState.classList.add('hidden');
  if (emptyAutoHint) emptyAutoHint.classList.add('hidden');
  transactions.sort((a, b) => {
    const dateCmp = (a.date || '').localeCompare(b.date || '');
    if (dateCmp !== 0) return dateCmp;
    const modalCmp = (a.isModal ? 0 : 1) - (b.isModal ? 0 : 1);
    if (modalCmp !== 0) return modalCmp;
    return (a.time || '00:00').localeCompare(b.time || '00:00');
  });

  let html = '';
  const hasModalRowInTable = transactions.some(tx => tx.isModal && tx.isCash);
  let runningBalance = hasModalRowInTable ? 0 : Number(summary.saldoModalAwal || 0);
  const mgr = isManager();
  const showBranchTag = isAllBranchesMode();

  const canShowAutoOpeningRow = !hasModalRowInTable &&
    summary.saldoModalAwal !== 0 &&
    AppState.filter.type !== 'expense' &&
    AppState.filter.channel !== 'QRIS' &&
    AppState.filter.channel !== 'Transfer' &&
    !AppState.filter.keyword;

  if (canShowAutoOpeningRow) {
    const sourceLabel = summary.modalAwalSource === 'auto' && summary.modalAwalSourceDate
      ? `Otomatis dari Saldo Tunai (Laci) ${formatIndonesianShortDate(summary.modalAwalSourceDate)}`
      : 'Saldo Modal Awal Cabang';
    html += `
      <tr class="border-b border-sky-200/80 bg-sky-50/60">
        <td class="py-2.5 px-3 text-center font-bold text-sky-600 font-mono-num text-xs">•</td>
        <td class="py-2.5 px-3 text-center text-sky-700 font-mono-num text-xs font-semibold whitespace-nowrap">
          <i class="fa-solid fa-clock-rotate-left text-sky-500 mr-1 text-[10px]"></i>AWAL
        </td>
        <td class="py-2.5 px-3 font-mono-num text-xs font-bold text-sky-900 whitespace-nowrap">
          <span class="px-2 py-0.5 rounded bg-sky-100 border border-sky-200">AUTO-MODAL</span>
        </td>
        <td class="py-2.5 px-3 text-sky-950 text-xs">
          <div class="font-bold flex items-center gap-1.5 flex-wrap">
            <span>Modal Kas Awal (${escapeHtml(sourceLabel)})</span>
            <span class="px-2 py-0.2 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800 border border-sky-200">Otomatis</span>
          </div>
        </td>
        <td class="py-2.5 px-3 whitespace-nowrap">
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-100 text-sky-800 border border-sky-200">
            <i class="fa-solid fa-vault text-[10px]"></i>
            Modal Kerja Kas
          </span>
        </td>
        <td class="py-2.5 px-3 text-right font-mono-num text-xs font-bold text-sky-700 whitespace-nowrap">
          ${formatRupiah(summary.saldoModalAwal)}
        </td>
        <td class="py-2.5 px-3 text-right font-mono-num text-xs text-slate-400 whitespace-nowrap">-</td>
        <td class="py-2.5 px-3 text-right font-mono-num text-xs font-black text-sky-900 bg-sky-100/50 whitespace-nowrap">
          ${formatRupiah(runningBalance)}
        </td>
        <td class="py-2.5 px-3 text-center whitespace-nowrap">
          <span class="inline-flex items-center justify-center w-7 h-7 rounded-lg border bg-sky-100 border-sky-200 text-sky-700" title="Otomatis dari saldo hari sebelumnya">
            <i class="fa-solid fa-link text-[11px]"></i>
          </span>
        </td>
        <td class="py-2.5 px-3 text-center whitespace-nowrap">
          ${!showBranchTag ? `
            <button onclick="openSetModalAwal()" title="Sesuaikan Modal Awal Manual" class="p-1.5 text-sky-600 hover:text-sky-800 hover:bg-sky-100 rounded transition">
              <i class="fa-regular fa-pen-to-square text-xs"></i>
            </button>
          ` : `<span class="text-slate-300 text-xs">-</span>`}
        </td>
      </tr>
    `;
  }

  transactions.forEach((tx, index) => {
    if (tx.isCash) {
      runningBalance += Number(tx.amountIn || 0) - Number(tx.amountOut || 0);
    }

    const channel = getTransactionChannel(tx);
    const pettyLimit = Number(AppState.shopProfile.pettyCashLimit) || 250000;
    const isOverLimit = tx.type === 'expense' && tx.amountOut >= pettyLimit;
    const rowClass = isOverLimit ? 'bg-amber-50/70' : '';
    const actorName = tx.createdByName || tx.cashier || '';
    const branchCode = tx.branchCode || (AppState.branches.find(b => b.id === tx.branchId)?.code) || '';
    const verifyTitle = tx.verified
      ? `Terverifikasi${tx.verifiedBy ? ' oleh ' + tx.verifiedBy : ''}`
      : (mgr ? 'Klik untuk memberi paraf verifikasi Supervisor' : 'Menunggu paraf Supervisor');

    html += `
      <tr class="border-b border-slate-100 hover:bg-slate-50 transition group ${rowClass}">
        <td class="py-3 px-3 text-center font-bold text-slate-500 font-mono-num text-xs">
          ${index + 1}
        </td>

        <td class="py-3 px-3 text-center text-slate-700 font-mono-num text-xs font-semibold whitespace-nowrap">
          <i class="fa-regular fa-clock text-slate-400 mr-1 text-[11px]"></i>${escapeHtml(tx.time || '00:00')}
        </td>

        <td class="py-3 px-3 font-mono-num text-xs font-bold text-slate-900 whitespace-nowrap">
          <span class="px-2 py-0.5 rounded bg-slate-100 border border-slate-200">
            ${escapeHtml(tx.receiptNo || '-')}
          </span>
        </td>

        <td class="py-3 px-3 text-slate-800 text-xs">
          <div class="font-medium flex items-center gap-1.5 flex-wrap">
            ${showBranchTag && branchCode ? `<span class="px-1.5 py-0.5 rounded bg-slate-900 text-white font-mono text-[10px] font-bold">${escapeHtml(branchCode)}</span>` : ''}
            <span>${escapeHtml(tx.description)}</span>
            ${tx.type === 'income' ? `
              <span class="px-2 py-0.2 rounded-full text-[10px] font-bold ${
                channel === 'Tunai'
                  ? 'bg-emerald-100 text-emerald-800'
                  : channel === 'QRIS'
                    ? 'bg-violet-100 text-violet-800'
                    : 'bg-blue-100 text-blue-800'
              }">${escapeHtml(channel)}</span>
            ` : ''}
            ${isOverLimit ? `<span class="px-1.5 py-0.2 rounded text-[10px] bg-amber-100 text-amber-800 font-bold border border-amber-300" title="Melebihi limit SOP"><i class="fa-solid fa-triangle-exclamation"></i> ≥250rb</span>` : ''}
          </div>
          ${actorName ? `<div class="text-[10px] text-slate-400 mt-0.5"><i class="fa-regular fa-user mr-1"></i>Oleh: <span class="font-semibold text-slate-500">${escapeHtml(actorName)}</span>${tx.verified && tx.verifiedBy ? ` • Paraf: <span class="text-emerald-700 font-semibold">${escapeHtml(tx.verifiedBy)}</span>` : ''}</div>` : ''}
        </td>

        <td class="py-3 px-3 whitespace-nowrap">
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${getCategoryBadgeColor(tx.category, tx.type)}">
            <i class="fa-solid ${getCategoryIcon(tx.category)} text-[10px]"></i>
            ${escapeHtml(tx.category)}
          </span>
        </td>

        <td class="py-3 px-3 text-right font-mono-num text-xs font-bold text-emerald-700 whitespace-nowrap">
          ${tx.amountIn > 0 ? formatRupiah(tx.amountIn) : '-'}
        </td>

        <td class="py-3 px-3 text-right font-mono-num text-xs font-bold text-rose-600 whitespace-nowrap">
          ${tx.amountOut > 0 ? formatRupiah(tx.amountOut) : '-'}
        </td>

        <td class="py-3 px-3 text-right font-mono-num text-xs font-black text-slate-800 bg-slate-50/60 whitespace-nowrap">
          ${tx.isCash ? formatRupiah(runningBalance) : '<span class="text-slate-400 font-normal text-[11px]">Non-Laci</span>'}
        </td>

        <td class="py-3 px-3 text-center whitespace-nowrap">
          <button onclick="toggleVerifyTransaction('${tx.id}')" title="${escapeHtml(verifyTitle)}" class="inline-flex items-center justify-center w-7 h-7 rounded-lg border ${tx.verified ? 'bg-emerald-100 border-emerald-300 text-emerald-700' : 'bg-amber-50 border-amber-300 text-amber-600'} ${mgr ? 'hover:scale-105 cursor-pointer' : 'opacity-75 cursor-not-allowed'} transition">
            <i class="fa-solid ${tx.verified ? 'fa-check' : 'fa-clock'} text-xs"></i>
          </button>
        </td>

        <td class="py-3 px-3 text-center whitespace-nowrap">
          ${mgr ? `
            <div class="flex items-center justify-center space-x-1 opacity-80 group-hover:opacity-100 transition">
              <button onclick="openEditTransactionModal('${tx.id}')" title="Edit Transaksi" class="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded transition">
                <i class="fa-regular fa-pen-to-square text-xs"></i>
              </button>
              <button onclick="deleteTransaction('${tx.id}')" title="Hapus Transaksi" class="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded transition">
                <i class="fa-regular fa-trash-can text-xs"></i>
              </button>
            </div>
          ` : `
            <span class="text-slate-300 text-xs" title="Edit/Hapus khusus Supervisor">
              <i class="fa-solid fa-lock"></i>
            </span>
          `}
        </td>
      </tr>
    `;
  });

  tbody.innerHTML = html;
}

function getCategoryBadgeColor(catName, type) {
  if (type === 'income') {
    if (catName === 'Tunai' || catName === 'Penjualan Tunai') return 'bg-emerald-100 text-emerald-800 border border-emerald-200';
    if (catName === 'QRIS' || catName === 'Pembayaran QRIS') return 'bg-violet-100 text-violet-800 border border-violet-200';
    if (catName === 'Transfer' || catName === 'Transfer Bank BCA') return 'bg-blue-100 text-blue-800 border border-blue-200';
    if (catName === 'Modal Kerja Kas') return 'bg-sky-100 text-sky-800 border border-sky-200';
    return 'bg-emerald-100 text-emerald-800 border border-emerald-200';
  } else {
    if (catName === 'Penarikan Tunai Owner' || catName === 'Tarik Kas Owner') return 'bg-amber-100 text-amber-900 border border-amber-300';
    if (catName === 'Tools habis pakai' || catName === 'Finishing Produksi') return 'bg-amber-100 text-amber-800 border border-amber-200';
    if (catName === 'Kebutuhan darurat operasional' || catName === 'Kebutuhan Darurat Cetak') return 'bg-orange-100 text-orange-800 border border-orange-200';
    if (catName === 'Perawatan kecil mesin' || catName === 'Perawatan Mesin') return 'bg-indigo-100 text-indigo-800 border border-indigo-200';
    if (catName === 'Logistik' || catName === 'Logistik & Kurir') return 'bg-purple-100 text-purple-800 border border-purple-200';
    if (catName === 'Peralatan kecil' || catName === 'Peralatan & Tamu') return 'bg-teal-100 text-teal-800 border border-teal-200';
    if (catName === 'Kebersihan toko & Keamanan' || catName === 'Kebersihan & Toko') return 'bg-cyan-100 text-cyan-800 border border-cyan-200';
    if (catName === 'Konsumsi teknisi/tamu/owner' || catName === 'Konsumsi Lembur') return 'bg-sky-100 text-sky-800 border border-sky-200';
    return 'bg-rose-100 text-rose-800 border border-rose-200';
  }
}

function getCategoryIcon(catName) {
  if (catName === 'Tunai' || catName === 'Penjualan Tunai') return 'fa-money-bill-wave';
  if (catName === 'QRIS' || catName === 'Pembayaran QRIS') return 'fa-qrcode';
  if (catName === 'Transfer' || catName === 'Transfer Bank BCA') return 'fa-building-columns';
  if (catName === 'Modal Kerja Kas') return 'fa-vault';

  const matchExp = AppState.expenseCategories.find(c => c.name === catName);
  if (matchExp) return matchExp.icon || 'fa-tag';
  return 'fa-receipt';
}

function renderDenominationSummary(summary) {
  const denomPreviewEl = document.getElementById('denomDrawerTotalPreview');
  if (denomPreviewEl) {
    denomPreviewEl.textContent = formatRupiah(summary.totalFisikUangLaci);
  }
}

// ==============================================================================
// MODAL: PEMASUKAN RINGKAS (TUNAI, QRIS, TRANSFER)
// ==============================================================================

let selectedIncomeChannel = 'Tunai';

function openQuickIncomeModal(defaultChannel = 'Tunai') {
  if (!requireSpecificBranch('mencatat pemasukan')) return;
  selectedIncomeChannel = defaultChannel;
  selectIncomeChannelTab(defaultChannel);
  
  document.getElementById('quickIncomeAmount').value = '';
  document.getElementById('quickIncomeDesc').value = '';

  const dateInput = document.getElementById('quickIncomeDateInput');
  if (dateInput) dateInput.value = AppState.selectedDate;

  const timeInput = document.getElementById('quickIncomeTimeInput');
  if (timeInput) {
    const now = new Date();
    timeInput.value = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }

  openModal('quickIncomeModal');
}

function selectIncomeChannelTab(channel) {
  selectedIncomeChannel = channel;
  
  const btnTunai = document.getElementById('btnChannelTunai');
  const btnQris = document.getElementById('btnChannelQris');
  const btnTransfer = document.getElementById('btnChannelTransfer');
  const badgeNote = document.getElementById('incomeChannelNote');

  btnTunai.className = 'flex-1 py-3 px-3 rounded-2xl border-2 text-xs font-black transition flex flex-col items-center gap-1 ' +
    (channel === 'Tunai' ? 'border-emerald-600 bg-emerald-50 text-emerald-900 shadow-sm' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50');
  
  btnQris.className = 'flex-1 py-3 px-3 rounded-2xl border-2 text-xs font-black transition flex flex-col items-center gap-1 ' +
    (channel === 'QRIS' ? 'border-violet-600 bg-violet-50 text-violet-900 shadow-sm' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50');
  
  btnTransfer.className = 'flex-1 py-3 px-3 rounded-2xl border-2 text-xs font-black transition flex flex-col items-center gap-1 ' +
    (channel === 'Transfer' ? 'border-blue-600 bg-blue-50 text-blue-900 shadow-sm' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50');

  if (channel === 'Tunai') {
    badgeNote.className = 'p-2.5 rounded-xl text-xs font-semibold bg-emerald-50 text-emerald-900 border border-emerald-200 flex items-center gap-2';
    badgeNote.innerHTML = '<i class="fa-solid fa-circle-check text-emerald-600"></i><span>Uang Tunai langsung menambah Saldo Kas Laci Kasir.</span>';
  } else if (channel === 'QRIS') {
    badgeNote.className = 'p-2.5 rounded-xl text-xs font-semibold bg-violet-50 text-violet-900 border border-violet-200 flex items-center gap-2';
    badgeNote.innerHTML = '<i class="fa-solid fa-mobile-screen-button text-violet-600"></i><span>Pemasukan QRIS masuk ke settlement bank (Non-Tunai).</span>';
  } else {
    badgeNote.className = 'p-2.5 rounded-xl text-xs font-semibold bg-blue-50 text-blue-900 border border-blue-200 flex items-center gap-2';
    badgeNote.innerHTML = '<i class="fa-solid fa-building-columns text-blue-600"></i><span>Pemasukan Transfer masuk ke rekening bank (Non-Tunai).</span>';
  }
}

function addQuickIncomeChip(amount) {
  const input = document.getElementById('quickIncomeAmount');
  const current = Number(input.value) || 0;
  input.value = current + amount;
}

async function handleSaveQuickIncome(event) {
  event.preventDefault();
  if (!AppState.currentUser || !requireSpecificBranch('mencatat pemasukan')) return;

  const amount = Number(document.getElementById('quickIncomeAmount').value);
  const dateInput = document.getElementById('quickIncomeDateInput');
  const date = (dateInput && dateInput.value) ? dateInput.value : AppState.selectedDate;

  const timeInput = document.getElementById('quickIncomeTimeInput');
  let time;
  if (timeInput && timeInput.value) {
    time = timeInput.value;
  } else {
    const now = new Date();
    time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }

  let desc = document.getElementById('quickIncomeDesc').value.trim();
  if (!amount || amount <= 0) {
    showToast('Nominal pemasukan harus lebih dari 0!', 'warning');
    return;
  }

  if (!desc) {
    desc = `Pemasukan ${selectedIncomeChannel}`;
  }

  const prefix = selectedIncomeChannel === 'Tunai' ? 'SP-' : selectedIncomeChannel === 'QRIS' ? 'QRIS-' : 'TRF-';
  const receiptNo = `${prefix}${Math.floor(100 + Math.random() * 900)}`;
  const mgr = isManager();
  const actorName = getActiveOperatorName();
  const brObj = getActiveBranchObj();

  const newTx = {
    id: `tx-${Date.now()}`,
    branchId: AppState.activeBranchId,
    branchCode: brObj ? brObj.code : null,
    branchName: brObj ? brObj.name : null,
    time,
    date,
    receiptNo,
    description: desc,
    category: selectedIncomeChannel,
    channel: selectedIncomeChannel,
    type: 'income',
    isCash: selectedIncomeChannel === 'Tunai',
    isModal: false,
    amountIn: amount,
    amountOut: 0,
    verified: mgr,
    verifiedBy: mgr ? actorName : null,
    shift: AppState.shift,
    cashier: actorName,
    createdById: AppState.currentUser.id,
    createdByName: actorName
  };

  AppState.transactions.push(newTx);
  saveTransactionsToStorage();
  closeModal('quickIncomeModal');

  if (API_CONFIG.isOnline) {
    const res = await apiFetch('/transactions', {
      method: 'POST',
      body: JSON.stringify(newTx)
    }).catch(e => ({ ok: false, data: { message: e.message } }));
    if (!res.ok) {
      showToast('Gagal simpan ke SQL: ' + (res.data?.message || 'Error'), 'warning');
    }
  }

  if (AppState.periodMode === 'day' && AppState.selectedDate !== date) {
    AppState.selectedDate = date;
    const filterDateInput = document.getElementById('filterDateInput');
    if (filterDateInput) filterDateInput.value = date;
    await loadDenominationsFromSql(date);
  }

  renderAll();
  showToast(`Pemasukan ${selectedIncomeChannel} ${formatRupiah(amount)} [${formatIndonesianShortDate(date)}] berhasil dicatat!`, 'success');
}

function openSetTotalIncomeModal() {
  if (!requireSpecificBranch('mengatur total pemasukan')) return;
  const dateInput = document.getElementById('setTotalDateInput');
  if (dateInput) dateInput.value = AppState.selectedDate;
  syncSetTotalValuesForDate(AppState.selectedDate);
  openModal('setTotalIncomeModal');
}

function syncSetTotalValuesForDate(targetDate) {
  if (!targetDate) targetDate = AppState.selectedDate;
  let tunai = 0, qris = 0, transfer = 0;
  AppState.transactions.forEach(tx => {
    if ((tx.branchId || DEFAULT_BRANCH_ID) === AppState.activeBranchId && tx.date === targetDate && tx.type === 'income' && !tx.isModal) {
      if (tx.channel === 'Tunai') tunai += (Number(tx.amountIn) || 0);
      else if (tx.channel === 'QRIS') qris += (Number(tx.amountIn) || 0);
      else if (tx.channel === 'Transfer') transfer += (Number(tx.amountIn) || 0);
    }
  });

  const tunaiInput = document.getElementById('setTotalTunaiInput');
  const qrisInput = document.getElementById('setTotalQrisInput');
  const trfInput = document.getElementById('setTotalTransferInput');

  if (tunaiInput) tunaiInput.value = tunai;
  if (qrisInput) qrisInput.value = qris;
  if (trfInput) trfInput.value = transfer;
}

async function handleSaveSetTotalIncome(event) {
  event.preventDefault();
  if (!AppState.currentUser || !requireSpecificBranch('mengatur total pemasukan')) return;

  const dateInput = document.getElementById('setTotalDateInput');
  const targetDate = (dateInput && dateInput.value) ? dateInput.value : AppState.selectedDate;

  const newTunai = Number(document.getElementById('setTotalTunaiInput').value) || 0;
  const newQris = Number(document.getElementById('setTotalQrisInput').value) || 0;
  const newTransfer = Number(document.getElementById('setTotalTransferInput').value) || 0;

  AppState.transactions = AppState.transactions.filter(tx => {
    if ((tx.branchId || DEFAULT_BRANCH_ID) === AppState.activeBranchId && tx.date === targetDate && tx.type === 'income' && !tx.isModal) {
      return false;
    }
    return true;
  });

  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const mgr = isManager();
  const actorName = getActiveOperatorName();
  const brObj = getActiveBranchObj();

  const common = {
    branchId: AppState.activeBranchId,
    branchCode: brObj ? brObj.code : null,
    branchName: brObj ? brObj.name : null,
    time,
    date: targetDate,
    type: 'income',
    isModal: false,
    amountOut: 0,
    verified: mgr,
    verifiedBy: mgr ? actorName : null,
    shift: AppState.shift,
    cashier: actorName,
    createdById: AppState.currentUser.id,
    createdByName: actorName
  };

  if (newTunai > 0) {
    AppState.transactions.push({
      ...common,
      id: `tx-tot-tunai-${Date.now()}`,
      receiptNo: 'TOT-TUNAI',
      description: 'Total Pemasukan Tunai Hari Ini',
      category: 'Tunai',
      channel: 'Tunai',
      isCash: true,
      amountIn: newTunai
    });
  }

  if (newQris > 0) {
    AppState.transactions.push({
      ...common,
      id: `tx-tot-qris-${Date.now() + 1}`,
      receiptNo: 'TOT-QRIS',
      description: 'Total Pemasukan QRIS Hari Ini',
      category: 'QRIS',
      channel: 'QRIS',
      isCash: false,
      amountIn: newQris
    });
  }

  if (newTransfer > 0) {
    AppState.transactions.push({
      ...common,
      id: `tx-tot-trf-${Date.now() + 2}`,
      receiptNo: 'TOT-TRF',
      description: 'Total Pemasukan Transfer Hari Ini',
      category: 'Transfer',
      channel: 'Transfer',
      isCash: false,
      amountIn: newTransfer
    });
  }

  saveTransactionsToStorage();
  closeModal('setTotalIncomeModal');

  if (API_CONFIG.isOnline) {
    await apiFetch('/transactions/set-totals', {
      method: 'POST',
      body: JSON.stringify({
        branchId: AppState.activeBranchId,
        date: targetDate,
        tunai: newTunai,
        qris: newQris,
        transfer: newTransfer,
        shift: AppState.shift,
        cashier: actorName
      })
    }).catch(e => console.warn('Gagal simpan set-totals ke SQL:', e));
  }

  if (AppState.periodMode === 'day' && AppState.selectedDate !== targetDate) {
    AppState.selectedDate = targetDate;
    const filterDateInput = document.getElementById('filterDateInput');
    if (filterDateInput) filterDateInput.value = targetDate;
    await loadDenominationsFromSql(targetDate);
  }

  renderAll();
  const grandTotal = newTunai + newQris + newTransfer;
  showToast(`Total pemasukan [${formatIndonesianShortDate(targetDate)}] disimpan: ${formatRupiah(grandTotal)}`, 'success');
}

// ==============================================================================
// MODAL: MODAL AWAL KASIR (UANG RECEH BUKA SHIFT)
// ==============================================================================

function openSetModalAwal() {
  if (!requireSpecificBranch('mengatur modal awal kasir')) return;
  const dateInput = document.getElementById('setModalAwalDateInput');
  if (dateInput) dateInput.value = AppState.selectedDate;
  syncModalAwalValueForDate(AppState.selectedDate);
  openModal('modalAwalDialog');
}

function syncModalAwalValueForDate(targetDate) {
  if (!targetDate) targetDate = AppState.selectedDate;
  const branchDefaultModal = Number(AppState.shopProfile.defaultModalAwal ?? AppState.modalAwal ?? 0);
  const existingModal = AppState.transactions.find(tx =>
    (tx.branchId || DEFAULT_BRANCH_ID) === AppState.activeBranchId && tx.date === targetDate && tx.isModal
  );
  const prev = calculatePreviousDayClosingBalance(
    AppState.transactions,
    AppState.activeBranchId,
    targetDate,
    branchDefaultModal
  );

  const input = document.getElementById('setModalAwalInput');
  if (input) {
    input.value = existingModal
      ? Number(existingModal.amountIn || 0)
      : (prev.hasPriorHistory ? prev.saldo : branchDefaultModal);
  }

  const prevSaldoEl = document.getElementById('modalAwalPrevSaldoText');
  const prevHintEl = document.getElementById('modalAwalPrevDateHint');
  const resetBtn = document.getElementById('btnResetModalAwalAuto');

  if (prevSaldoEl) {
    prevSaldoEl.textContent = formatRupiah(prev.saldo);
  }
  if (prevHintEl) {
    if (prev.hasPriorHistory && prev.sourceDate) {
      prevHintEl.textContent = existingModal
        ? `Saat ini menggunakan angka manual. Saldo Tunai (Laci) terakhir pada ${formatIndonesianDate(prev.sourceDate)} adalah ${formatRupiah(prev.saldo)}.`
        : `Otomatis mengikuti Saldo Tunai (Laci) pada ${formatIndonesianDate(prev.sourceDate)}.`;
    } else {
      prevHintEl.textContent = 'Belum ada transaksi pada hari sebelumnya. Menggunakan default modal awal cabang.';
    }
  }
  if (resetBtn) {
    if (existingModal && prev.hasPriorHistory) {
      resetBtn.classList.remove('hidden');
    } else {
      resetBtn.classList.add('hidden');
    }
  }
}

async function handleResetModalAwalToAuto() {
  if (!AppState.currentUser || !requireSpecificBranch('mengatur modal awal')) return;
  const dateInput = document.getElementById('setModalAwalDateInput');
  const targetDate = (dateInput && dateInput.value) ? dateInput.value : AppState.selectedDate;

  AppState.transactions = AppState.transactions.filter(tx => !(
    (tx.branchId || DEFAULT_BRANCH_ID) === AppState.activeBranchId &&
    tx.date === targetDate &&
    tx.isModal
  ));
  saveTransactionsToStorage();
  closeModal('modalAwalDialog');

  if (API_CONFIG.isOnline) {
    await apiFetch('/transactions/set-modal-awal', {
      method: 'POST',
      body: JSON.stringify({
        branchId: AppState.activeBranchId,
        date: targetDate,
        amount: 0,
        resetToAuto: true,
        shift: AppState.shift,
        cashier: getActiveOperatorName()
      })
    }).catch(e => console.warn('Gagal reset modal awal otomatis di SQL:', e));
  }

  if (AppState.periodMode === 'day' && AppState.selectedDate !== targetDate) {
    AppState.selectedDate = targetDate;
    const filterDateInput = document.getElementById('filterDateInput');
    if (filterDateInput) filterDateInput.value = targetDate;
    await loadDenominationsFromSql(targetDate);
  }

  renderAll();
  const branchDefaultModal = Number(AppState.shopProfile.defaultModalAwal ?? AppState.modalAwal ?? 0);
  const prev = calculatePreviousDayClosingBalance(AppState.transactions, AppState.activeBranchId, targetDate, branchDefaultModal);
  showToast(`Modal awal [${formatIndonesianShortDate(targetDate)}] kembali otomatis mengikuti Saldo Kemarin (${formatRupiah(prev.saldo)})`, 'success');
}

async function handleSaveModalAwal(event) {
  event.preventDefault();
  if (!AppState.currentUser || !requireSpecificBranch('mengatur modal awal')) return;

  const dateInput = document.getElementById('setModalAwalDateInput');
  const targetDate = (dateInput && dateInput.value) ? dateInput.value : AppState.selectedDate;
  const val = Number(document.getElementById('setModalAwalInput').value) || 0;

  const mgr = isManager();
  const actorName = getActiveOperatorName();
  const brObj = getActiveBranchObj();
  const branchDefaultModal = Number(AppState.shopProfile.defaultModalAwal ?? AppState.modalAwal ?? 0);
  const prev = calculatePreviousDayClosingBalance(
    AppState.transactions,
    AppState.activeBranchId,
    targetDate,
    branchDefaultModal
  );
  const autoValue = prev.hasPriorHistory ? prev.saldo : branchDefaultModal;
  const shouldUseAuto = val === autoValue;

  const existingModal = AppState.transactions.find(tx =>
    (tx.branchId || DEFAULT_BRANCH_ID) === AppState.activeBranchId && tx.date === targetDate && tx.isModal
  );

  if (shouldUseAuto) {
    AppState.transactions = AppState.transactions.filter(tx => !(
      (tx.branchId || DEFAULT_BRANCH_ID) === AppState.activeBranchId &&
      tx.date === targetDate &&
      tx.isModal
    ));
  } else if (existingModal) {
    existingModal.amountIn = val;
    existingModal.description = val === 0
      ? 'Penyesuaian Modal Awal Manual (Rp 0)'
      : 'Modal awal uang receh kasir di laci kas';
    existingModal.cashier = actorName;
    existingModal.createdById = AppState.currentUser.id;
    existingModal.createdByName = actorName;
  } else {
    AppState.transactions.unshift({
      id: `tx-modal-${Date.now()}`,
      branchId: AppState.activeBranchId,
      branchCode: brObj ? brObj.code : null,
      branchName: brObj ? brObj.name : null,
      time: '08:00',
      date: targetDate,
      receiptNo: 'MODAL-01',
      description: val === 0
        ? 'Penyesuaian Modal Awal Manual (Rp 0)'
        : 'Modal awal uang receh kasir di laci kas',
      category: 'Modal Kerja Kas',
      channel: 'Tunai',
      type: 'income',
      isCash: true,
      isModal: true,
      amountIn: val,
      amountOut: 0,
      verified: mgr,
      verifiedBy: mgr ? actorName : null,
      shift: AppState.shift,
      cashier: actorName,
      createdById: AppState.currentUser.id,
      createdByName: actorName
    });
  }

  saveTransactionsToStorage();
  closeModal('modalAwalDialog');

  if (API_CONFIG.isOnline) {
    await apiFetch('/transactions/set-modal-awal', {
      method: 'POST',
      body: JSON.stringify({
        branchId: AppState.activeBranchId,
        date: targetDate,
        amount: val,
        resetToAuto: shouldUseAuto,
        forceManualZero: !shouldUseAuto && val === 0,
        shift: AppState.shift,
        cashier: actorName
      })
    }).catch(e => console.warn('Gagal simpan modal awal ke SQL:', e));
  }

  if (AppState.periodMode === 'day' && AppState.selectedDate !== targetDate) {
    AppState.selectedDate = targetDate;
    const filterDateInput = document.getElementById('filterDateInput');
    if (filterDateInput) filterDateInput.value = targetDate;
    await loadDenominationsFromSql(targetDate);
  }

  renderAll();
  showToast(
    shouldUseAuto && prev.hasPriorHistory
      ? `Modal awal [${formatIndonesianShortDate(targetDate)}] otomatis mengikuti Saldo Kemarin: ${formatRupiah(val)}`
      : `Modal awal [${formatIndonesianShortDate(targetDate)}] diatur manual: ${formatRupiah(val)}`,
    'success'
  );
}

// ==============================================================================
// MODAL: CATAT PENGELUARAN KAS KECIL (<250RB) & SOP COMPLIANCE
// ==============================================================================

function populateCategoryDropdowns() {
  const expSelect = document.getElementById('modalExpCategory');
  if (expSelect) {
    expSelect.innerHTML = AppState.expenseCategories.map(c => {
      const label = c.group ? `${c.name} (${c.group})` : c.name;
      return `<option value="${escapeHtml(c.name)}">${escapeHtml(label)}</option>`;
    }).join('');
  }
}

function populatePembuatLaporanDropdowns() {
  const setCashierSelect = document.getElementById('setCashierName');
  const branchUsers = AppState.users.filter(u =>
    u.isActive !== false && u.role !== 'super_admin' && (!AppState.activeBranchId || AppState.activeBranchId === 'all' || u.branchId === AppState.activeBranchId)
  );
  const namesFromUsers = branchUsers.map(u => u.fullName);
  const names = namesFromUsers.length > 0
    ? namesFromUsers
    : ((AppState.pembuatLaporanList && AppState.pembuatLaporanList.length) ? AppState.pembuatLaporanList : DEFAULT_PEMBUAT_LAPORAN_LIST);

  if (setCashierSelect) {
    setCashierSelect.innerHTML = names.map(name => 
      `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`
    ).join('');
    setCashierSelect.value = AppState.shopProfile.cashierName || names[0];
  }
}

function openAddExpenseModal() {
  if (!requireSpecificBranch('mencatat pengeluaran kas kecil')) return;
  AppState.editingTransactionId = null;
  document.getElementById('txExpDateInput').value = AppState.selectedDate;
  
  const now = new Date();
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  document.getElementById('txExpTimeInput').value = timeStr;

  const randomNum = Math.floor(100 + Math.random() * 900);
  document.getElementById('txExpReceiptInput').value = `STR-${randomNum}`;
  document.getElementById('txExpDescriptionInput').value = '';
  document.getElementById('txExpAmountInput').value = '';

  openModal('expenseModal');
}

function handleSaveExpense(event) {
  event.preventDefault();

  const date = document.getElementById('txExpDateInput').value;
  const time = document.getElementById('txExpTimeInput').value;
  const receiptNo = document.getElementById('txExpReceiptInput').value.trim();
  const description = document.getElementById('txExpDescriptionInput').value.trim();
  const rawAmount = Number(document.getElementById('txExpAmountInput').value);
  const category = document.getElementById('modalExpCategory').value;

  if (!description) {
    showToast('Keterangan belanja kas kecil wajib diisi!', 'warning');
    return;
  }
  if (!rawAmount || rawAmount <= 0) {
    showToast('Nominal harus lebih dari 0!', 'warning');
    return;
  }

  const pettyLimit = Number(AppState.shopProfile.pettyCashLimit) || 250000;
  if (rawAmount >= pettyLimit) {
    openSopLimitAlertModal({
      amount: rawAmount,
      type: 'expense',
      date,
      time,
      receiptNo,
      description,
      category,
      isCash: true,
      verified: false
    });
    return;
  }

  commitExpenseTransaction({
    date,
    time,
    receiptNo,
    description,
    category,
    amount: rawAmount,
    isCash: true
  });
}

async function commitExpenseTransaction(data) {
  if (!AppState.currentUser || !requireSpecificBranch('mencatat pengeluaran')) return;
  const mgr = isManager();
  const actorName = getActiveOperatorName();
  const brObj = getActiveBranchObj();
  const isVerified = data.verified !== undefined ? Boolean(data.verified) : mgr;
  const verifiedBy = isVerified ? (data.verifiedBy || actorName) : null;

  const txData = {
    id: `tx-exp-${Date.now()}`,
    branchId: AppState.activeBranchId,
    branchCode: brObj ? brObj.code : null,
    branchName: brObj ? brObj.name : null,
    time: data.time || '00:00',
    date: data.date,
    receiptNo: data.receiptNo || 'STR-00',
    description: data.description,
    category: data.category,
    channel: data.channel || (data.isCash === false ? 'Transfer' : 'Tunai'),
    type: 'expense',
    isCash: data.isCash !== undefined ? Boolean(data.isCash) : true,
    isModal: false,
    amountIn: 0,
    amountOut: data.amount,
    verified: isVerified,
    verifiedBy,
    shift: AppState.shift,
    cashier: actorName,
    createdById: AppState.currentUser.id,
    createdByName: actorName
  };

  AppState.transactions.push(txData);
  saveTransactionsToStorage();
  closeModal('expenseModal');

  if (API_CONFIG.isOnline) {
    const apiPayload = { ...txData };
    if (data.supervisorPin) apiPayload.supervisorPin = data.supervisorPin;
    const res = await apiFetch('/transactions', {
      method: 'POST',
      body: JSON.stringify(apiPayload)
    }).catch(e => ({ ok: false, data: { message: e.message } }));
    if (!res.ok) {
      showToast('Gagal simpan pengeluaran ke SQL: ' + (res.data?.message || 'Error'), 'warning');
    }
  }

  if (AppState.periodMode === 'day' && AppState.selectedDate !== data.date) {
    AppState.selectedDate = data.date;
    const filterDateInput = document.getElementById('filterDateInput');
    if (filterDateInput) filterDateInput.value = data.date;
    await loadDenominationsFromSql(data.date);
  }

  renderAll();
  showToast(`Pengeluaran kas kecil [${formatIndonesianShortDate(data.date)}] berhasil dicatat!`, 'success');
}

async function deleteTransaction(id) {
  if (!isManager()) {
    showToast('Akses ditolak: hanya Supervisor / Super Admin yang dapat menghapus transaksi.', 'warning');
    return;
  }

  const tx = AppState.transactions.find(t => t.id === id);
  if (!tx) return;

  if (confirm(`Yakin ingin menghapus transaksi "${tx.description}" (${formatRupiah(tx.amountIn || tx.amountOut)})?`)) {
    AppState.transactions = AppState.transactions.filter(t => t.id !== id);
    saveTransactionsToStorage();

    if (API_CONFIG.isOnline) {
      await apiFetch(`/transactions/${encodeURIComponent(id)}`, {
        method: 'DELETE'
      }).catch(e => console.warn('Gagal hapus transaksi dari SQL:', e));
    }

    renderAll();
    showToast('Transaksi telah dihapus.', 'info');
  }
}

async function clearAllTransactions() {
  if (!isManager()) {
    showToast('Akses ditolak: hanya Supervisor / Super Admin yang dapat mengosongkan transaksi.', 'warning');
    return;
  }

  const label = isAllBranchesMode() ? 'SELURUH CABANG' : `cabang ${getBranchLabelById(AppState.activeBranchId)}`;
  if (confirm(`Yakin ingin mengosongkan data transaksi untuk ${label}? Semua mutasi kas terkait akan dihapus dan kembali ke 0.`)) {
    if (isAllBranchesMode()) {
      AppState.transactions = [];
    } else {
      AppState.transactions = AppState.transactions.filter(tx => (tx.branchId || DEFAULT_BRANCH_ID) !== AppState.activeBranchId);
    }
    AppState.denominations = { ...DEFAULT_DENOMINATIONS_DATA };
    AppState.modalAwal = 0;
    saveTransactionsToStorage();
    saveDenominationsToStorage();

    if (API_CONFIG.isOnline) {
      const brParam = encodeURIComponent(AppState.activeBranchId || DEFAULT_BRANCH_ID);
      await apiFetch(`/transactions?branchId=${brParam}`, { method: 'DELETE' })
        .catch(e => console.warn('Gagal mengosongkan SQL:', e));
    }

    renderAll();
    showToast(`Data transaksi ${label} telah dikosongkan.`, 'info');
  }
}

async function toggleVerifyTransaction(id) {
  if (!isManager()) {
    showToast('Paraf verifikasi hanya dapat diberikan oleh Supervisor / Super Admin.', 'warning');
    return;
  }

  const tx = AppState.transactions.find(t => t.id === id);
  if (!tx) return;

  tx.verified = !tx.verified;
  tx.verifiedBy = tx.verified ? getActiveOperatorName() : null;
  saveTransactionsToStorage();

  if (API_CONFIG.isOnline) {
    await apiFetch(`/transactions/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ verified: tx.verified })
    }).catch(e => console.warn('Gagal update paraf ke SQL:', e));
  }

  renderAll();
  showToast(`Status verifikasi: ${tx.verified ? 'Terverifikasi (Paraf ✓)' : 'Batal Verifikasi'}`, 'info');
}

function openEditTransactionModal(id) {
  if (!isManager()) {
    showToast('Akses ditolak: hanya Supervisor / Super Admin yang dapat mengedit transaksi.', 'warning');
    return;
  }

  const tx = AppState.transactions.find(t => t.id === id);
  if (!tx) return;

  AppState.editingTransactionId = id;
  document.getElementById('editTxId').value = tx.id;
  document.getElementById('editTxReceipt').value = tx.receiptNo || '';
  document.getElementById('editTxDesc').value = tx.description || '';
  document.getElementById('editTxAmount').value = tx.type === 'income' ? tx.amountIn : tx.amountOut;

  openModal('editTransactionModal');
}

async function handleSaveEditTransaction(event) {
  event.preventDefault();
  if (!isManager()) return;

  const id = document.getElementById('editTxId').value;
  const tx = AppState.transactions.find(t => t.id === id);
  if (!tx) return;

  tx.receiptNo = document.getElementById('editTxReceipt').value.trim();
  tx.description = document.getElementById('editTxDesc').value.trim();
  const val = Number(document.getElementById('editTxAmount').value) || 0;

  if (tx.type === 'income') {
    tx.amountIn = val;
  } else {
    tx.amountOut = val;
  }
  tx.updatedBy = getActiveOperatorName();

  saveTransactionsToStorage();

  if (API_CONFIG.isOnline) {
    await apiFetch(`/transactions/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({
        receiptNo: tx.receiptNo,
        description: tx.description,
        amountIn: tx.amountIn,
        amountOut: tx.amountOut
      })
    }).catch(e => console.warn('Gagal update transaksi ke SQL:', e));
  }

  closeModal('editTransactionModal');
  renderAll();
  showToast('Perubahan transaksi disimpan!', 'success');
}

// ==============================================================================
// SOP-FIN-01 LIMIT ALERT MODAL (>= Rp 250.000)
// ==============================================================================

let pendingSopTransaction = null;

function openSopLimitAlertModal(txPayload) {
  pendingSopTransaction = txPayload;
  document.getElementById('sopAlertAmount').textContent = formatRupiah(txPayload.amount);
  document.getElementById('sopSupervisorPinInput').value = '';
  document.getElementById('sopPinErrorMsg').classList.add('hidden');
  applyRolePermissions();
  openModal('sopLimitAlertModal');
}

function handleSopRedirectToPo() {
  if (!pendingSopTransaction) return;
  pendingSopTransaction.isCash = false;
  pendingSopTransaction.channel = 'Transfer';
  pendingSopTransaction.description = `[PO / Pengadaan Kantor] ${pendingSopTransaction.description}`;
  commitExpenseTransaction(pendingSopTransaction);
  closeModal('sopLimitAlertModal');
  closeModal('expenseModal');
  showToast('Pengeluaran dialihkan ke Sistem Pengadaan PO (Non-Kasir).', 'success');
  pendingSopTransaction = null;
}

function handleSopDirectSupervisorApprove() {
  if (!pendingSopTransaction || !isManager()) return;
  pendingSopTransaction.description = `[Otorisasi Supervisor: ${getActiveOperatorName()}] ${pendingSopTransaction.description}`;
  pendingSopTransaction.verified = true;
  pendingSopTransaction.verifiedBy = getActiveOperatorName();
  commitExpenseTransaction(pendingSopTransaction);
  closeModal('sopLimitAlertModal');
  closeModal('expenseModal');
  showToast('Pengeluaran disetujui langsung oleh Supervisor / Super Admin.', 'warning');
  pendingSopTransaction = null;
}

async function handleSopOverrideWithPin() {
  if (!pendingSopTransaction) return;
  const pinInput = document.getElementById('sopSupervisorPinInput').value.trim();
  const errorMsg = document.getElementById('sopPinErrorMsg');

  let authorized = false;
  let supervisorName = AppState.supervisor;

  if (API_CONFIG.isOnline) {
    const res = await apiFetch('/auth/verify-supervisor', {
      method: 'POST',
      body: JSON.stringify({ branchId: AppState.activeBranchId, pin: pinInput })
    });
    if (res.ok && res.data && res.data.authorized) {
      authorized = true;
      supervisorName = res.data.supervisorName || supervisorName;
    }
  } else {
    const users = loadLocalUsersStore();
    const matchedSup = users.find(u =>
      u.isActive !== false && u.pinCode === pinInput &&
      (u.role === 'super_admin' || ((u.role === 'supervisor' || u.role === 'owner') && u.branchId === AppState.activeBranchId))
    );
    if (matchedSup) {
      authorized = true;
      supervisorName = matchedSup.fullName;
    } else if (pinInput && pinInput === AppState.shopProfile.supervisorPin) {
      authorized = true;
    }
  }

  if (!authorized) {
    errorMsg.classList.remove('hidden');
    return;
  }

  errorMsg.classList.add('hidden');
  pendingSopTransaction.description = `[Otorisasi Supervisor: ${supervisorName}] ${pendingSopTransaction.description}`;
  pendingSopTransaction.verified = true;
  pendingSopTransaction.verifiedBy = supervisorName;
  pendingSopTransaction.supervisorPin = pinInput;
  commitExpenseTransaction(pendingSopTransaction);
  closeModal('sopLimitAlertModal');
  closeModal('expenseModal');
  showToast(`Pengeluaran disetujui oleh Supervisor (${supervisorName}).`, 'warning');
  pendingSopTransaction = null;
}

// ==============================================================================
// DENOMINATIONS RECONCILIATION CALCULATOR (CLOSING SHIFT)
// ==============================================================================

function openCashCalculatorModal() {
  if (!requireSpecificBranch('menghitung fisik uang laci')) return;
  const mergedDenom = { ...DEFAULT_DENOMINATIONS_DATA, ...AppState.denominations };
  for (const key in mergedDenom) {
    const input = document.getElementById(`denom_${key}`);
    if (input) input.value = mergedDenom[key] || 0;
  }
  calculateDenominationsLive();
  openModal('cashCalculatorModal');
}

function calculateDenominationsLive() {
  const tempDenom = {};
  const keys = ['k100k', 'k50k', 'k20k', 'k10k', 'k5k', 'k2k', 'k1k', 'c1000', 'c500', 'c200', 'c100', 'c1'];
  
  keys.forEach(key => {
    const input = document.getElementById(`denom_${key}`);
    tempDenom[key] = input ? Math.max(0, parseInt(input.value) || 0) : 0;

    const subtotalEl = document.getElementById(`subtotal_${key}`);
    if (subtotalEl) {
      const val = getDenominationValue(key);
      subtotalEl.textContent = formatRupiah(tempDenom[key] * val);
    }
  });

  const totalFisik = calculateDenominationsTotal(tempDenom);
  const summary = calculateCashSummary();
  const selisih = totalFisik - summary.saldoAkhirBukuKas;

  document.getElementById('denomCalcTotalFisik').textContent = formatRupiah(totalFisik);
  document.getElementById('denomCalcSaldoBuku').textContent = formatRupiah(summary.saldoAkhirBukuKas);

  const selisihEl = document.getElementById('denomCalcSelisih');
  if (selisih === 0) {
    selisihEl.textContent = 'Rp 0 (SEIMBANG / PAS)';
    selisihEl.className = 'text-emerald-700 font-bold font-mono-num';
  } else if (selisih > 0) {
    selisihEl.textContent = `+${formatRupiah(selisih)} (SELISIH LEBIH)`;
    selisihEl.className = 'text-amber-700 font-bold font-mono-num';
  } else {
    selisihEl.textContent = `${formatRupiah(selisih)} (SELISIH KURANG)`;
    selisihEl.className = 'text-rose-700 font-bold font-mono-num';
  }
}

function getDenominationValue(key) {
  const dict = {
    k100k: 100000, k50k: 50000, k20k: 20000, k10k: 10000,
    k5k: 5000, k2k: 2000, k1k: 1000,
    c1000: 1000, c500: 500, c200: 200, c100: 100, c1: 1
  };
  return dict[key] || 0;
}

function saveDenominationsModal() {
  if (!requireSpecificBranch('menyimpan hitungan fisik laci')) return;
  const keys = ['k100k', 'k50k', 'k20k', 'k10k', 'k5k', 'k2k', 'k1k', 'c1000', 'c500', 'c200', 'c100', 'c1'];
  keys.forEach(key => {
    const input = document.getElementById(`denom_${key}`);
    AppState.denominations[key] = input ? Math.max(0, parseInt(input.value) || 0) : 0;
  });

  saveDenominationsToStorage();
  closeModal('cashCalculatorModal');
  renderAll();
  showToast('Hitungan kas fisik laci berhasil disimpan!', 'success');
}

// ==============================================================================
// MODAL MANAGEMENT & CHIPS
// ==============================================================================

function openModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
  }
}

function closeModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.add('hidden');
    document.body.classList.remove('overflow-hidden');
  }
}

function closeAllModals() {
  document.querySelectorAll('.modal-overlay').forEach(m => m.classList.add('hidden'));
  document.body.classList.remove('overflow-hidden');
}

function addExpenseChip(amount) {
  const input = document.getElementById('txExpAmountInput');
  const current = Number(input.value) || 0;
  input.value = current + amount;
}

// ==============================================================================
// DATE & PERIOD NAVIGATION CONTROLS
// ==============================================================================

async function setPeriodMode(mode) {
  AppState.periodMode = mode;
  const dayControls = document.getElementById('dayNavControls');
  const rangeControls = document.getElementById('rangeNavControls');
  const btnDay = document.getElementById('periodModeBtn-day');
  const btnRange = document.getElementById('periodModeBtn-range');

  if (mode === 'day') {
    dayControls.classList.remove('hidden');
    rangeControls.classList.add('hidden');
    btnDay.className = 'px-3 py-1.5 rounded-lg bg-white font-bold text-slate-900 shadow-sm transition';
    btnRange.className = 'px-3 py-1.5 rounded-lg text-slate-500 hover:text-slate-900 transition';
  } else {
    dayControls.classList.add('hidden');
    rangeControls.classList.remove('hidden');
    btnDay.className = 'px-3 py-1.5 rounded-lg text-slate-500 hover:text-slate-900 transition';
    btnRange.className = 'px-3 py-1.5 rounded-lg bg-white font-bold text-slate-900 shadow-sm transition';
  }
  if (API_CONFIG.isOnline && isAllBranchesMode()) await loadDataFromSql();
  else renderAll();
}

async function handleDateChange(newDate) {
  if (!newDate) return;
  AppState.selectedDate = newDate;
  if (API_CONFIG.isOnline && isAllBranchesMode()) await loadDataFromSql();
  else {
    await loadDenominationsFromSql(newDate);
    renderAll();
  }
}

async function navigateDate(days) {
  const parts = AppState.selectedDate.split('-').map(Number);
  const current = new Date(parts[0], parts[1] - 1, parts[2] + days);
  const formatted = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}-${String(current.getDate()).padStart(2, '0')}`;
  AppState.selectedDate = formatted;
  document.getElementById('filterDateInput').value = formatted;
  if (API_CONFIG.isOnline && isAllBranchesMode()) await loadDataFromSql();
  else {
    await loadDenominationsFromSql(formatted);
    renderAll();
  }
}

async function setTodayDate() {
  const todayStr = getSystemTodayString();
  AppState.selectedDate = todayStr;
  const filterDateInput = document.getElementById('filterDateInput');
  if (filterDateInput) filterDateInput.value = todayStr;
  if (API_CONFIG.isOnline && isAllBranchesMode()) await loadDataFromSql();
  else {
    await loadDenominationsFromSql(todayStr);
    renderAll();
  }
  showToast(`Buku Kas ditampilkan untuk Hari Ini (${formatIndonesianDate(todayStr)})`, 'info');
}

async function applyDateRange() {
  const start = document.getElementById('rangeStartDateInput').value;
  const end = document.getElementById('rangeEndDateInput').value;
  if (!start || !end) {
    showToast('Tentukan tanggal mulai dan selesai.', 'warning');
    return;
  }
  if (start > end) {
    showToast('Tanggal mulai tidak boleh lebih dari tanggal selesai.', 'warning');
    return;
  }
  AppState.rangeStartDate = start;
  AppState.rangeEndDate = end;
  if (API_CONFIG.isOnline && isAllBranchesMode()) await loadDataFromSql();
  else renderAll();
}

// ==============================================================================
// FILTERING & SEARCH CONTROLS
// ==============================================================================

function handleSearchInput(value) {
  AppState.filter.keyword = value.trim();
  renderTransactionTable();
}

function handleChannelFilter(ch) {
  AppState.filter.channel = ch;
  renderTransactionTable();
}

function handleTypeFilter(type) {
  AppState.filter.type = type;
  renderTransactionTable();
}

// ==============================================================================
// DUAL PRINT LAYOUT ENGINE (A4 SOP-FIN-01 FORM & THERMAL POS RECEIPT)
// ==============================================================================

function printSopFormA4() {
  const summary = calculateCashSummary();
  const transactions = getFilteredTransactions();
  transactions.sort((a, b) => (a.time || '00:00').localeCompare(b.time || '00:00'));

  let tableRowsHtml = '';
  const maxRows = Math.max(12, transactions.length);

  for (let i = 0; i < maxRows; i++) {
    const tx = transactions[i];
    if (tx) {
      const actor = tx.createdByName || tx.cashier || '';
      const brTag = isAllBranchesMode() && tx.branchCode ? `[${tx.branchCode}] ` : '';
      tableRowsHtml += `
        <tr>
          <td style="text-align:center; padding: 4px; border: 1px solid #334155; font-size: 8.5pt;">${i + 1}</td>
          <td style="text-align:center; padding: 4px; border: 1px solid #334155; font-size: 8.5pt;">${escapeHtml(tx.time || '-')}</td>
          <td style="padding: 4px 6px; border: 1px solid #334155; font-size: 8.5pt; font-weight: bold;">${escapeHtml(tx.receiptNo || '-')}</td>
          <td style="padding: 4px 6px; border: 1px solid #334155; font-size: 8.5pt;">${escapeHtml(brTag + tx.description)}${actor ? ` <span style="color:#475569; font-size:7pt;">(${escapeHtml(actor)})</span>` : ''}</td>
          <td style="padding: 4px 6px; border: 1px solid #334155; font-size: 8.5pt;">${escapeHtml(tx.category)}</td>
          <td style="text-align:right; padding: 4px 6px; border: 1px solid #334155; font-size: 8.5pt; font-weight: bold;">${tx.amountIn > 0 ? formatNumberOnly(tx.amountIn) : '-'}</td>
          <td style="text-align:right; padding: 4px 6px; border: 1px solid #334155; font-size: 8.5pt; font-weight: bold;">${tx.amountOut > 0 ? formatNumberOnly(tx.amountOut) : '-'}</td>
          <td style="text-align:center; padding: 4px; border: 1px solid #334155; font-size: 8.5pt;">${tx.verified ? '✓' : ''}</td>
        </tr>
      `;
    } else {
      tableRowsHtml += `
        <tr>
          <td style="text-align:center; padding: 6px; border: 1px solid #334155; font-size: 8.5pt;">${i + 1}</td>
          <td style="border: 1px solid #334155;"></td>
          <td style="border: 1px solid #334155;"></td>
          <td style="border: 1px solid #334155;"></td>
          <td style="border: 1px solid #334155;"></td>
          <td style="border: 1px solid #334155;"></td>
          <td style="border: 1px solid #334155;"></td>
          <td style="border: 1px solid #334155;"></td>
        </tr>
      `;
    }
  }

  const dateParts = AppState.selectedDate.split('-');
  const displayFormattedDate = `${dateParts[2]} / ${dateParts[1]} / ${dateParts[0]}`;
  const activeOperator = getActiveOperatorName();
  const branchTitle = isAllBranchesMode() ? 'SNAPRINT PUSAT (SEMUA CABANG)' : (getActiveBranchObj()?.name || AppState.shopProfile.name);

  const a4Container = document.getElementById('printA4Document');
  a4Container.innerHTML = `
    <div style="font-family: Arial, sans-serif; color: #000; width: 100%; max-width: 200mm; margin: 0 auto; line-height: 1.25;">
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 8px;">
        <tr>
          <td style="vertical-align: top;">
            <div style="font-size: 16pt; font-weight: 900; letter-spacing: -0.5px;">${escapeHtml(branchTitle)}</div>
            <div style="font-size: 7.5pt; font-weight: bold; color: #334155; margin-top: 2px;">
              ${escapeHtml(AppState.shopProfile.tagline)} • BUKU KAS HARIAN TUNAI
            </div>
          </td>
          <td style="vertical-align: top; text-align: right;">
            <div style="background: #0f172a; color: #fff; padding: 4px 10px; border-radius: 4px; display: inline-block; text-align: right;">
              <div style="font-size: 9pt; font-weight: 800;">FORMULIR KAS KECIL</div>
              <div style="font-size: 7pt;">Batas Max: Rp ${formatNumberOnly(AppState.shopProfile.pettyCashLimit)} / Transaksi</div>
            </div>
          </td>
        </tr>
      </table>

      <table style="width: 100%; border-collapse: collapse; border: 1px solid #334155; margin-bottom: 8px; font-size: 8pt; background: #fafafa;">
        <tr>
          <td style="padding: 6px; border: 1px solid #334155; width: 25%;">
            <div style="font-size: 6.5pt; font-weight: bold; color: #475569;">TANGGAL OPERASIONAL</div>
            <div style="font-size: 8.5pt; font-weight: bold; margin-top: 2px;">[ ${displayFormattedDate} ]</div>
          </td>
          <td style="padding: 6px; border: 1px solid #334155; width: 25%;">
            <div style="font-size: 6.5pt; font-weight: bold; color: #475569;">PEMBUAT LAPORAN / KASIR</div>
            <div style="font-size: 8.5pt; font-weight: bold; margin-top: 2px;">[ ${escapeHtml(activeOperator)} ]</div>
          </td>
          <td style="padding: 6px; border: 1px solid #334155; width: 25%;">
            <div style="font-size: 6.5pt; font-weight: bold; color: #475569;">SHIFT / JAM KERJA</div>
            <div style="font-size: 8.5pt; font-weight: bold; margin-top: 2px;">[ ${escapeHtml(AppState.shift)} ]</div>
          </td>
          <td style="padding: 6px; border: 1px solid #334155; width: 25%;">
            <div style="font-size: 6.5pt; font-weight: bold; color: #475569;">SALDO AWAL LACI (MODAL)</div>
            <div style="font-size: 8.5pt; font-weight: bold; margin-top: 2px;">Rp [ ${formatNumberOnly(summary.saldoModalAwal)} ]</div>
          </td>
        </tr>
      </table>

      <div style="border: 1px solid #64748b; border-left: 3px solid #0284c7; background: #f0f9ff; padding: 5px 8px; font-size: 7pt; margin-bottom: 8px; line-height: 1.3;">
        <strong>Aturan Transaksi Kasir:</strong> Seluruh pemasukan tunai wajib dicatat beserta nomor nota resmi. Pengeluaran tunai langsung dibatasi maksimal <strong>Rp ${formatNumberOnly(AppState.shopProfile.pettyCashLimit)} per nota</strong> untuk kebutuhan operasional kecil. Belanja di atas Rp ${formatNumberOnly(AppState.shopProfile.pettyCashLimit)} wajib melalui pengajuan PO di sistem utama.
      </div>

      <table style="width: 100%; border-collapse: collapse; margin-bottom: 8px;">
        <thead>
          <tr style="background: #f1f5f9;">
            <th style="padding: 5px 4px; border: 1px solid #334155; font-size: 7.5pt; text-align: center; width: 4%;">NO</th>
            <th style="padding: 5px 4px; border: 1px solid #334155; font-size: 7.5pt; text-align: center; width: 8%;">WAKTU</th>
            <th style="padding: 5px 6px; border: 1px solid #334155; font-size: 7.5pt; text-align: left; width: 15%;">NO. BUKTI / NOTA</th>
            <th style="padding: 5px 6px; border: 1px solid #334155; font-size: 7.5pt; text-align: left; width: 32%;">KETERANGAN TRANSAKSI</th>
            <th style="padding: 5px 6px; border: 1px solid #334155; font-size: 7.5pt; text-align: left; width: 18%;">KATEGORI AKUN</th>
            <th style="padding: 5px 6px; border: 1px solid #334155; font-size: 7.5pt; text-align: right; width: 11%;">MASUK (RP)</th>
            <th style="padding: 5px 6px; border: 1px solid #334155; font-size: 7.5pt; text-align: right; width: 11%;">KELUAR (&lt;250RB)</th>
            <th style="padding: 5px 4px; border: 1px solid #334155; font-size: 7.5pt; text-align: center; width: 5%;">PARAF</th>
          </tr>
        </thead>
        <tbody>
          ${tableRowsHtml}
        </tbody>
        <tfoot>
          <tr style="background: #e2e8f0; font-weight: bold; font-size: 8pt;">
            <td colspan="5" style="padding: 6px; border: 1px solid #334155; text-align: right;">TOTAL MUTASI HARI INI</td>
            <td style="padding: 6px; border: 1px solid #334155; text-align: right;">Rp ${formatNumberOnly(summary.totalMutasiMasukKas)}</td>
            <td style="padding: 6px; border: 1px solid #334155; text-align: right;">Rp ${formatNumberOnly(summary.totalSemuaPengeluaranKas ?? summary.totalPengeluaranKasKecil)}</td>
            <td style="border: 1px solid #334155;"></td>
          </tr>
        </tfoot>
      </table>

      <table style="width: 100%; border-collapse: collapse; margin-bottom: 8px;">
        <tr>
          <td style="width: 55%; vertical-align: top; padding-right: 6px;">
            <div style="border: 1px solid #334155; border-radius: 3px; padding: 8px;">
              <div style="font-size: 8pt; font-weight: 800; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-bottom: 6px;">
                REKAPITULASI POSISI KAS LACI (CLOSING SHIFT)
              </div>
              <table style="width: 100%; font-size: 7.5pt; line-height: 1.5;">
                <tr>
                  <td>A. Saldo Modal Kas Awal</td>
                  <td style="text-align: right; font-weight: bold;">Rp ${formatNumberOnly(summary.saldoModalAwal)}</td>
                </tr>
                <tr>
                  <td>B. Total Pemasukan Tunai Laci</td>
                  <td style="text-align: right; font-weight: bold;">(+) Rp ${formatNumberOnly(summary.totalPemasukanTunai)}</td>
                </tr>
                ${Number(summary.totalPenarikanOwner || 0) > 0 ? `
                <tr>
                  <td>C. Total Penarikan Cash Owner</td>
                  <td style="text-align: right; font-weight: bold;">(-) Rp ${formatNumberOnly(summary.totalPenarikanOwner)}</td>
                </tr>
                ` : ''}
                <tr>
                  <td>D. Total Pengeluaran Kas Kecil (&lt;250rb)</td>
                  <td style="text-align: right; font-weight: bold;">(-) Rp ${formatNumberOnly(summary.totalPengeluaranKasKecil)}</td>
                </tr>
                <tr style="border-top: 1px dashed #64748b; font-weight: bold;">
                  <td style="padding-top: 3px;">E. SALDO AKHIR BUKU KAS (${Number(summary.totalPenarikanOwner || 0) > 0 ? 'A + B - C - D' : 'A + B - D'})</td>
                  <td style="padding-top: 3px; text-align: right; font-size: 8.5pt;">Rp ${formatNumberOnly(summary.saldoAkhirBukuKas)}</td>
                </tr>
                <tr>
                  <td>F. Total Fisik Uang Tunai di Laci</td>
                  <td style="text-align: right; font-weight: bold;">Rp [ ${formatNumberOnly(summary.totalFisikUangLaci)} ]</td>
                </tr>
                <tr style="font-weight: bold;">
                  <td>G. Selisih Kasir (Fisik - Buku)</td>
                  <td style="text-align: right;">Rp [ ${summary.selisihKasir} ] (${summary.selisihKasir === 0 ? 'SEIMBANG' : summary.selisihKasir > 0 ? 'LEBIH' : 'KURANG'})</td>
                </tr>
              </table>

              <div style="margin-top: 6px; padding-top: 4px; border-top: 1px dotted #94a3b8; font-size: 7pt; color: #334155;">
                <strong>Ringkasan Total Pemasukan Hari Ini:</strong><br>
                • Tunai: Rp ${formatNumberOnly(summary.totalPemasukanTunai)} | • QRIS: Rp ${formatNumberOnly(summary.totalPemasukanQris)} | • Transfer: Rp ${formatNumberOnly(summary.totalPemasukanTransfer)}<br>
                <strong>Total Omset Pemasukan: Rp ${formatNumberOnly(summary.totalPemasukanHariIni)}</strong>
              </div>
            </div>
          </td>

          <td style="width: 45%; vertical-align: top; padding-left: 6px;">
            <div style="border: 1px solid #334155; border-radius: 3px; padding: 8px;">
              <div style="font-size: 8pt; font-weight: 800; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-bottom: 8px;">
                LEMBAR PENGESAHAN &amp; VERIFIKASI
              </div>
              <table style="width: 100%; text-align: center; font-size: 7.5pt;">
                <tr>
                  <td style="width: 50%;">Dibuat oleh (Pembuat Laporan):</td>
                  <td style="width: 50%;">Diperiksa (Supervisor/Admin):</td>
                </tr>
                <tr>
                  <td style="height: 48px; vertical-align: bottom;">
                    <div>( ${escapeHtml(activeOperator)} )</div>
                    <div style="font-size: 6.5pt; color: #475569;">Tgl: ${displayFormattedDate}</div>
                  </td>
                  <td style="height: 48px; vertical-align: bottom;">
                    <div>( ${escapeHtml(AppState.supervisor)} )</div>
                    <div style="font-size: 6.5pt; color: #475569;">Tgl: ${displayFormattedDate}</div>
                  </td>
                </tr>
              </table>
              <div style="font-size: 6.5pt; font-style: italic; color: #475569; margin-top: 8px; border-top: 1px dashed #cbd5e1; padding-top: 4px;">
                *Seluruh struk/nota belanja wajib di-staples di balik lembar laporan ini saat serah terima kas.
              </div>
            </div>
          </td>
        </tr>
      </table>

      <table style="width: 100%; border-top: 1px solid #94a3b8; padding-top: 4px; font-size: 6.5pt; color: #475569;">
        <tr>
          <td>${escapeHtml(branchTitle)} • Sistem Kontrol Kas Multi-Cabang</td>
          <td style="text-align: right;">Dokumen: SOP-FIN-01 • Halaman 1 dari 2</td>
        </tr>
      </table>
    </div>
  `;

  document.body.classList.remove('printing-thermal');
  document.body.classList.add('printing-a4');
  window.print();
}

function printThermalReceipt() {
  const summary = calculateCashSummary();
  const activeOperator = getActiveOperatorName();
  const branchTitle = isAllBranchesMode() ? 'SNAPRINT PUSAT' : (getActiveBranchObj()?.name || AppState.shopProfile.name);

  const receiptContainer = document.getElementById('printThermalReceipt');
  receiptContainer.innerHTML = `
    <div style="text-align: center; margin-bottom: 6px;">
      <div style="font-weight: 900; font-size: 11pt;">${escapeHtml(branchTitle)}</div>
      <div style="font-size: 8pt;">${escapeHtml(AppState.shopProfile.tagline)}</div>
      <div style="font-size: 7.5pt;">${escapeHtml(AppState.shopProfile.address)}</div>
      <div class="thermal-divider"></div>
      <div style="font-size: 8.5pt; font-weight: bold;">TOTAL PEMASUKAN &amp; POSISI KAS</div>
      <div style="font-size: 7.5pt;">${formatIndonesianDate(AppState.selectedDate)} • ${escapeHtml(AppState.shift)}</div>
      <div style="font-size: 7.5pt;">Pembuat: ${escapeHtml(activeOperator)} | Spv: ${escapeHtml(AppState.supervisor)}</div>
      <div class="thermal-divider"></div>
    </div>

    <div style="font-size: 8.5pt; line-height: 1.5;">
      <div style="font-weight: bold; margin-bottom: 3px;">TOTAL PEMASUKAN HARI INI:</div>
      <div style="display: flex; justify-content: space-between;">
        <span>• Tunai:</span>
        <span style="font-weight: bold;">${formatRupiah(summary.totalPemasukanTunai)}</span>
      </div>
      <div style="display: flex; justify-content: space-between;">
        <span>• QRIS:</span>
        <span style="font-weight: bold;">${formatRupiah(summary.totalPemasukanQris)}</span>
      </div>
      <div style="display: flex; justify-content: space-between;">
        <span>• Transfer:</span>
        <span style="font-weight: bold;">${formatRupiah(summary.totalPemasukanTransfer)}</span>
      </div>
      <div style="display: flex; justify-content: space-between; font-weight: 900; margin-top: 3px; border-top: 1px dashed #64748b; padding-top: 2px;">
        <span>TOTAL OMSET:</span>
        <span>${formatRupiah(summary.totalPemasukanHariIni)}</span>
      </div>
    </div>

    <div class="thermal-double-divider"></div>

    <div style="font-size: 8.5pt; line-height: 1.5;">
      <div style="font-weight: bold; margin-bottom: 3px;">KAS TUNAI LACI:</div>
      <div style="display: flex; justify-content: space-between;">
        <span>Modal Awal:</span>
        <span>${formatRupiah(summary.saldoModalAwal)}</span>
      </div>
      <div style="display: flex; justify-content: space-between;">
        <span>(+) Masuk Tunai:</span>
        <span>${formatRupiah(summary.totalPemasukanTunai)}</span>
      </div>
      <div style="display: flex; justify-content: space-between;">
        <span>(-) Kas Kecil:</span>
        <span>${formatRupiah(summary.totalPengeluaranKasKecil)}</span>
      </div>
      ${Number(summary.totalPenarikanOwner || 0) > 0 ? `
      <div style="display: flex; justify-content: space-between;">
        <span>(-) Tarik Cash Owner:</span>
        <span>${formatRupiah(summary.totalPenarikanOwner)}</span>
      </div>
      ` : ''}
      <div class="thermal-divider"></div>
      <div style="display: flex; justify-content: space-between; font-weight: 900; font-size: 9.5pt;">
        <span>SALDO TUNAI LACI:</span>
        <span>${formatRupiah(summary.saldoAkhirBukuKas)}</span>
      </div>
      <div style="display: flex; justify-content: space-between; margin-top: 2px;">
        <span>Fisik Uang Laci:</span>
        <span>${formatRupiah(summary.totalFisikUangLaci)}</span>
      </div>
      <div style="display: flex; justify-content: space-between; font-weight: bold;">
        <span>Status:</span>
        <span>${summary.statusSelisih}</span>
      </div>
    </div>

    <div class="thermal-divider"></div>

    <div style="text-align: center; font-size: 7.5pt; margin-top: 6px;">
      <div>Dokumen Resmi: SOP-FIN-01</div>
      <div>Terima Kasih Atas Kerjasama Anda</div>
    </div>
  `;

  document.body.classList.remove('printing-a4');
  document.body.classList.add('printing-thermal');
  window.print();
}

// ==============================================================================
// EXPORT TO EXCEL & BACKUP/RESTORE ENGINE
// ==============================================================================

function exportToExcel() {
  const transactions = getFilteredTransactions();
  const summary = calculateCashSummary();
  const activeOperator = getActiveOperatorName();
  const branchTitle = isAllBranchesMode() ? 'SEMUA CABANG' : getBranchLabelById(AppState.activeBranchId);

  let csvContent = '\uFEFF';
  csvContent += `SNAPRINT MULTI-CABANG - BUKU KAS HARIAN TUNAI (SOP-FIN-01)\n`;
  csvContent += `Cabang:;${branchTitle}\n`;
  csvContent += `Tanggal:;${AppState.selectedDate}\n`;
  csvContent += `Pembuat Laporan:;${activeOperator}\n`;
  csvContent += `Shift:;${AppState.shift}\n\n`;

  csvContent += `RINGKASAN TOTAL PEMASUKAN HARI INI\n`;
  csvContent += `Pemasukan Tunai:;${summary.totalPemasukanTunai}\n`;
  csvContent += `Pemasukan QRIS:;${summary.totalPemasukanQris}\n`;
  csvContent += `Pemasukan Transfer:;${summary.totalPemasukanTransfer}\n`;
  csvContent += `TOTAL PEMASUKAN HARI INI:;${summary.totalPemasukanHariIni}\n\n`;

  csvContent += `REKAPITULASI POSISI KAS LACI\n`;
  csvContent += `A. Saldo Modal Kas Awal:;${summary.saldoModalAwal}\n`;
  csvContent += `B. Total Pemasukan Tunai:;${summary.totalPemasukanTunai}\n`;
  if (Number(summary.totalPenarikanOwner || 0) > 0) {
    csvContent += `C. Total Penarikan Cash Owner:;${summary.totalPenarikanOwner}\n`;
  }
  csvContent += `D. Total Kas Kecil (<250rb):;${summary.totalPengeluaranKasKecil}\n`;
  csvContent += `E. SALDO AKHIR BUKU KAS:;${summary.saldoAkhirBukuKas}\n`;
  csvContent += `F. Total Fisik Laci:;${summary.totalFisikUangLaci}\n`;
  csvContent += `G. Selisih:;${summary.selisihKasir} (${summary.statusSelisih})\n\n`;

  csvContent += `TABEL TRANSAKSI MUTASI\n`;
  csvContent += `NO;CABANG;WAKTU;NO. BUKTI;KETERANGAN;CHANNEL;KATEGORI;MASUK (RP);KELUAR (RP);PELAKU;PARAF;VERIFIKATOR\n`;

  transactions.forEach((tx, idx) => {
    const actor = tx.createdByName || tx.cashier || '';
    const verBy = tx.verifiedBy || '';
    const brCode = tx.branchCode || tx.branchId || '';
    csvContent += `${idx + 1};"${brCode}";"${tx.time || ''}";"${tx.receiptNo || ''}";"${(tx.description || '').replace(/"/g, '""')}";"${getTransactionChannel(tx)}";"${tx.category}";${tx.amountIn || 0};${tx.amountOut || 0};"${actor}";"${tx.verified ? 'Verifikasi' : 'Menunggu'}";"${verBy}"\n`;
  });

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `Buku_Kas_${AppState.activeBranchId}_${AppState.selectedDate}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  showToast('File Excel/CSV berhasil diunduh!', 'success');
}

function exportBackupJSON() {
  if (!isManager()) {
    showToast('Ekspor cadangan JSON khusus Supervisor / Super Admin.', 'warning');
    return;
  }
  const payload = {
    appName: 'SNAPRINT_MULTIBRANCH_CASH_SYSTEM',
    version: '2026.12-multibranch',
    exportDate: new Date().toISOString(),
    branchId: AppState.activeBranchId,
    branches: AppState.branches,
    shopProfile: AppState.shopProfile,
    expenseCategories: AppState.expenseCategories,
    incomeCategories: AppState.incomeCategories,
    denominations: AppState.denominations,
    transactions: isAllBranchesMode()
      ? AppState.transactions
      : AppState.transactions.filter(t => (t.branchId || DEFAULT_BRANCH_ID) === AppState.activeBranchId)
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Backup_Kas_${AppState.activeBranchId}_${new Date().toISOString().split('T')[0]}.json`;
  link.click();
  showToast('Cadangan database JSON berhasil diekspor!', 'success');
}

function importBackupJSON(fileInput) {
  if (!isManager()) {
    showToast('Pemulihan cadangan JSON khusus Supervisor / Super Admin.', 'warning');
    return;
  }
  if (!requireSpecificBranch('memulihkan cadangan JSON')) return;

  const file = fileInput.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const data = JSON.parse(e.target.result);
      if (data.transactions && Array.isArray(data.transactions)) {
        const imported = data.transactions.map(t => ({
          ...t,
          branchId: AppState.activeBranchId
        }));
        const otherBranchTx = AppState.transactions.filter(t => (t.branchId || DEFAULT_BRANCH_ID) !== AppState.activeBranchId);
        AppState.transactions = [...otherBranchTx, ...imported];

        if (data.shopProfile) AppState.shopProfile = { ...AppState.shopProfile, ...data.shopProfile, id: AppState.activeBranchId };
        if (data.denominations) AppState.denominations = data.denominations;
        if (data.expenseCategories) AppState.expenseCategories = data.expenseCategories;
        if (data.incomeCategories) AppState.incomeCategories = data.incomeCategories;

        saveTransactionsToStorage();
        saveSettingsToStorage();
        saveDenominationsToStorage();
        saveCategoriesToStorage();

        if (API_CONFIG.isOnline) {
          syncLocalToSql();
        }

        renderAll();
        showToast('Database cabang berhasil dipulihkan dari file JSON!', 'success');
        closeModal('settingsModal');
      } else {
        showToast('Format file JSON tidak valid.', 'error');
      }
    } catch (err) {
      showToast('Gagal membaca file JSON: ' + err.message, 'error');
    }
  };
  reader.readAsText(file);
}

// ==============================================================================
// SETTINGS & PROFILE MANAGEMENT (PER CABANG)
// ==============================================================================

function openSettingsModal() {
  if (!isManager()) {
    showToast('Akses ditolak: pengaturan cabang khusus Supervisor / Super Admin.', 'warning');
    return;
  }
  if (!requireSpecificBranch('membuka pengaturan cabang')) return;

  populatePembuatLaporanDropdowns();
  document.getElementById('setStoreName').value = AppState.shopProfile.name;
  document.getElementById('setStoreTagline').value = AppState.shopProfile.tagline;
  document.getElementById('setStoreAddress').value = AppState.shopProfile.address;
  document.getElementById('setStorePhone').value = AppState.shopProfile.phone;
  document.getElementById('setCashierName').value = AppState.shopProfile.cashierName || AppState.cashier;
  document.getElementById('setSupervisorName').value = AppState.supervisor;
  document.getElementById('setShiftName').value = AppState.shift;
  document.getElementById('setModalAwal').value = AppState.modalAwal;
  document.getElementById('setPettyLimit').value = AppState.shopProfile.pettyCashLimit;
  document.getElementById('setSupervisorPin').value = AppState.shopProfile.supervisorPin || '';

  openModal('settingsModal');
}

function saveSettingsModal(event) {
  event.preventDefault();
  if (!isManager() || !requireSpecificBranch('menyimpan pengaturan cabang')) return;

  AppState.shopProfile.id = AppState.activeBranchId;
  AppState.shopProfile.name = document.getElementById('setStoreName').value.trim() || DEFAULT_SHOP_PROFILE.name;
  AppState.shopProfile.tagline = document.getElementById('setStoreTagline').value.trim();
  AppState.shopProfile.address = document.getElementById('setStoreAddress').value.trim();
  AppState.shopProfile.phone = document.getElementById('setStorePhone').value.trim();
  
  AppState.shopProfile.cashierName = document.getElementById('setCashierName').value.trim() || 'Aninditha Aisya Puteri';
  AppState.supervisor = document.getElementById('setSupervisorName').value.trim() || 'Supervisor';
  AppState.shopProfile.supervisorName = AppState.supervisor;
  AppState.shift = document.getElementById('setShiftName').value.trim() || 'Shift 1 / Pagi - Sore';
  AppState.shopProfile.shiftName = AppState.shift;
  AppState.modalAwal = Number(document.getElementById('setModalAwal').value) || 0;
  AppState.shopProfile.defaultModalAwal = AppState.modalAwal;
  AppState.shopProfile.pettyCashLimit = Number(document.getElementById('setPettyLimit').value) || 250000;
  AppState.shopProfile.supervisorPin = document.getElementById('setSupervisorPin').value.trim() || '2209';

  const brIdx = AppState.branches.findIndex(b => b.id === AppState.activeBranchId);
  if (brIdx !== -1) {
    AppState.branches[brIdx] = { ...AppState.branches[brIdx], ...AppState.shopProfile };
    saveLocalBranchesStore(AppState.branches);
    populateBranchDropdowns();
  }

  saveSettingsToStorage();
  closeModal('settingsModal');
  renderAll();
  showToast('Pengaturan cabang berhasil disimpan!', 'success');
}

// ==============================================================================
// UTILITY & FORMATTERS
// ==============================================================================

function formatRupiah(num) {
  const val = Number(num) || 0;
  return 'Rp ' + val.toLocaleString('id-ID');
}

function formatNumberOnly(num) {
  const val = Number(num) || 0;
  return val.toLocaleString('id-ID');
}

function formatIndonesianDate(dateStr) {
  if (!dateStr) return '';
  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

  const d = new Date(dateStr + 'T00:00:00');
  const dayName = days[d.getDay()];
  const day = d.getDate();
  const monthName = months[d.getMonth()];
  const year = d.getFullYear();

  return `${dayName}, ${day} ${monthName} ${year}`;
}

function formatIndonesianShortDate(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  const bgColors = {
    success: 'bg-emerald-600 text-white',
    error: 'bg-rose-600 text-white',
    warning: 'bg-amber-600 text-white',
    info: 'bg-slate-900 text-white'
  };

  const icons = {
    success: 'fa-circle-check',
    error: 'fa-circle-xmark',
    warning: 'fa-triangle-exclamation',
    info: 'fa-circle-info'
  };

  toast.className = `flex items-center space-x-2 px-4 py-3 rounded-xl shadow-lg text-xs font-semibold transform transition-all duration-300 translate-y-2 opacity-0 ${bgColors[type] || bgColors.info}`;
  toast.innerHTML = `
    <i class="fa-solid ${icons[type] || icons.info}"></i>
    <span>${escapeHtml(message)}</span>
  `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.remove('translate-y-2', 'opacity-0');
  }, 10);

  setTimeout(() => {
    toast.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}

window.addEventListener('DOMContentLoaded', initApp);
