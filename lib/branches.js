// Master branch list — branches that appear in the dropdowns even
// when no BIT user has been created for them yet.
//
// Each entry is the branch name, and it is also used as the
// branch_code until a BIT user is created for that branch. When you
// later create the BIT user, use the exact same name as both the
// Branch Code and Branch Name (e.g. code "WM MAKATI", name
// "WM MAKATI") so that user sees the requests already filed for
// that branch. If a BIT user already exists with a different code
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
 * are appended at the end.
 *
 * @param {Array<{branch_code:string, branch_name:string, assigned_to?:string}>} dbBranches
 * @returns {Array<{branch_code:string, branch_name:string, assigned_to:string|null}>}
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
        assigned_to: existing.assigned_to || null,
      };
    }
    return { branch_code: name, branch_name: name, assigned_to: null };
  });
  for (const branch of db) {
    if (!used.has(branch)) {
      merged.push({
        branch_code: branch.branch_code,
        branch_name: branch.branch_name,
        assigned_to: branch.assigned_to || null,
      });
    }
  }
  return merged;
}

module.exports = { MASTER_BRANCHES, mergeBranches };
