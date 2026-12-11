// ========== GLOBAL VARIABLES ==========
let currentUser = null;
let allRequests = [];
let deployedUnits = [];
let selectedRole = null;
let isEditing = false;
let allBitBranches = [];
let currentTab = 'dashboard';
let ditBranches = [];

// ========== HELPER FUNCTIONS ==========
function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast ${type === 'success' ? 'bg-green-500' : 'bg-red-500'} text-white px-6 py-3 rounded-lg shadow-lg flex items-center`;
    toast.innerHTML = `<i class="fas ${type === 'success' ? 'fa-check-circle' : 'fa-exclamation-circle'} mr-2"></i> ${message}`;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

async function logout() { 
    await fetch('/logout'); 
    window.location.href = '/'; 
}

// ========== SECURITY: 10-MINUTE IDLE AUTO-LOGOUT ==========
// Whole system: if the user does not use the website for
// 10 minutes, they are automatically logged out. Activity is
// mouse, keyboard, click, touch or scroll, in any open tab
// (shared through localStorage). While active, the browser pings
// the server at most once a minute to slide the server-side
// 10-minute session expiry forward. No activity = no ping, so
// the server session also expires on its own. A warning banner
// appears 1 minute before logout so work is not lost by surprise.
const IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const IDLE_WARNING_MS = 9 * 60 * 1000;
let lastActivityAt = Date.now();
let lastActivityStoredAt = 0;
let lastKeepaliveAt = Date.now();
let idleWarningShown = false;
let idleLogoutStarted = false;

function recordActivity() {
    lastActivityAt = Date.now();
    idleWarningShown = false;
    const banner = document.getElementById('idleWarningBanner');
    if (banner) banner.remove();
    if (lastActivityAt - lastActivityStoredAt >= 5000) {
        lastActivityStoredAt = lastActivityAt;
        try { localStorage.setItem('portalLastActivity', String(lastActivityAt)); } catch (e) {}
    }
}

function latestActivityAt() {
    let latest = lastActivityAt;
    try {
        const stored = parseInt(localStorage.getItem('portalLastActivity') || '0', 10);
        if (stored > latest) latest = stored;
    } catch (e) {}
    return latest;
}

function showIdleWarning(secondsLeft) {
    let banner = document.getElementById('idleWarningBanner');
    if (!banner) {
        banner = document.createElement('div');
        banner.id = 'idleWarningBanner';
        banner.className = 'fixed top-4 left-1/2 -translate-x-1/2 z-[9999] bg-red-600 text-white px-6 py-3 rounded-lg shadow-lg flex items-center gap-4';
        banner.innerHTML = '<span id="idleWarningText"></span>'
            + '<button type="button" class="bg-white text-red-600 font-semibold px-3 py-1 rounded" onclick="recordActivity()">Stay logged in</button>';
        document.body.appendChild(banner);
    }
    const text = document.getElementById('idleWarningText');
    if (text) text.textContent = `You will be logged out in ${secondsLeft} seconds due to inactivity.`;
}

async function idleLogout() {
    if (idleLogoutStarted) return;
    idleLogoutStarted = true;
    try { await fetch('/api/logout', { method: 'POST' }); } catch (e) {}
    window.location.href = '/?timeout=1';
}

// Security: refreshing the page automatically logs the user out.
// Only a real reload (F5, Ctrl+R, pull-to-refresh) counts — the
// normal redirect from login to the dashboard does not.
function isPageRefresh() {
    try {
        const entries = performance.getEntriesByType('navigation');
        if (entries && entries.length > 0) return entries[0].type === 'reload';
    } catch (e) {}
    return false;
}

async function refreshLogout() {
    if (idleLogoutStarted) return;
    idleLogoutStarted = true;
    try { await fetch('/api/logout', { method: 'POST' }); } catch (e) {}
    window.location.href = '/?refresh=1';
}

function checkIdleTimeout() {
    const idleFor = Date.now() - latestActivityAt();
    if (idleFor >= IDLE_TIMEOUT_MS) { idleLogout(); return; }
    if (idleFor >= IDLE_WARNING_MS) {
        idleWarningShown = true;
        showIdleWarning(Math.max(1, Math.ceil((IDLE_TIMEOUT_MS - idleFor) / 1000)));
        return;
    }
    if (idleWarningShown) {
        // Activity in another tab reset the timer.
        idleWarningShown = false;
        const banner = document.getElementById('idleWarningBanner');
        if (banner) banner.remove();
    }
    // Active in the last minute: ping the server (at most once a
    // minute) so its 10-minute session expiry slides forward.
    if (idleFor < 60 * 1000 && Date.now() - lastKeepaliveAt >= 60 * 1000) {
        lastKeepaliveAt = Date.now();
        fetch('/api/session/keepalive').then(res => {
            if (res.status === 401) idleLogout();
        }).catch(() => {});
    }
}

function startIdleTimeout() {
    recordActivity();
    ['mousemove', 'mousedown', 'keydown', 'click', 'touchstart', 'scroll', 'wheel'].forEach(eventName => {
        document.addEventListener(eventName, recordActivity, { passive: true });
    });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) checkIdleTimeout();
    });
    setInterval(checkIdleTimeout, 5000);
}

// ========== MODAL FUNCTIONS ==========
function closeDetailsModal() { 
    const modal = document.getElementById('detailsModal');
    if (modal) modal.classList.add('hidden'); 
}

function closeNewRequestModal() { 
    const modal = document.getElementById('newRequestModal');
    if (modal) modal.classList.add('hidden'); 
}

function closeSelectUserTypeModal() { 
    const modal = document.getElementById('selectUserTypeModal');
    if (modal) modal.classList.add('hidden'); 
}

function closeCreateUserModal() { 
    const modal = document.getElementById('createUserModal');
    if (modal) {
        modal.classList.add('hidden');
        const ditFields = document.getElementById('ditFields');
        const bitFields = document.getElementById('bitFields');
        if (ditFields) ditFields.classList.add('hidden');
        if (bitFields) bitFields.classList.add('hidden');
    }
}

function openSelectUserTypeModal() { 
    const modal = document.getElementById('selectUserTypeModal');
    if (modal) modal.classList.remove('hidden'); 
}

function closeReceivedModal() { 
    const modal = document.getElementById('receivedModal');
    if (modal) modal.classList.add('hidden'); 
}

function closeDeployModal() { 
    const modal = document.getElementById('deployModal');
    if (modal) modal.classList.add('hidden'); 
}

function closeEditRequestModal() { 
    const modal = document.getElementById('editRequestModal');
    if (modal) modal.classList.add('hidden'); 
}

// ========== TOGGLE TRF FIELD ==========
function toggleNewRequestTrfField() {
    const statusSelect = document.getElementById('status');
    const trfField = document.getElementById('trfField');
    if (statusSelect && trfField) {
        if (statusSelect.value === 'For Store Transfer') {
            trfField.classList.remove('hidden');
        } else {
            trfField.classList.add('hidden');
        }
    }
}

// ========== CHECK TICKET NUMBER EXISTS ==========
async function checkTicketNumberExists(ticketNo) {
    if (!ticketNo || ticketNo.trim() === '') return false;
    
    try {
        const res = await fetch('/api/hardware-requests');
        const requests = await res.json();
        return requests.some(req => req.ticket_no === ticketNo);
    } catch (error) {
        console.error('Error checking ticket number:', error);
        return false;
    }
}

// ========== OPEN NEW REQUEST MODAL ==========
function openNewRequestModal() {
    console.log('Opening new request modal');
    
    const ticketNo = document.getElementById('ticketNo');
    const branchSelect = document.getElementById('branchSelect');
    const dateReported = document.getElementById('date_reported');
    const requestedBy = document.getElementById('requested_by');
    const remarksSelect = document.getElementById('remarksSelect');
    const assetCategory = document.getElementById('asset_category');
    const brand = document.getElementById('brand');
    const model = document.getElementById('model');
    const serialNumber = document.getElementById('serial_number');
    const hardwareAge = document.getElementById('hardware_age');
    const status = document.getElementById('status');
    const description = document.getElementById('description');
    const trfNumber = document.getElementById('trfNumber');
    const trfField = document.getElementById('trfField');
    
    if (ticketNo) ticketNo.value = '';
    if (branchSelect) branchSelect.value = '';
    if (dateReported) dateReported.value = new Date().toISOString().split('T')[0];
    if (requestedBy) requestedBy.value = currentUser?.fullname || currentUser?.username || '';
    if (remarksSelect) remarksSelect.value = '';
    if (assetCategory) assetCategory.value = '';
    if (brand) brand.value = '';
    if (model) model.value = '';
    if (serialNumber) serialNumber.value = '';
    if (hardwareAge) hardwareAge.value = '';
    if (status) status.value = 'For DM Approval';
    if (description) description.value = '';
    if (trfNumber) trfNumber.value = '';
    
    if (trfField) trfField.classList.add('hidden');
    
    loadBranchDropdown();
    
    const modal = document.getElementById('newRequestModal');
    if (modal) {
        modal.classList.remove('hidden');
        console.log('Modal opened successfully');
    } else {
        console.error('Modal element not found!');
    }
}

// ========== LOAD USER INFO ==========
async function loadUserInfo() {
    try {
        const res = await fetch('/api/user');
        const data = await res.json();
        if (data.loggedIn) {
            currentUser = data.user;
            const userNameEl = document.getElementById('userName');
            const userRoleBadgeEl = document.getElementById('userRoleBadge');
            const userBranchEl = document.getElementById('userBranch');
            
            if (userNameEl) userNameEl.textContent = currentUser.fullname || currentUser.username;
            if (userRoleBadgeEl) userRoleBadgeEl.textContent = currentUser.role.toUpperCase();
            if (userBranchEl) userBranchEl.textContent = `${currentUser.branch_code || ''} ${currentUser.branch_name || ''}`;
            
            if (currentUser.role === 'admin') {
                document.querySelectorAll('.admin-only').forEach(el => el.classList.remove('hidden'));
            }
            if (currentUser.role === 'dit') {
                await loadDitBranches();
            }
            return true;
        } else { 
            window.location.href = '/'; 
            return false;
        }
    } catch (error) { 
        console.error('Error loading user info:', error);
        window.location.href = '/';
        return false;
    }
}

async function loadDitBranches() {
    try {
        const res = await fetch('/api/dit-branches');
        const branches = await res.json();
        ditBranches = branches;
        return branches;
    } catch (error) {
        console.error('Error loading DIT branches:', error);
        return [];
    }
}

async function loadBitBranches() {
    try {
        // Vercel version: /api/branches returns the BIT branch list directly.
        // (The local version fetched /api/users here, which is admin-only,
        // so BIT/DIT users got a 403 and an empty branch list.)
        const res = await fetch('/api/branches');
        const branches = await res.json();
        allBitBranches = Array.isArray(branches) ? branches : [];
        return allBitBranches;
    } catch (error) {
        console.error('Error loading BIT branches:', error);
        allBitBranches = [];
        return [];
    }
}

async function loadBranchDropdown() {
    try {
        const res = await fetch('/api/branches');
        const branches = await res.json();
        const branchSelect = document.getElementById('branchSelect');
        if (branchSelect) {
            branchSelect.innerHTML = '<option value="">-- Select Branch --</option>';
            (Array.isArray(branches) ? branches : []).forEach(branch => {
                const label = branch.branch_code === branch.branch_name ? branch.branch_name : `${branch.branch_code} - ${branch.branch_name}`;
                branchSelect.innerHTML += `<option value="${branch.branch_code}|${branch.branch_name}">${label}</option>`;
            });

            if (!branches || branches.length === 0) {
                branchSelect.innerHTML = '<option value="">No branches available. Create BIT users first.</option>';
            }
        }
    } catch (error) {
        console.error('Error loading branches:', error);
    }
}

// Create/Edit BIT: branch name is chosen from the master list
// (dropdown, no free-text duplication), or typed in the text box
// for a new store that is not on the list yet — new stores open
// every year. Branch code stays a separate required field.
// Branches that already have a BIT user are disabled in the
// dropdown, except the branch of the user being edited.
function toggleBitBranchNameOther() {
    const branchNameSelect = document.getElementById('bitBranchName');
    const otherInput = document.getElementById('bitBranchNameOther');
    if (!branchNameSelect || !otherInput) return;
    const showOther = branchNameSelect.value === '__OTHER__';
    otherInput.classList.toggle('hidden', !showOther);
    if (showOther) otherInput.focus();
}

async function loadBitBranchNameDropdown(currentBranchName = '') {
    const branchNameSelect = document.getElementById('bitBranchName');
    const otherInput = document.getElementById('bitBranchNameOther');
    if (!branchNameSelect) return;
    try {
        const branches = await loadBitBranches();
        const masterBranches = branches.filter(branch => branch.master_name);
        branchNameSelect.innerHTML = '<option value="">-- Select Branch --</option>';
        masterBranches.forEach(branch => {
            const option = document.createElement('option');
            option.value = branch.master_name;
            const isCurrent = currentBranchName === branch.master_name
                || currentBranchName === branch.branch_name;
            if (branch.assigned_to && !isCurrent) {
                option.disabled = true;
                option.textContent = `${branch.master_name} — already has BIT user (${branch.assigned_to})`;
            } else {
                option.textContent = branch.master_name;
            }
            branchNameSelect.appendChild(option);
        });
        const otherOption = document.createElement('option');
        otherOption.value = '__OTHER__';
        otherOption.textContent = 'New store not on the list (type branch name)';
        branchNameSelect.appendChild(otherOption);

        const isMasterName = masterBranches.some(branch => branch.master_name === currentBranchName);
        if (currentBranchName && !isMasterName) {
            // Editing a BIT whose branch name is not on the master
            // list (a new store typed earlier, or a name that
            // predates the list like Waltermart Tagaytay): show it
            // in the text box so saving does not force a rename.
            branchNameSelect.value = '__OTHER__';
            if (otherInput) otherInput.value = currentBranchName;
        } else {
            branchNameSelect.value = currentBranchName || '';
            if (otherInput) otherInput.value = '';
        }
        toggleBitBranchNameOther();
    } catch (error) {
        console.error('Error loading BIT branch names:', error);
    }
}

// ========== PASSWORD STRENGTH ==========
function checkPasswordStrength() {
    const password = document.getElementById('newPassword');
    if (!password) return;
    const strengthDiv = document.querySelector('#createUserModal .password-strength');
    if (!strengthDiv) return;
    const val = password.value;
    if (!val) { strengthDiv.innerHTML = ''; return; }
    if (val.length < 8) strengthDiv.innerHTML = '<div class="password-strength strength-weak"></div>';
    else if (val.length >= 8 && /[A-Z]/.test(val) && /[0-9]/.test(val)) strengthDiv.innerHTML = '<div class="password-strength strength-strong"></div>';
    else strengthDiv.innerHTML = '<div class="password-strength strength-medium"></div>';
}

// ========== TAB SWITCHING ==========
async function showTab(tabName) {
    console.log('Switching to tab:', tabName);
    currentTab = tabName;
    
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.remove('tab-active', 'border-blue-500', 'text-blue-600');
        btn.classList.add('text-gray-600');
    });
    const activeBtn = document.getElementById(`tab-${tabName}-btn`);
    if (activeBtn) {
        activeBtn.classList.add('tab-active', 'border-blue-500', 'text-blue-600');
        activeBtn.classList.remove('text-gray-600');
    }
    
    const container = document.getElementById('tabContent');
    if (container) {
        container.innerHTML = '<div class="text-center py-8"><div class="loader mx-auto"></div><p class="mt-4 text-gray-500">Loading...</p></div>';
    }
    
    if (tabName === 'dashboard' && typeof loadDashboard === 'function') await loadDashboard();
    else if (tabName === 'requests' && typeof loadRequestsView === 'function') await loadRequestsView();
    else if (tabName === 'deployed' && typeof loadDeployedUnits === 'function') await loadDeployedUnits();
    else if (tabName === 'reports' && typeof loadReports === 'function') await loadReports();
    else if (tabName === 'users' && typeof loadUsers === 'function') await loadUsers();
    else if (tabName === 'categories' && typeof loadCategories === 'function') await loadCategories();
    else {
        console.error(`Tab function not found: ${tabName}`);
        if (container) {
            container.innerHTML = `<div class="text-center py-8 text-red-500">Error: ${tabName} module not loaded</div>`;
        }
    }
}

// ========== USER MANAGEMENT FUNCTIONS ==========
function renderBranchesCheckboxes(selectedBranches = []) {
    const container = document.getElementById('branchesCheckboxList');
    if (!container) return;
    
    if (allBitBranches.length === 0) {
        container.innerHTML = '<p class="text-gray-400 text-center col-span-full">No branches available. Create BIT users first.</p>';
        updateSelectedCount();
        return;
    }
    
    container.innerHTML = allBitBranches.map(branch => `
        <label class="branch-checkbox">
            <input type="checkbox" value="${branch.branch_code}" data-branch-name="${branch.branch_name}" ${selectedBranches.some(s => s.branch_code === branch.branch_code) ? 'checked' : ''} onchange="updateSelectedCount()">
            <div><div class="font-semibold">${escapeHtml(branch.branch_name)}</div>${branch.branch_code !== branch.branch_name ? `<div class="text-xs text-gray-500">${escapeHtml(branch.branch_code)}</div>` : ''}<div class="text-xs text-gray-400">${branch.assigned_to ? `BIT: ${escapeHtml(branch.assigned_to)}` : 'No BIT user yet'}</div></div>
        </label>
    `).join('');
    updateSelectedCount();
}

function updateSelectedCount() {
    const checkboxes = document.querySelectorAll('#branchesCheckboxList input[type="checkbox"]');
    const selectedCount = Array.from(checkboxes).filter(cb => cb.checked).length;
    const countSpan = document.getElementById('selectedCount');
    if (countSpan) {
        countSpan.innerHTML = `${selectedCount} selected`;
        countSpan.style.background = selectedCount > 0 ? '#3b82f6' : '#9ca3af';
    }
}

function getSelectedBranches() {
    const checkboxes = document.querySelectorAll('#branchesCheckboxList input[type="checkbox"]:checked');
    return Array.from(checkboxes).map(cb => ({
        branch_code: cb.value,
        branch_name: cb.getAttribute('data-branch-name')
    }));
}

function selectAllBranches() {
    const checkboxes = document.querySelectorAll('#branchesCheckboxList input[type="checkbox"]');
    checkboxes.forEach(cb => cb.checked = true);
    updateSelectedCount();
    showToast(`Selected ${checkboxes.length} branches`, 'success');
}

function deselectAllBranches() {
    const checkboxes = document.querySelectorAll('#branchesCheckboxList input[type="checkbox"]');
    checkboxes.forEach(cb => cb.checked = false);
    updateSelectedCount();
    showToast('Deselected all branches', 'info');
}
function openCreateUserModal(role) {
    selectedRole = role;
    isEditing = false;
    
    document.getElementById('editUserId').value = '';
    document.getElementById('createUserTitle').innerHTML = `<i class="fas fa-user-plus mr-2 text-blue-600"></i>Create ${role.toUpperCase()} User`;
    document.getElementById('newUsername').value = '';
    document.getElementById('newPassword').value = '';
    // Creating a user: password is required.
    document.getElementById('newPassword').required = true;
    document.getElementById('newPassword').placeholder = '';
    document.getElementById('newPasswordLabel').innerHTML = 'Password <span class="text-red-500">*</span>';
    document.getElementById('newPasswordHint').textContent = '8+ characters, no special characters';
    document.getElementById('newFullname').value = '';
    document.getElementById('newEmail').value = '';
    document.getElementById('bitBranchCode').value = '';
    document.getElementById('bitBranchName').value = '';
    document.getElementById('bitBranchNameOther').value = '';
    document.getElementById('bitBranchNameOther').classList.add('hidden');
    document.getElementById('ditDistrict').value = '';
    
    document.getElementById('ditFields').classList.add('hidden');
    document.getElementById('bitFields').classList.add('hidden');
    
    if (role === 'dit') {
        document.getElementById('ditFields').classList.remove('hidden');
        renderBranchesCheckboxes([]);
    } else if (role === 'bit') {
        document.getElementById('bitFields').classList.remove('hidden');
        loadBitBranchNameDropdown('');
    }
    
    closeSelectUserTypeModal();
    document.getElementById('createUserModal').classList.remove('hidden');
}

async function editUser(userId) {
    try {
        const res = await fetch('/api/users');
        const users = await res.json();
        const user = users.find(u => u.id === userId);
        
        if (!user) { showToast('User not found', 'error'); return; }
        
        isEditing = true;
        selectedRole = user.role;
        document.getElementById('editUserId').value = userId;
        document.getElementById('createUserTitle').innerHTML = `<i class="fas fa-user-edit mr-2 text-blue-600"></i>Edit ${user.role.toUpperCase()} User`;
        document.getElementById('newUsername').value = user.username;
        document.getElementById('newFullname').value = user.fullname || '';
        document.getElementById('newEmail').value = user.email || '';
        document.getElementById('newPassword').value = '';
        // Editing a user: admin is NOT required to change the
        // password. Leave it blank to keep the current password;
        // only type a new one if they want to change it.
        document.getElementById('newPassword').required = false;
        document.getElementById('newPassword').placeholder = 'Leave blank to keep current password';
        document.getElementById('newPasswordLabel').textContent = 'Password';
        document.getElementById('newPasswordHint').textContent = 'Leave blank to keep current password. 8+ characters, no special characters if changing.';
        
        document.getElementById('ditFields').classList.add('hidden');
        document.getElementById('bitFields').classList.add('hidden');
        
        if (user.role === 'dit') {
            document.getElementById('ditFields').classList.remove('hidden');
            document.getElementById('ditDistrict').value = user.district || '';
            let existingBranches = [];
            if (user.assigned_branches) {
                try { existingBranches = JSON.parse(user.assigned_branches); } catch(e) {}
            }
            renderBranchesCheckboxes(existingBranches);
        } else if (user.role === 'bit') {
            document.getElementById('bitFields').classList.remove('hidden');
            document.getElementById('bitBranchCode').value = user.branch_code || '';
            await loadBitBranchNameDropdown(user.branch_name || '');
        }
        
        closeSelectUserTypeModal();
        document.getElementById('createUserModal').classList.remove('hidden');
    } catch (error) {
        showToast('Failed to load user data', 'error');
    }
}

// ========== REFRESH DIT BRANCHES ==========
async function refreshDitBranches() {
    if (currentUser && currentUser.role === 'dit') {
        await loadDitBranches();
        if (currentTab === 'dashboard' && typeof loadDashboard === 'function') {
            await loadDashboard();
        }
    }
}

// ========== INITIALIZE ==========
async function init() {
    console.log('Initializing application...');
    if (isPageRefresh()) { await refreshLogout(); return; }
    const userLoaded = await loadUserInfo();
    if (userLoaded) {
        startIdleTimeout();
        await loadBitBranches();
        await loadBranchDropdown();
        await showTab('dashboard');
    }
}

// Make functions available globally
window.selectAllBranches = selectAllBranches;
window.deselectAllBranches = deselectAllBranches;
window.updateSelectedCount = updateSelectedCount;
window.editUser = editUser;
window.showTab = showTab;
window.openNewRequestModal = openNewRequestModal;
window.openSelectUserTypeModal = openSelectUserTypeModal;
window.openCreateUserModal = openCreateUserModal;
window.closeNewRequestModal = closeNewRequestModal;
window.closeDetailsModal = closeDetailsModal;
window.closeSelectUserTypeModal = closeSelectUserTypeModal;
window.closeCreateUserModal = closeCreateUserModal;
window.closeReceivedModal = closeReceivedModal;
window.closeDeployModal = closeDeployModal;
window.closeEditRequestModal = closeEditRequestModal;
window.checkPasswordStrength = checkPasswordStrength;
window.logout = logout;
window.recordActivity = recordActivity;
window.toggleNewRequestTrfField = toggleNewRequestTrfField;
window.toggleBitBranchNameOther = toggleBitBranchNameOther;
window.refreshDitBranches = refreshDitBranches;

// Start the app
document.addEventListener('DOMContentLoaded', init);
