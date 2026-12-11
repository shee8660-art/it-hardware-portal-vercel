// Master branch list — branches that appear in the dropdowns even
// when no BIT user has been created for them yet.
//
// Each entry is the branch name, and it is also used as the
// branch_code until a BIT user is created for that branch. When the
// admin creates the BIT user, they choose the branch name from this
// list (dropdown, no free-text duplication) — or type it in the
// text box for a new store that is not on the list yet — and enter
// the real branch code, which is kept, it is important. Requests
// filed before that, with the branch name as a placeholder code,
// are moved to the real code when the BIT user is created (see
// routes/users.js), so the new BIT user sees them and no data is
// lost. If a BIT user already exists with a different code
// (e.g. 1503 - Waltermart Tagaytay, 426 - WM GENTRI), that existing
// code/name is kept and the master entry is not duplicated — see
// mergeBranches() below.
//
// To add a branch later, add one line here. No database change and
// no data migration is needed; existing Supabase data is untouched.

const MASTER_BRANCHES = [
  'WM CABANATUAN',
  'WM GAPAN',
  'WM SAN FERNANDO',
  'WM SAN JOSE',
  'WM TALAVERA',
  'WM MABALACAT',
  'WM ANTIPOLO',
  'WM EROD',
  'WM MAKATI',
  'WM PASAY',
  'WM SUCAT',
  'WM TAYTAY',
  'WM NEDSA',
  'WM JUNCTION',
  'WM VISAYAS',
  'WM ALTARAZA',
  'WM BALIUAG',
  'WM CALOOCAN',
  'WM GUIGUINTO',
  'WM MALOLOS',
  'WM PLARIDEL',
  'WM STA MARIA',
  'WM SAN RAFAEL',
  'WM ARAYAT',
  'WM BALANGA',
  'WM CAPAS',
  'WM CONCEPCION',
  'WM PANIQUI',
  'WM SUBIC',
  'WM BACOOR',
  'WM BEL AIR',
  'WM BICUTAN',
  'WM CARMONA',
  'WM MUNTINLUPA',
  'WM STA ROSA',
  'WM DASMARINAS',
  'WM GEN TRIAS',
  'WM IMUS',
  'WM NAIC',
  'WM SILANG',
  'WM TRECE MARTIRES',
  'WM BATANGAS',
  'WM CABUYAO',
  'WM CANDELARIA',
  'WM LOS BANOS',
  'WM MAKILING',
  'WM STA CRUZ',
  'WM TANAUAN',
  'WM BALAYAN',
  'WM NASUGBU',
  'WM SAN PASCUAL',
  'WM TAGAYTAY',
  'CARMONA DEPOT',
  'MEXICO DEPOT',
  'SCSM MEXICO',
  'SCSM SUCAT',
  'MUNTI DEPOT',
];

// Master branches that may already exist in the database under a
// different name/code. If a BIT branch matches one of these, the
// existing database branch wins and the master entry is skipped,
// so the same store never appears twice in the dropdown.
const MASTER_ALIASES = {
  'WM TAGAYTAY': ['tagaytay'],
  'WM GEN TRIAS': ['gentri', 'gen trias', 'general trias'],
};

function normalize(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

function matchesMaster(dbBranch, masterName) {
  const master = normalize(masterName);
  if (normalize(dbBranch.branch_code) === master) return true;
  if (normalize(dbBranch.branch_name) === master) return true;
  const aliases = MASTER_ALIASES[masterName] || [];
  const haystack = `${normalize(dbBranch.branch_code)} ${normalize(dbBranch.branch_name)}`.toLowerCase();
  return aliases.some((alias) => haystack.includes(alias));
}

/**
 * Merge BIT branches from the database with the master list.
 * Master order is preserved; a master branch that already has a
 * BIT user is replaced by that database branch (keeping its real
 * code/name). Database branches that are not in the master list
 * are appended at the end. Each entry carries master_name (the
 * name from the master list, or null for database-only branches)
 * so the Create BIT dropdown can list exactly the master branches
 * and disable the ones that already have a BIT user.
 *
 * @param {Array<{branch_code:string, branch_name:string, assigned_to?:string}>} dbBranches
 * @returns {Array<{branch_code:string, branch_name:string, master_name:string|null, assigned_to:string|null}>}
 */
function mergeBranches(dbBranches) {
  const db = Array.isArray(dbBranches) ? dbBranches : [];
  const used = new Set();
  const merged = MASTER_BRANCHES.map((name) => {
    const existing = db.find((branch) => !used.has(branch) && matchesMaster(branch, name));
    if (existing) {
      used.add(existing);
      return {
        branch_code: existing.branch_code,
        branch_name: existing.branch_name,
        master_name: name,
        assigned_to: existing.assigned_to || null,
      };
    }
    return { branch_code: name, branch_name: name, master_name: name, assigned_to: null };
  });
  for (const branch of db) {
    if (!used.has(branch)) {
      merged.push({
        branch_code: branch.branch_code,
        branch_name: branch.branch_name,
        master_name: null,
        assigned_to: branch.assigned_to || null,
      });
    }
  }
  return merged;
}

function isMasterBranch(branchName) {
  return MASTER_BRANCHES.includes(branchName);
}

/**
 * Find an existing BIT user that would duplicate the branch being
 * created/edited: same branch code, same branch name, or a master
 * branch that already exists under an alias (WM TAGAYTAY vs
 * Waltermart Tagaytay, WM GEN TRIAS vs WM GENTRI).
 * Returns the conflicting user row, or null.
 */
function findBranchConflict(existingBits, branchCode, branchName, excludeUserId = null) {
  const code = normalize(branchCode);
  const name = normalize(branchName);
  for (const bit of existingBits || []) {
    if (excludeUserId != null && Number(bit.id) === Number(excludeUserId)) continue;
    if (code && normalize(bit.branch_code) === code) return bit;
    if (name && normalize(bit.branch_name) === name) return bit;
    if (isMasterBranch(branchName) && matchesMaster(bit, branchName)) return bit;
  }
  return null;
}

/**
 * In a DIT user's assigned_branches JSON, replace a placeholder
 * assignment (branch_code = master branch name) with the real
 * branch code/name once the BIT user for that branch is created.
 * Returns the new JSON string, or null when nothing changed.
 */
function remapAssignedBranches(assignedBranchesJson, masterName, newCode, newName) {
  if (!assignedBranchesJson) return null;
  let assigned;
  try {
    assigned = JSON.parse(assignedBranchesJson);
  } catch {
    return null;
  }
  if (!Array.isArray(assigned)) return null;
  let changed = false;
  const remapped = assigned.map((branch) => {
    if (branch && branch.branch_code === masterName && branch.branch_name === masterName) {
      changed = true;
      return { branch_code: newCode, branch_name: newName };
    }
    return branch;
  });
  return changed ? JSON.stringify(remapped) : null;
}

module.exports = {
  MASTER_BRANCHES,
  mergeBranches,
  isMasterBranch,
  findBranchConflict,
  remapAssignedBranches,
};
