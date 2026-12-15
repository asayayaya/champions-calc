// Teams live in this browser's localStorage. Shared by the team builder and (phase 4) the calc.
//
// Team: {id, name, format: 'Doubles'|'Singles', teamId, notes, createdAt, updatedAt, slots: Set[]}
// Set:  {species, nickname, item, ability, nature, sps: {hp, atk, def, spa, spd, spe}, moves: [4]}
//       `species` is the team species (Charizard), never a Mega forme; the Mega Stone is the item.

export const STORAGE_KEY = 'ext.teams.v1';
const BACKUP_REMINDER_DAYS = 30;

export function loadStore() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (data && Array.isArray(data.teams)) return data;
  } catch (e) { /* fall through to an empty store */ }
  return {teams: [], lastBackupAt: null};
}

export function saveStore(store) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}

export function newId() {
  return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function emptySps() {
  return {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0};
}

export function emptySet(species = '') {
  return {species, nickname: '', item: '', ability: '', nature: 'Hardy', sps: emptySps(), moves: ['', '', '', '']};
}

export function newTeam(format, name = 'Untitled team') {
  const now = new Date().toISOString();
  return {id: newId(), name, format, teamId: '', notes: '', createdAt: now, updatedAt: now, slots: []};
}

export function touch(team) {
  team.updatedAt = new Date().toISOString();
}

// ---- Backups ----

export function backupDue(store) {
  if (!store.teams.length) return false;
  if (!store.lastBackupAt) return true;
  return Date.now() - Date.parse(store.lastBackupAt) > BACKUP_REMINDER_DAYS * 86400000;
}

export function downloadBackup(store) {
  const now = new Date();
  const file = {app: 'champions-calc', kind: 'teams-backup', version: 1, exportedAt: now.toISOString(), teams: store.teams,
    spPresets: readPresets()};
  const blob = new Blob([JSON.stringify(file, null, 2)], {type: 'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `champions-calc-teams-${now.toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  store.lastBackupAt = now.toISOString();
}

/** Merges a backup file into the store without losing anything: same team id -> keep the newer one. */
export function mergeBackup(store, text) {
  const file = JSON.parse(text);
  if (!file || file.app !== 'champions-calc' || !Array.isArray(file.teams)) {
    throw new Error('This is not a Champions Calc team backup file.');
  }
  let added = 0;
  let updated = 0;
  for (const team of file.teams) {
    if (!team || !team.id || !Array.isArray(team.slots)) continue;
    const existing = store.teams.findIndex(t => t.id === team.id);
    if (existing < 0) {
      store.teams.push(team);
      added++;
    } else if (Date.parse(team.updatedAt) > Date.parse(store.teams[existing].updatedAt)) {
      store.teams[existing] = team;
      updated++;
    }
  }
  // Custom SP presets (shared with the calc): add the ones this browser doesn't have yet (by name).
  if (Array.isArray(file.spPresets)) {
    const presets = readPresets();
    for (const preset of file.spPresets) {
      if (preset && preset.name && preset.sps && !presets.some(p => p.name === preset.name)) presets.push(preset);
    }
    localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
  }
  return {added, updated};
}

const PRESETS_KEY = 'ext.sppresets.v1';

function readPresets() {
  try {
    const list = JSON.parse(localStorage.getItem(PRESETS_KEY));
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

// ---- The calc's opponent ("Pasted / picked" team), set from another page ----

const OPPONENT_KEY = 'ext.opponent.v1';
const MEGA_OFF_KEY = 'ext.calc.megaOff';

/**
 * Makes these sets the calc's opponent team (as its Paste button does). The opponent's per-slot Mega
 * switches belong to the old roster, so they are cleared. Throws if the browser's storage is full
 * (nothing changed then).
 */
export function setOpponent(name, slots) {
  localStorage.setItem(OPPONENT_KEY, JSON.stringify({source: 'paste', teamId: null, pasted: {name, slots}}));
  try {
    const off = JSON.parse(localStorage.getItem(MEGA_OFF_KEY) || '{}');
    for (const key of Object.keys(off)) if (key.startsWith('opponent:')) delete off[key];
    localStorage.setItem(MEGA_OFF_KEY, JSON.stringify(off));
  } catch (err) { /* leftover switches of the old roster: harmless */ }
}

// ---- "Your team" on the calc and tool pages: one remembered team per format ----

const teamKey = format => `ext.calc.team.${format}`;

export function teamsFor(store, format) {
  return store.teams.filter(t => t.format === format);
}

/** The remembered team for a format, else that format's first team, else null. */
export function teamFor(store, format) {
  const teams = teamsFor(store, format);
  const id = localStorage.getItem(teamKey(format));
  return teams.find(t => t.id === id) || teams[0] || null;
}

export function rememberTeam(format, id) {
  localStorage.setItem(teamKey(format), id);
}
