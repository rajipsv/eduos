import {
  generateSchedule,
  formatScheduleLabel,
  formatTime,
  getSessionProgress,
  getUpcomingSessions,
  normalizeSession,
} from './scheduler.js';
import { ensurePlatformData, seedPlatformDemo, findBatchAvailabilitySlot, getTutorAvailability } from './platform.js';
import { apiFetch, getAccessToken, isServerAuthEnabled, setServerAuthEnabled } from './api-client.js';
import { demoTutorProfile } from './tutor-profile.js';
import { plansDeliveredByAttendance } from './lesson-rules.js';
import { sessionJoinLink } from './meeting-rules.js';
import {
  COLLECTION_NAMES,
  COLLECTIONS,
  SINGLE_ID,
  ADMIN_ROLES,
  recordKey,
  toRecordMap,
  writableCollections,
} from './sync-rules.js';
import {
  applySubscriptionUpdate,
  countActiveStudents,
  studentLimitFor,
  studentLimitMessage,
  STUDENT_LIMIT_ERROR,
} from './subscription.js';

const STORAGE_KEY = 'tutorhub_data_v5';
const SESSION_KEY = 'tutorhub_session';

function getActiveCenterIdFromSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY));
    if (!s) return null;
    if (s.role === 'platform_owner') return s.viewCenterId || null;
    return s.centerId || null;
  } catch {
    return null;
  }
}

function getActiveBranchIdFromSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY));
    if (!s?.branchId) return null;
    return s.branchId;
  } catch {
    return null;
  }
}

function scopeCenter(items = []) {
  const cid = getActiveCenterIdFromSession();
  if (!cid) return [...items];
  return items.filter((i) => i.centerId === cid);
}

function scopeBranch(items = []) {
  const bid = getActiveBranchIdFromSession();
  if (!bid) return [...items];
  return items.filter((i) => !i.branchId || i.branchId === bid);
}

function scopeRecords(items = []) {
  return scopeBranch(scopeCenter(items));
}

function withCenter(entity) {
  const cid = getActiveCenterIdFromSession();
  if (!cid || entity.centerId) return entity;
  return { ...entity, centerId: cid };
}

function withBranch(entity) {
  const bid = getActiveBranchIdFromSession();
  if (!bid || entity.branchId) return entity;
  return { ...entity, branchId: bid };
}

function withTenant(entity) {
  return withBranch(withCenter(entity));
}

const defaultData = () => ({
  batches: [],
  students: [],
  teachers: [],
  leads: [],
  attendance: [],
  tests: [],
  messages: [],
  centers: [],
  branches: [],
  users: [],
  centerSettings: {},
  _migratedV5: false,
  organization: {
    name: 'Your Academy',
    branches: [{ id: 'main', name: 'Main Branch' }],
  },
  settings: {
    tutorName: 'Your Tutoring Center',
    whatsappApiKey: '',
    whatsappPhoneId: '',
    openaiApiKey: '',
    defaultCountryCode: '+91',
    defaultMeetingPlatform: 'google-meet',
    billing: {
      invoicePrefix: 'INV',
      upiId: '',
      bankDetails: '',
      defaultDueDay: 5,
    },
  },
  invoices: [],
  passwordResetTokens: [],
});

function migrateBatch(batch) {
  const migrated = {
    scheduleDays: ['mon', 'wed', 'fri'],
    startTime: '16:00',
    endTime: '18:00',
    startDate: new Date().toISOString().slice(0, 10),
    sessions: [],
    teacherId: null,
    meetingPlatform: 'google-meet',
    monthlyFee: 3000,
    feeDueDay: 5,
    ...batch,
    subjects: batch.subjects || [],
    topics: batch?.topics?.length ? batch.topics : batch.subjects || [],
  };
  migrated.sessions = (migrated.sessions || []).map(normalizeSession);
  return migrated;
}

function hydrateState(raw) {
  const data = { ...defaultData(), ...raw };
  data.batches = (data.batches || []).map((batch) => {
    const migrated = migrateBatch(batch);
    if (migrated.topics?.length && !migrated.sessions?.length) {
      migrated.sessions = generateSchedule({
        topics: migrated.topics,
        scheduleDays: migrated.scheduleDays,
        startTime: migrated.startTime,
        endTime: migrated.endTime,
        startDate: migrated.startDate,
        meetingPlatform: migrated.meetingPlatform,
        batchName: migrated.name,
      });
      migrated.schedule = formatScheduleLabel(migrated.scheduleDays, migrated.startTime, migrated.endTime);
    }
    return migrated;
  });
  data.teachers = data.teachers || [];
  data.leads = data.leads || [];
  data.centers = data.centers || [];
  data.branches = data.branches || [];
  data.users = data.users || [];
  data.organization = data.organization || defaultData().organization;
  data.students = data.students || [];
  data.invoices = data.invoices || [];
  data.passwordResetTokens = data.passwordResetTokens || [];
  ensurePlatformData(data);
  migrateMultiTenant(data);
  // Seed demo logins before the listing/family migrations: they add the family user,
  // which would otherwise make seedDemoUsers think users already exist and skip the rest.
  if (!data.users.length) seedDemoUsers(data);
  migrateCenterListings(data);
  seedPlatformDemo(data, data.students, data.batches, data.teachers);
  return data;
}

function loadFromLocalStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      for (const key of ['tutorhub_data_v3', 'tutorhub_data_v2', 'tutorhub_data_v1']) {
        const legacy = localStorage.getItem(key);
        if (legacy) {
          const parsed = JSON.parse(legacy);
          parsed.batches = (parsed.batches || []).map(migrateBatch);
          const merged = hydrateState({ ...defaultData(), ...parsed });
          saveDataLocal(merged);
          return merged;
        }
      }
      return seedDemoData();
    }
    return hydrateState(JSON.parse(raw));
  } catch (err) {
    console.error('Tutorsala loadData failed, resetting demo:', err);
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    return seedDemoData();
  }
}

let state = null;
let dbMode = false;
let storageBackendReason = null;
let initPromise = null;

function saveDataLocal(data) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

// --- Server mode ------------------------------------------------------------------------
// With a database and server sign-in, data comes from /api/bootstrap (only what this user
// may see) and changes go to /api/sync as a list of changed records. Nothing is cached in
// localStorage, so a shared computer keeps no copy after sign-out.

// Old in-browser migrations add demo data; in server mode they must never run.
const LOCAL_MIGRATION_FLAGS = ['_migratedV5', '_migratedV6', '_migratedV7', '_migratedV8', '_migratedV9', '_migratedV10'];

function hydrateServerState(data = {}, extra = {}) {
  const s = { ...defaultData(), ...data };
  s.batches = (s.batches || []).map(migrateBatch);
  s.users = s.users || [];
  s.centers = s.centers || [];
  s.centerSettings = s.centerSettings || {};
  ensurePlatformData(s);
  for (const flag of LOCAL_MIGRATION_FLAGS) s[flag] = true;
  if (extra.centerStats) s.centerStats = extra.centerStats;
  if (extra.publicCenters) s.publicCenters = extra.publicCenters;
  return s;
}

// Last synced copy of every record: collection -> id -> { json, version }
let synced = new Map();
// True once a signed-in user's data is loaded. Before that (public page, mid sign-in)
// there is nothing of theirs to save.
let userDataLoaded = false;

function syncedFor(collection) {
  if (!synced.has(collection)) synced.set(collection, new Map());
  return synced.get(collection);
}

function recordsOf(collection) {
  if (collection === 'centers') {
    return new Map((state.centers || []).map((c) => [String(c.id), c]));
  }
  return toRecordMap(collection, state[collection]);
}

function setSyncedFromState(versions = {}) {
  synced = new Map();
  for (const collection of [...COLLECTION_NAMES, 'centers']) {
    const known = versions[collection] || {};
    const base = syncedFor(collection);
    for (const [id, rec] of recordsOf(collection)) {
      if (known[id] != null) base.set(id, { json: JSON.stringify(rec), version: known[id] });
    }
  }
}

function putStateRecord(collection, id, record) {
  if (collection === 'centers') {
    const idx = state.centers.findIndex((c) => String(c.id) === id);
    if (record == null) {
      if (idx >= 0) state.centers.splice(idx, 1);
    } else if (idx >= 0) state.centers[idx] = record;
    else state.centers.push(record);
    return;
  }
  const shape = COLLECTIONS[collection].shape;
  if (shape === 'list') {
    const list = (state[collection] = state[collection] || []);
    const idx = list.findIndex((x) => String(recordKey(collection, x)) === id);
    if (record == null) {
      if (idx >= 0) list.splice(idx, 1);
    } else if (idx >= 0) list[idx] = record;
    else list.push(record);
  } else if (shape === 'map') {
    state[collection] = state[collection] || {};
    if (record == null) delete state[collection][id];
    else state[collection][id] = record;
  } else if (id === SINGLE_ID) {
    state[collection] = record;
  }
}

function sessionInfo() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY)) || null;
  } catch {
    return null;
  }
}

/** The role used for writes: a platform owner viewing a center acts as its admin. */
function syncRole() {
  const s = sessionInfo();
  if (!s) return null;
  if (s.role === 'platform_owner') return s.viewCenterId ? 'center_admin' : 'platform_owner';
  return s.role;
}

const MAX_CHANGES_PER_SYNC = 500;

function computeChanges() {
  const role = syncRole();
  if (!role) return [];
  // A platform owner who isn't viewing a center can only change centers (e.g. suspend one).
  const collections = role === 'platform_owner' ? [] : writableCollections(role);
  const changes = [];

  for (const collection of collections) {
    const base = syncedFor(collection);
    const current = recordsOf(collection);
    for (const [id, rec] of current) {
      const json = JSON.stringify(rec);
      const prev = base.get(id);
      if (!prev || prev.json !== json) {
        changes.push({ collection, id, op: 'upsert', data: rec, baseVersion: prev?.version ?? null, json });
      }
    }
    for (const [id, prev] of base) {
      if (!current.has(id)) changes.push({ collection, id, op: 'delete', baseVersion: prev.version, json: null });
    }
  }

  // Centers are edited, never created or deleted, from the browser.
  if (ADMIN_ROLES.includes(role)) {
    const base = syncedFor('centers');
    for (const [id, rec] of recordsOf('centers')) {
      const prev = base.get(id);
      const json = JSON.stringify(rec);
      if (prev && prev.json !== json) {
        changes.push({ collection: 'centers', id, op: 'upsert', data: rec, baseVersion: prev.version, json });
      }
    }
  }
  return changes;
}

function notifySyncIssue(detail) {
  try {
    window.dispatchEvent(new CustomEvent('tutorsala:sync-issue', { detail }));
  } catch {
    /* not in a browser */
  }
}

function applySyncResults(sent, results) {
  const sentByKey = new Map(sent.map((c) => [`${c.collection}/${c.id}`, c]));
  let conflicts = 0;
  let rejected = 0;
  const rejections = [];
  for (const r of results || []) {
    const key = `${r.collection}/${r.id}`;
    const change = sentByKey.get(key);
    if (!change) continue;
    const base = syncedFor(r.collection);
    const current = recordsOf(r.collection).get(r.id);
    // If the record changed again while this request was in flight, keep the newer local copy.
    const untouched = (current ? JSON.stringify(current) : null) === change.json;

    if (r.status === 'ok') {
      if (r.deleted) base.delete(r.id);
      else {
        base.set(r.id, { json: JSON.stringify(r.record), version: r.version });
        if (untouched) putStateRecord(r.collection, r.id, r.record);
      }
    } else if (r.status === 'conflict') {
      conflicts += 1;
      if (r.record) {
        base.set(r.id, { json: JSON.stringify(r.record), version: r.version });
        putStateRecord(r.collection, r.id, r.record);
      } else {
        base.delete(r.id);
        putStateRecord(r.collection, r.id, null);
      }
    } else {
      // forbidden or invalid: put back the last saved copy so it isn't sent again.
      rejected += 1;
      rejections.push({ collection: r.collection, id: r.id, status: r.status, error: r.error, code: r.code, message: r.message });
      console.warn(`Tutorsala: change to ${key} was ${r.status}`, r.error || '');
      const prev = base.get(r.id);
      putStateRecord(r.collection, r.id, prev ? JSON.parse(prev.json) : null);
    }
  }
  if (conflicts || rejected) notifySyncIssue({ conflicts, rejected, rejections });
}

let syncTimer = null;
let syncing = null;
let syncAgain = false;

function canSync() {
  return dbMode && userDataLoaded && Boolean(getAccessToken()) && Boolean(sessionInfo());
}

async function syncOnce() {
  if (!canSync()) return;
  const all = computeChanges();
  if (!all.length) return;
  const sent = all.slice(0, MAX_CHANGES_PER_SYNC);
  if (all.length > sent.length) syncAgain = true;
  const body = JSON.stringify({ changes: sent.map(({ json: _json, ...c }) => c) });
  let res;
  try {
    res = await apiFetch('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      // Lets a save started as the tab closes finish (browsers cap keepalive bodies at 64 KB).
      keepalive: body.length < 60000,
    });
  } catch (err) {
    console.warn('Tutorsala: save failed, will retry:', err.message);
    syncTimer = setTimeout(runSync, 5000);
    return;
  }
  if (!res.ok) {
    console.warn('Tutorsala: save failed', res.status);
    notifySyncIssue({ failed: true, status: res.status });
    if (res.status >= 500) syncTimer = setTimeout(runSync, 5000);
    return;
  }
  const payload = await res.json().catch(() => ({}));
  applySyncResults(sent, payload.results);
}

function runSync() {
  if (syncing) {
    syncAgain = true;
    return syncing;
  }
  syncing = (async () => {
    try {
      do {
        syncAgain = false;
        await syncOnce();
      } while (syncAgain);
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}

function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(runSync, 400);
}

/** Sends any unsaved changes now. */
export async function flushSync() {
  clearTimeout(syncTimer);
  if (dbMode) await runSync();
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSync();
  });
}

async function loadPublicCenters() {
  try {
    // Opening the site with ?demo=1 shows the demo center for the rest of the visit (sales demos).
    // Otherwise only real, complete listings are shown.
    let demo = new URLSearchParams(location.search).get('demo') === '1';
    try {
      if (demo) sessionStorage.setItem('tutorsala_demo', '1');
      else demo = sessionStorage.getItem('tutorsala_demo') === '1';
    } catch { /* storage blocked */ }
    const res = await fetch(`/api/public/centers${demo ? '?demo=1' : ''}`);
    if (!res.ok) return [];
    return (await res.json()).centers || [];
  } catch {
    return [];
  }
}

function saveData(data) {
  if (dbMode) {
    scheduleSync();
    return;
  }
  saveDataLocal(data);
}

export async function initStore() {
  if (state) return state;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    storageBackendReason = null;
    try {
      const health = await fetch('/api/health');
      if (health.ok) {
        const info = await health.json();
        if (info.db && info.auth) {
          dbMode = true;
          setServerAuthEnabled(true);
          // Until sign-in, only the public center listing is loaded.
          const listed = await loadPublicCenters();
          state = hydrateServerState({ centers: listed }, { publicCenters: listed });
          return state;
        }
        storageBackendReason = info.db ? 'auth_not_configured' : info.reason || 'database_not_connected';
        console.warn('Tutorsala: using browser storage.', storageBackendReason);
      } else if (health.status !== 404) {
        storageBackendReason = `health_${health.status}`;
        console.warn('Tutorsala: /api/health returned', health.status);
      }
    } catch (err) {
      storageBackendReason = 'api_unavailable';
      console.warn('Tutorsala using localStorage (API unavailable):', err.message);
      dbMode = false;
    }

    state = loadFromLocalStorage();
    return state;
  })();

  return initPromise;
}

/**
 * Loads everything the signed-in user may see. Call after sign-in or when switching center.
 * It never saves: callers that switch center send pending changes first (see auth.js), and
 * until the new data arrives nothing is sent, so changes can't land in the wrong center.
 */
export async function reloadStoreFromServer() {
  if (!dbMode) return getState();
  clearTimeout(syncTimer);
  userDataLoaded = false;
  const [res, publicCenters] = await Promise.all([apiFetch('/api/bootstrap'), loadPublicCenters()]);
  if (res.status === 401) return state;
  if (res.status === 403) {
    // A closed center: its admin only gets the "account closed" page (app.js), no data.
    const body = await res.clone().json().catch(() => ({}));
    if (body.error === 'center_closed') return state;
  }
  if (!res.ok) throw new Error(`Could not load data (${res.status})`);
  const payload = await res.json();
  state = hydrateServerState(payload.data, { centerStats: payload.centerStats, publicCenters });
  setSyncedFromState(payload.versions);
  userDataLoaded = true;
  return state;
}

/** After sign-out: forget the user's data, keep only the public listing. */
export async function clearServerData() {
  if (!dbMode) return;
  clearTimeout(syncTimer);
  synced = new Map();
  userDataLoaded = false;
  const listed = await loadPublicCenters();
  state = hydrateServerState({ centers: listed }, { publicCenters: listed });
}

/**
 * Creates a login on the server (server mode). With `sendInvite: true` the server also returns
 * a "choose your password" link as `invite`.
 * @returns {Promise<{ ok: boolean, user?: any, invite?: any, error?: string, message?: string }>}
 */
export async function createServerUser(fields) {
  const res = await apiFetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.warn('Tutorsala: could not create login', res.status);
    return { ok: false, error: body.error || `HTTP ${res.status}`, message: body.message };
  }
  const { user } = body;
  state.users = state.users || [];
  if (!state.users.some((u) => u.id === user.id)) state.users.push(user);
  return { ok: true, user, invite: body.invite };
}

/** Records something about a login in local state only (e.g. when it was last seen). */
export function patchLocalUser(userId, fields) {
  const u = (state.users || []).find((x) => x.id === userId);
  if (u) Object.assign(u, fields);
}

/** Saves center API keys on the server (encrypted there). '' removes one; undefined keeps it. */
export async function saveServerSecrets(fields) {
  const res = await apiFetch('/api/settings/secrets', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = body.error === 'encryption_key_missing'
      ? 'the server has no SECRETS_ENCRYPTION_KEY set'
      : body.error || `HTTP ${res.status}`;
    throw new Error(`Could not save API keys: ${reason}`);
  }
  state.integrationStatus = body.status;
  return body.status;
}

const SERVER_USER_FIELDS = ['name', 'linkedTeacherId', 'linkedStudentId', 'linkedStudentIds', 'parentName'];

function updateServerUser(userId, fields) {
  const body = Object.fromEntries(Object.entries(fields).filter(([k]) => SERVER_USER_FIELDS.includes(k)));
  if (!Object.keys(body).length) return;
  apiFetch(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
    .then((res) => {
      if (!res.ok) console.warn('Tutorsala: could not update login', res.status);
    })
    .catch((err) => console.warn('Tutorsala: could not update login', err.message));
}

export function isDatabaseMode() {
  return dbMode;
}

export { isServerAuthEnabled };

export function getStorageLabel() {
  return dbMode ? 'Neon PostgreSQL' : 'Browser localStorage';
}

export function getStorageBackendReason() {
  return storageBackendReason;
}

function uid(prefix = 'id') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function seedDemoData() {
  const teacher1 = {
    id: uid('teacher'),
    name: 'Dr. Anita Desai',
    email: 'anita@tutorhub.com',
    phone: '9876001001',
    subjects: ['Physics', 'Chemistry'],
    bio: '10+ years teaching board exam science',
    profileDraft: demoTutorProfile(),
    publicProfile: demoTutorProfile(),
    profileStatus: 'published',
  };

  const teacher2 = {
    id: uid('teacher'),
    name: 'Mr. Vikram Singh',
    email: 'vikram@tutorhub.com',
    phone: '9876001002',
    subjects: ['Mathematics'],
    bio: 'Specialist in algebra and geometry',
  };

  const scienceTopics = [
    'Introduction & Measurement',
    'Motion and Force',
    'Laws of Motion',
    'Gravitation',
    'Work, Energy & Power',
    'Atomic Structure',
    'Chemical Bonding',
    'Acids, Bases & Salts',
    'Cell Structure',
    'Human Physiology',
    'Revision & Mock Test',
  ];

  const mathTopics = [
    'Number Systems Review',
    'Linear Equations',
    'Quadratic Equations',
    'Polynomials',
    'Triangles & Congruence',
    'Coordinate Geometry',
    'Statistics Introduction',
    'Probability Basics',
  ];

  const batch1Base = {
    id: uid('batch'),
    name: 'Grade 10 — Science',
    subjects: ['Physics', 'Chemistry', 'Biology'],
    capacity: 20,
    notes: 'Board exam preparation batch',
    teacherId: teacher1.id,
    monthlyFee: 4500,
    feeDueDay: 5,
    scheduleDays: ['mon', 'wed', 'fri'],
    startTime: '16:00',
    endTime: '18:00',
    startDate: '2025-06-02',
    topics: scienceTopics,
    meetingPlatform: 'google-meet',
    createdAt: new Date().toISOString(),
  };

  const batch2Base = {
    id: uid('batch'),
    name: 'Grade 8 — Mathematics',
    subjects: ['Algebra', 'Geometry'],
    capacity: 15,
    notes: 'Foundation strengthening',
    teacherId: teacher2.id,
    monthlyFee: 3500,
    feeDueDay: 5,
    // Charged per class attended, billed every 8 classes (2 classes a week).
    feeType: 'per_class',
    perClassFee: 300,
    classesPerBill: 8,
    scheduleDays: ['tue', 'thu'],
    startTime: '17:00',
    endTime: '19:00',
    startDate: '2025-06-03',
    topics: mathTopics,
    meetingPlatform: 'zoom',
    createdAt: new Date().toISOString(),
  };

  const batch1 = {
    ...batch1Base,
    schedule: formatScheduleLabel(batch1Base.scheduleDays, batch1Base.startTime, batch1Base.endTime),
    sessions: generateSchedule({ ...batch1Base, batchName: batch1Base.name }).map((s, i) =>
      i < 4 ? { ...s, completed: true } : s
    ),
  };

  const batch2 = {
    ...batch2Base,
    schedule: formatScheduleLabel(batch2Base.scheduleDays, batch2Base.startTime, batch2Base.endTime),
    sessions: generateSchedule({ ...batch2Base, batchName: batch2Base.name }).map((s, i) =>
      i < 3 ? { ...s, completed: true } : s
    ),
  };

  const students = [
    {
      id: uid('student'),
      name: 'Aarav Sharma',
      batchId: batch1.id,
      grade: '10',
      email: 'aarav@email.com',
      phone: '9876543210',
      parentName: 'Rajesh Sharma',
      parentPhone: '9876500011',
      parentEmail: 'sharma@family.demo',
      address: '12 Park Street, Mumbai',
      joinDate: '2025-06-01',
      notes: 'Strong in Physics',
      feeStatus: 'active',
      feeStartDate: '2025-06-01',
    },
    {
      id: uid('student'),
      name: 'Priya Patel',
      batchId: batch1.id,
      grade: '10',
      email: 'priya@email.com',
      phone: '9876543211',
      parentName: 'Meena Patel',
      parentPhone: '9876500022',
      parentEmail: 'meena@email.com',
      address: '45 Lake View, Ahmedabad',
      joinDate: '2025-06-15',
      notes: 'Needs help in Chemistry',
      feeStatus: 'active',
      feeStartDate: '2025-06-15',
    },
    {
      id: uid('student'),
      name: 'Rohan Mehta',
      batchId: batch2.id,
      grade: '8',
      email: 'rohan@email.com',
      phone: '9876543212',
      parentName: 'Suresh Mehta',
      parentPhone: '9876500033',
      parentEmail: 'suresh@email.com',
      address: '78 Green Avenue, Pune',
      joinDate: '2025-07-01',
      notes: '',
      feeStatus: 'active',
      feeStartDate: '2025-07-01',
    },
  ];

  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

  const leads = [
    { id: uid('lead'), name: 'Kavya Reddy', phone: '9876510001', email: 'kavya@email.com', source: 'Website', stage: 'lead', grade: '9', course: 'Science', notes: 'Interested in weekend batch', followUpDate: '2025-07-23', createdAt: '2025-07-18', activities: [{ id: uid('act'), type: 'note', note: 'Captured from website form', at: '2025-07-18T10:00:00.000Z' }] },
    { id: uid('lead'), name: 'Arjun Nair', phone: '9876510002', email: 'arjun@email.com', source: 'WhatsApp', stage: 'inquiry', grade: '10', course: 'Science', notes: 'Asked about fees', followUpDate: '2025-07-22', createdAt: '2025-07-17', activities: [{ id: uid('act'), type: 'note', note: 'WhatsApp inquiry about fee structure', at: '2025-07-17T14:30:00.000Z' }] },
    { id: uid('lead'), name: 'Sneha Iyer', phone: '9876510003', email: 'sneha@email.com', source: 'Facebook Ads', stage: 'demo', grade: '8', course: 'Mathematics', notes: 'Demo scheduled Fri 5 PM', demoDate: '2025-07-25', demoTime: '17:00', createdAt: '2025-07-16', activities: [{ id: uid('act'), type: 'demo', note: 'Demo class scheduled for Fri 5 PM', at: '2025-07-16T11:00:00.000Z' }] },
    { id: uid('lead'), name: 'Dev Kapoor', phone: '9876510004', email: 'dev@email.com', source: 'Referral', stage: 'counseling', grade: '10', course: 'Science', notes: 'Parent wants career guidance', createdAt: '2025-07-14', activities: [] },
    { id: uid('lead'), name: 'Isha Gupta', phone: '9876510005', email: 'isha@email.com', source: 'Walk-in', stage: 'batch_allocation', grade: '8', course: 'Mathematics', notes: 'Ready to enroll — pick batch', createdAt: '2025-07-12', activities: [{ id: uid('act'), type: 'payment', note: 'Fee received — pending batch assignment', at: '2025-07-19T09:00:00.000Z' }] },
  ];

  const data = {
    batches: [batch1, batch2],
    students,
    teachers: [teacher1, teacher2],
    leads,
    organization: defaultData().organization,
    attendance: [
      { id: uid('att'), batchId: batch1.id, date: yesterday, records: { [students[0].id]: 'present', [students[1].id]: 'absent' } },
      { id: uid('att'), batchId: batch2.id, date: yesterday, records: { [students[2].id]: 'present' } },
    ],
    tests: [
      {
        id: uid('test'),
        name: 'Unit Test 1 — Physics',
        batchId: batch1.id,
        subject: 'Physics',
        date: '2025-07-10',
        maxMarks: 50,
        marks: { [students[0].id]: 42, [students[1].id]: 35 },
      },
      {
        id: uid('test'),
        name: 'Algebra Quiz',
        batchId: batch2.id,
        subject: 'Algebra',
        date: '2025-07-12',
        maxMarks: 30,
        marks: { [students[2].id]: 24 },
      },
    ],
    messages: [],
    invoices: [],
    tutorReviews: [{
      id: `rev_${teacher1.id}_${students[0].id}`,
      teacherId: teacher1.id,
      studentId: students[0].id,
      rating: 5,
      comment: 'Aarav finally enjoys Physics. Clear explanations and regular updates on his progress.',
      parentName: 'Rajesh Sharma',
      status: 'visible',
      createdAt: '2025-07-20T10:00:00.000Z',
    }],
    settings: defaultData().settings,
  };

  saveDataLocal(data);
  ensurePlatformData(data);
  migrateMultiTenant(data);
  seedDemoUsers(data); // before migrateCenterListings, which adds the family user (see hydrateState)
  migrateCenterListings(data);
  seedPlatformDemo(data, students, [batch1, batch2], [teacher1, teacher2]);
  return data;
}

function ensureState() {
  if (!state) throw new Error('Store not initialized — call initStore() first');
}

export function getSettings() {
  ensureState();
  const cid = getActiveCenterIdFromSession();
  if (!cid) return state.settings || defaultData().settings;
  state.centerSettings = state.centerSettings || {};
  if (!state.centerSettings[cid]) {
    state.centerSettings[cid] = { ...(state.settings || defaultData().settings) };
  }
  return state.centerSettings[cid];
}

function applyCenterListingMigration(data) {
  if (data._migratedV6) return data;

  const listingDefaults = {
    'bright-minds': {
      publicTagline: 'Board exam prep with expert tutors — flexible batches and proven results',
      categories: ['academics'],
      publicSubjects: ['Physics', 'Chemistry', 'Mathematics'],
      rating: 4.8,
      reviewCount: 124,
    },
    'excel-tutors-pune': {
      publicTagline: 'Grades 6–12 · small batches · personalized attention',
      categories: ['academics'],
      publicSubjects: ['Mathematics', 'Science', 'English'],
      rating: 4.6,
      reviewCount: 89,
    },
  };

  for (const center of data.centers || []) {
    if (center.listingEnabled === undefined) center.listingEnabled = true;
    const defaults = listingDefaults[center.slug] || {};
    if (!center.publicTagline && defaults.publicTagline) center.publicTagline = defaults.publicTagline;
    if (!center.publicSubjects?.length && defaults.publicSubjects) center.publicSubjects = defaults.publicSubjects;
    if (!center.categories?.length && defaults.categories) center.categories = defaults.categories;
    if (center.rating == null && defaults.rating != null) center.rating = defaults.rating;
    if (center.reviewCount == null && defaults.reviewCount != null) center.reviewCount = defaults.reviewCount;
  }

  data._migratedV6 = true;
  return data;
}

export function migrateCenterListings(data) {
  const run = (d) => applyBillingMigration(applyFamilyLoginMigration(applyBranchMigration(applyTuitionCategoriesMigration(applyCenterListingMigration(d)))));
  if (arguments.length > 0) return run(data);
  if (dbMode) return state;
  state = run(state);
  saveData(state);
  return state;
}

export function migrateFamilyLogin(data) {
  if (arguments.length > 0) return applyFamilyLoginMigration(data);
  state = applyFamilyLoginMigration(state);
  saveData(state);
  return state;
}

function applyFamilyLoginMigration(data) {
  if (data._migratedV9) return data;

  const users = data.users || [];
  const s1 = (data.students || []).find((s) => s.email === 'aarav@email.com')
    || data.students?.[0];
  const centerId = s1?.centerId || users.find((u) => u.centerId)?.centerId || data.centers?.[0]?.id;
  const familyEmail = 'sharma@family.demo';

  if (centerId && !users.some((u) => u.email === familyEmail)) {
    users.push({
      id: uid('user'),
      centerId,
      email: familyEmail,
      password: 'demo123',
      role: 'family',
      name: 'Sharma Family',
      parentName: 'Rajesh Sharma',
      linkedStudentIds: s1 ? [s1.id] : [],
    });
  }

  data.users = users.filter((u) => !['aarav@email.com', 'rajesh@email.com'].includes(u.email));
  data._migratedV9 = true;
  return data;
}

function applyBillingMigration(data) {
  if (data._migratedV10) return data;

  data.invoices = data.invoices || [];
  const billingDefaults = defaultData().settings.billing;

  if (data.settings && !data.settings.billing) {
    data.settings.billing = { ...billingDefaults };
  }
  if (data.centerSettings) {
    for (const cid of Object.keys(data.centerSettings)) {
      data.centerSettings[cid].billing = {
        ...billingDefaults,
        ...(data.centerSettings[cid].billing || {}),
      };
    }
  }

  for (const batch of data.batches || []) {
    if (batch.monthlyFee == null) batch.monthlyFee = 3000;
    if (batch.feeDueDay == null) batch.feeDueDay = 5;
  }

  for (const student of data.students || []) {
    if (!student.feeStatus) student.feeStatus = 'active';
    if (student.monthlyFeeOverride === undefined) student.monthlyFeeOverride = null;
    if (!student.feeStartDate) {
      student.feeStartDate = student.joinDate || new Date().toISOString().slice(0, 10);
    }
  }

  const bmCenter = (data.centers || []).find((c) => c.slug === 'bright-minds');
  if (bmCenter) {
    data.centerSettings = data.centerSettings || {};
    data.centerSettings[bmCenter.id] = data.centerSettings[bmCenter.id] || {};
    data.centerSettings[bmCenter.id].billing = {
      ...billingDefaults,
      upiId: 'brightminds@upi',
      bankDetails: 'Account: Bright Minds · IFSC: HDFC0001234',
      ...(data.centerSettings[bmCenter.id].billing || {}),
    };
  }

  data._migratedV10 = true;
  return data;
}

export function migrateBilling(data) {
  if (arguments.length > 0) return applyBillingMigration(data);
  state = applyBillingMigration(state);
  saveData(state);
  return state;
}

function defaultBranchForCenter(data, centerId) {
  const branches = (data.branches || []).filter((b) => b.centerId === centerId);
  return branches.find((b) => b.isDefault) || branches[0] || null;
}

function ensureCenterBranches(data, center) {
  data.branches = data.branches || [];
  let branches = data.branches.filter((b) => b.centerId === center.id);
  if (!branches.length) {
    const main = {
      id: uid('branch'),
      centerId: center.id,
      name: `${center.name} — Main`,
      city: center.city || '',
      status: 'active',
      isDefault: true,
      createdAt: center.createdAt || new Date().toISOString().slice(0, 10),
    };
    data.branches.push(main);
    branches = [main];
  }
  return branches;
}

function applyBranchMigration(data) {
  if (data._migratedV8) return data;

  data.branches = data.branches || [];

  for (const center of data.centers || []) {
    ensureCenterBranches(data, center);
  }

  const bright = (data.centers || []).find((c) => c.slug === 'bright-minds');
  if (bright) {
    const centerBranches = data.branches.filter((b) => b.centerId === bright.id);
    if (centerBranches.length === 1) {
      data.branches.push({
        id: uid('branch'),
        centerId: bright.id,
        name: 'Thane Center',
        city: 'Thane',
        address: 'Eastern Express Highway',
        status: 'active',
        isDefault: false,
        createdAt: '2025-06-01',
      });
    }

    const mumbai = defaultBranchForCenter(data, bright.id);
    const thane = data.branches.find((b) => b.centerId === bright.id && !b.isDefault);

    for (const batch of (data.batches || []).filter((b) => b.centerId === bright.id)) {
      if (batch.branchId) continue;
      batch.branchId = batch.subjects?.includes('Algebra') || batch.name?.includes('Math')
        ? thane?.id
        : mumbai?.id;
    }

    for (const student of (data.students || []).filter((s) => s.centerId === bright.id)) {
      if (student.branchId) continue;
      const batch = (data.batches || []).find((b) => b.id === student.batchId);
      student.branchId = batch?.branchId || mumbai?.id;
    }

    for (const teacher of (data.teachers || []).filter((t) => t.centerId === bright.id)) {
      if (teacher.branchId) continue;
      teacher.branchId = teacher.subjects?.includes('Mathematics') ? thane?.id : mumbai?.id;
    }

    (data.leads || []).filter((l) => l.centerId === bright.id).forEach((lead, idx) => {
      if (lead.branchId) return;
      lead.branchId = idx % 2 === 0 ? mumbai?.id : thane?.id;
    });
  }

  for (const key of ['batches', 'students', 'teachers', 'leads', 'attendance', 'tests', 'messages']) {
    for (const item of data[key] || []) {
      if (!item.centerId || item.branchId) continue;
      item.branchId = defaultBranchForCenter(data, item.centerId)?.id || null;
    }
  }

  for (const att of data.attendance || []) {
    if (att.branchId || !att.batchId) continue;
    const batch = (data.batches || []).find((b) => b.id === att.batchId);
    if (batch?.branchId) att.branchId = batch.branchId;
  }

  for (const test of data.tests || []) {
    if (test.branchId || !test.batchId) continue;
    const batch = (data.batches || []).find((b) => b.id === test.batchId);
    if (batch?.branchId) test.branchId = batch.branchId;
  }

  data._migratedV8 = true;
  return data;
}

export function migrateBranches(data) {
  if (arguments.length > 0) return applyBranchMigration(data);
  state = applyBranchMigration(state);
  saveData(state);
  return state;
}

function applyTuitionCategoriesMigration(data) {
  if (data._migratedV7) return data;

  const slugDefaults = {
    'bright-minds': {
      categories: ['academics'],
      publicSubjects: ['Physics', 'Chemistry', 'Mathematics'],
    },
    'excel-tutors-pune': {
      categories: ['academics'],
      publicSubjects: ['Mathematics', 'Science', 'English'],
    },
    'rhythm-steps-mumbai': {
      categories: ['dance'],
      publicSubjects: ['Classical', 'Bollywood', 'Contemporary'],
      publicTagline: 'From classical to contemporary — all ages welcome',
      rating: 4.9,
      reviewCount: 156,
    },
    'palette-art-studio': {
      categories: ['art', 'drawing'],
      publicSubjects: ['Painting', 'Sketching', 'Watercolor'],
      publicTagline: 'Fine art, sketching, and creative expression for kids & adults',
      rating: 4.7,
      reviewCount: 98,
    },
    'melody-music-hub': {
      categories: ['music'],
      publicSubjects: ['Vocal', 'Guitar', 'Piano'],
      publicTagline: 'Trinity-grade music lessons — vocal and instruments',
      rating: 4.8,
      reviewCount: 112,
    },
    'kickstart-sports-academy': {
      categories: ['sports'],
      publicSubjects: ['Cricket', 'Football', 'Fitness'],
      publicTagline: 'Coaching, fitness, and competitive sports training',
      rating: 4.5,
      reviewCount: 74,
    },
    'code-young-labs': {
      categories: ['coding'],
      publicSubjects: ['Python', 'Scratch', 'Robotics'],
      publicTagline: 'Coding and robotics for school students — build real projects',
      rating: 4.9,
      reviewCount: 203,
    },
    'express-languages': {
      categories: ['languages'],
      publicSubjects: ['English', 'French', 'IELTS Prep'],
      publicTagline: 'Spoken English, foreign languages, and exam prep',
      rating: 4.6,
      reviewCount: 67,
    },
    'craft-corner': {
      categories: ['craft', 'art'],
      publicSubjects: ['Pottery', 'DIY Crafts', 'Sculpture'],
      publicTagline: 'Hands-on craft workshops — pottery, DIY, and sculpture',
      rating: 4.7,
      reviewCount: 45,
    },
    'stagecraft-theatre': {
      categories: ['theatre'],
      publicSubjects: ['Acting', 'Stage Performance', 'Drama'],
      publicTagline: 'Acting, drama, and stage confidence for young performers',
      rating: 4.8,
      reviewCount: 52,
    },
  };

  for (const center of data.centers || []) {
    const defaults = slugDefaults[center.slug] || {};
    if (!center.categories?.length && defaults.categories) center.categories = defaults.categories;
    if (!center.publicSubjects?.length && defaults.publicSubjects) center.publicSubjects = defaults.publicSubjects;
    if (!center.publicTagline && defaults.publicTagline) center.publicTagline = defaults.publicTagline;
    if (center.rating == null && defaults.rating != null) center.rating = defaults.rating;
    if (center.reviewCount == null && defaults.reviewCount != null) center.reviewCount = defaults.reviewCount;
    if (center.listingEnabled === undefined) center.listingEnabled = true;
  }

  const slugs = new Set((data.centers || []).map((c) => c.slug));
  const extra = [
    { name: 'Rhythm Steps Dance Academy', slug: 'rhythm-steps-mumbai', city: 'Mumbai', phone: '9876100001' },
    { name: 'Palette Art Studio', slug: 'palette-art-studio', city: 'Mumbai', phone: '9876100002' },
    { name: 'Melody Music Hub', slug: 'melody-music-hub', city: 'Delhi', phone: '9876100003' },
    { name: 'Kickstart Sports Academy', slug: 'kickstart-sports-academy', city: 'Pune', phone: '9876100004' },
    { name: 'CodeYoung Labs', slug: 'code-young-labs', city: 'Bangalore', phone: '9876100005' },
    { name: 'Express Languages', slug: 'express-languages', city: 'Hyderabad', phone: '9876100006' },
    { name: 'Craft Corner Studio', slug: 'craft-corner', city: 'Chennai', phone: '9876100007' },
    { name: 'StageCraft Theatre School', slug: 'stagecraft-theatre', city: 'Mumbai', phone: '9876100008' },
  ];

  for (const item of extra) {
    if (slugs.has(item.slug)) continue;
    const defaults = slugDefaults[item.slug] || {};
    data.centers.push({
      id: uid('center'),
      status: 'active',
      plan: 'trial',
      createdAt: '2025-06-15',
      listingEnabled: true,
      ...item,
      categories: defaults.categories || ['academics'],
      publicSubjects: defaults.publicSubjects || [],
      publicTagline: defaults.publicTagline || `Quality programs in ${item.city}`,
      rating: defaults.rating ?? 4.5,
      reviewCount: defaults.reviewCount ?? 40,
    });
  }

  data._migratedV7 = true;
  return data;
}

function applyMultiTenantMigration(data) {
  if (data._migratedV5) return data;
  const centerId = data.centers?.[0]?.id || uid('center');
  if (!data.centers?.length) {
    data.centers = [{
      id: centerId,
      name: data.settings?.tutorName || 'Bright Minds Academy',
      slug: 'bright-minds',
      city: 'Mumbai',
      phone: '',
      status: 'active',
      plan: 'trial',
      createdAt: new Date().toISOString().slice(0, 10),
    }];
  }
  const cid = data.centers[0].id;
  const tag = (arr) => (arr || []).map((x) => ({ ...x, centerId: x.centerId || cid }));
  data.batches = tag(data.batches);
  data.students = tag(data.students);
  data.teachers = tag(data.teachers);
  data.leads = tag(data.leads);
  data.attendance = tag(data.attendance);
  data.tests = tag(data.tests);
  data.messages = tag(data.messages);
  if (data.centers.length === 1) {
    data.centers.push({
      id: uid('center'),
      name: 'Excel Tutors Pune',
      slug: 'excel-tutors-pune',
      city: 'Pune',
      phone: '9876000000',
      status: 'active',
      plan: 'trial',
      createdAt: '2025-07-01',
      listingEnabled: true,
      publicTagline: 'Grades 6–12 · small batches · personalized attention',
      publicSubjects: ['Mathematics', 'Science', 'English'],
      rating: 4.6,
      reviewCount: 89,
    });
  }
  data.centerSettings = data.centerSettings || {};
  if (!data.centerSettings[cid]) {
    data.centerSettings[cid] = { ...defaultData().settings, ...(data.settings || {}) };
  }
  data._migratedV5 = true;
  return data;
}

export function migrateMultiTenant(data) {
  if (arguments.length > 0) return applyMultiTenantMigration(data);
  if (dbMode) return state;
  state = applyMultiTenantMigration(state);
  saveData(state);
  return state;
}

function applySeedDemoUsers(data) {
  if (data.users?.length) return data;
  applyMultiTenantMigration(data);
  const centerId = data.centers[0].id;
  const t1 = data.teachers[0];
  const t2 = data.teachers[1];
  const s1 = data.students[0];
  data.users = [
    { id: uid('user'), email: 'owner@tutorsala.app', password: 'demo123', role: 'platform_owner', name: 'Platform Owner' },
    { id: uid('user'), centerId, email: 'admin@brightminds.demo', password: 'demo123', role: 'center_admin', name: 'Center Admin' },
    { id: uid('user'), centerId, email: 'anita@tutorhub.com', password: 'demo123', role: 'teacher', name: t1?.name || 'Teacher 1', linkedTeacherId: t1?.id },
    { id: uid('user'), centerId, email: 'vikram@tutorhub.com', password: 'demo123', role: 'teacher', name: t2?.name || 'Teacher 2', linkedTeacherId: t2?.id },
    {
      id: uid('user'),
      centerId,
      email: 'sharma@family.demo',
      password: 'demo123',
      role: 'family',
      name: 'Sharma Family',
      parentName: 'Rajesh Sharma',
      linkedStudentIds: s1 ? [s1.id] : [],
    },
  ];
  return data;
}

export function seedDemoUsers(data) {
  if (arguments.length > 0) return applySeedDemoUsers(data);
  if (dbMode) return;
  if (state.users?.length) return;
  applySeedDemoUsers(state);
  saveData(state);
}

export function getCenters() {
  return state.centers || [];
}

export function getCenter(id) {
  return (state.centers || []).find((c) => c.id === id);
}

/**
 * Platform owner: change a center's Tutorsala subscription (plan, pilot end, payment, limits).
 * Goes straight to the server, not through sync. Returns { center } or { error }.
 */
export async function updateCenterSubscription(centerId, update) {
  if (!dbMode) {
    // Browser-only demo: same rules, saved locally.
    const center = getCenter(centerId);
    if (!center) return { error: 'Center not found' };
    const payment = update.payment ? { id: uid('payment'), ...update.payment, recordedAt: new Date().toISOString() } : undefined;
    const subscription = applySubscriptionUpdate(center, { ...update, payment });
    return { center: saveCenter({ ...center, plan: subscription.plan, subscription }) };
  }
  let res;
  try {
    res = await apiFetch(`/api/platform/centers/${encodeURIComponent(centerId)}/subscription`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(update),
    });
  } catch {
    return { error: 'Could not reach the server. Please try again.' };
  }
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) return { error: payload.message || payload.error || `Could not save (${res.status})` };
  const id = String(payload.center.id);
  putStateRecord('centers', id, payload.center);
  syncedFor('centers').set(id, { json: JSON.stringify(payload.center), version: payload.version });
  persist();
  return { center: payload.center };
}

/**
 * Platform owner: close, reopen or permanently delete a center's account
 * (action 'close' | 'reopen' | 'purge'). Reloads the center list afterwards.
 */
export async function platformCenterAccount(centerId, action, body = {}) {
  if (!dbMode) return { error: 'Closing accounts needs the Tutorsala server.' };
  let res;
  try {
    res = await apiFetch(`/api/platform/centers/${encodeURIComponent(centerId)}/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return { error: 'Could not reach the server. Please try again.' };
  }
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) return { error: payload.message || payload.error || `Could not save (${res.status})` };
  await reloadStoreFromServer();
  return { ok: true, ...payload };
}

/** Active students in the current center against the plan's limit (admins only; others get null). */
export function getStudentLimitInfo() {
  const session = sessionInfo();
  const cid = getActiveCenterIdFromSession();
  if (!cid || !ADMIN_ROLES.includes(session?.role)) return null;
  const center = getCenter(cid);
  if (!center) return null;
  const limit = studentLimitFor(center);
  const used = countActiveStudents((state.students || []).filter((s) => !s.centerId || s.centerId === cid));
  return { limit, used, canAdd: used < limit, message: studentLimitMessage(limit) };
}

export function saveCenter(center) {
  const idx = (state.centers || []).findIndex((c) => c.id === center.id);
  if (idx >= 0) state.centers[idx] = center;
  else state.centers.push({ ...center, id: center.id || uid('center') });
  if (!state.centers) state.centers = [];
  persist();
  return state.centers.find((c) => c.id === (center.id || state.centers.at(-1).id));
}

export function getBranches(centerId) {
  ensureState();
  let branches = state.branches || [];
  const cid = centerId || getActiveCenterIdFromSession();
  if (cid) branches = branches.filter((b) => b.centerId === cid);
  return branches.filter((b) => b.status !== 'closed');
}

export function getBranch(id) {
  ensureState();
  return (state.branches || []).find((b) => b.id === id);
}

export function getDefaultBranch(centerId) {
  const branches = getBranches(centerId);
  return branches.find((b) => b.isDefault) || branches[0] || null;
}

export function createDefaultBranch(centerId, { name, city } = {}) {
  ensureState();
  const center = getCenter(centerId);
  const existing = getDefaultBranch(centerId);
  if (existing) return existing;
  const branch = {
    id: uid('branch'),
    centerId,
    name: name || `${center?.name || 'Center'} — Main`,
    city: city || center?.city || '',
    status: 'active',
    isDefault: true,
    createdAt: new Date().toISOString().slice(0, 10),
  };
  state.branches = state.branches || [];
  state.branches.push(branch);
  persist();
  return branch;
}

export function saveBranch(branch) {
  ensureState();
  state.branches = state.branches || [];
  const idx = state.branches.findIndex((b) => b.id === branch.id);
  if (idx >= 0) state.branches[idx] = branch;
  else {
    state.branches.push({
      ...branch,
      id: uid('branch'),
      centerId: branch.centerId || getActiveCenterIdFromSession(),
      status: branch.status || 'active',
      createdAt: branch.createdAt || new Date().toISOString().slice(0, 10),
    });
  }
  persist();
}

export function getUsers() {
  return state.users || [];
}

export function findUserByEmail(email) {
  return getUsers().find((u) => u.email === email.trim().toLowerCase());
}

export function createUser(user) {
  if (dbMode) {
    // Logins are created on the server; no password means "set one via Forgot password".
    const { password: _password, ...fields } = user;
    createServerUser(fields);
    return null;
  }
  const entry = {
    ...user,
    id: uid('user'),
    email: user.email.trim().toLowerCase(),
  };
  state.users = state.users || [];
  state.users.push(entry);
  return entry;
}

export function updateUser(userId, fields) {
  ensureState();
  const idx = (state.users || []).findIndex((u) => u.id === userId);
  if (idx < 0) return null;
  state.users[idx] = { ...state.users[idx], ...fields };
  if (dbMode) updateServerUser(userId, fields);
  else persist();
  return state.users[idx];
}

export function updateUserPassword(userId, password) {
  // Server mode changes passwords through the reset-password endpoints only.
  if (dbMode) return null;
  return updateUser(userId, { password });
}

const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Browser-only demo mode. `invite` makes a 7-day "choose your password" link. */
export function createPasswordResetToken(userId, email, { invite = false } = {}) {
  ensureState();
  state.passwordResetTokens = state.passwordResetTokens || [];
  state.passwordResetTokens = state.passwordResetTokens.filter((t) => t.userId !== userId || t.used);
  const token = `${invite ? 'inv' : 'rst'}_${Date.now()}_${Math.random().toString(36).slice(2, 14)}`;
  const entry = {
    token,
    userId,
    email: email.trim().toLowerCase(),
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + (invite ? INVITE_TTL_MS : PASSWORD_RESET_TTL_MS)).toISOString(),
    used: false,
  };
  state.passwordResetTokens.push(entry);
  persist();
  return entry;
}

export function findValidPasswordResetToken(token) {
  ensureState();
  const entry = (state.passwordResetTokens || []).find((t) => t.token === token && !t.used);
  if (!entry) return null;
  if (new Date(entry.expiresAt) < new Date()) return null;
  return entry;
}

export function markPasswordResetTokenUsed(token) {
  ensureState();
  const entry = (state.passwordResetTokens || []).find((t) => t.token === token);
  if (!entry) return;
  entry.used = true;
  persist();
}

export function linkCenterAdminTeacherProfile(userId, { enabled, teacherId, subjects = [] } = {}) {
  const user = (state.users || []).find((u) => u.id === userId);
  if (!user) return { ok: false, error: 'User not found' };

  if (!enabled) {
    updateUser(userId, { linkedTeacherId: null });
    return { ok: true, linkedTeacherId: null };
  }

  let tid = teacherId || null;
  if (tid) {
    const teacher = getTeacher(tid);
    if (!teacher) return { ok: false, error: 'Teacher not found' };
    saveTeacher({ ...teacher, userId });
  } else {
    const existing = scopeRecords(state.teachers).find(
      (t) => t.userId === userId || (user.email && t.email === user.email),
    );
    if (existing) {
      tid = existing.id;
      saveTeacher({ ...existing, userId });
    } else {
      saveTeacher({
        name: user.name,
        email: user.email || '',
        phone: '',
        subjects,
        bio: 'Center admin & tutor',
        userId,
      });
      tid = scopeRecords(state.teachers).find((t) => t.userId === userId)?.id
        || state.teachers.find((t) => t.userId === userId)?.id;
    }
  }

  if (!tid) return { ok: false, error: 'Could not create teacher profile' };
  updateUser(userId, { linkedTeacherId: tid });
  return { ok: true, linkedTeacherId: tid, teacher: getTeacher(tid) };
}

export function persistRaw() {
  persist();
}

export function initCenterSettings(centerId, name) {
  state.centerSettings = state.centerSettings || {};
  state.centerSettings[centerId] = { ...defaultData().settings, tutorName: name || 'Your Tutoring Center' };
  const center = getCenter(centerId);
  createDefaultBranch(centerId, { name: `${name || center?.name || 'Center'} — Main`, city: center?.city });
  persist();
}

// getState() hands out the real state, so code like `s.list = s.list.filter(...)` is saved.
// Only `settings` is redirected to the active center's settings.
const stateViews = new WeakMap();

export function getState() {
  ensureState();
  if (!stateViews.has(state)) {
    stateViews.set(
      state,
      new Proxy(state, {
        get: (target, prop) => (prop === 'settings' ? getSettings() : target[prop]),
      }),
    );
  }
  return stateViews.get(state);
}

export function persist() {
  ensureState();
  saveData(state);
}

export async function resetDemo() {
  // Server data is reset with `npm run seed:demo`, never from a browser.
  if (dbMode) throw new Error('Reset is only available in browser-only demo mode');
  try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
  state = seedDemoData();
  return state;
}

export function updateSettings(partial) {
  const cid = getActiveCenterIdFromSession();
  if (partial.billing) {
    partial = { ...partial, billing: { ...getBillingSettings(), ...partial.billing } };
  }
  if (!cid) {
    state.settings = { ...(state.settings || defaultData().settings), ...partial };
  } else {
    state.centerSettings = state.centerSettings || {};
    state.centerSettings[cid] = { ...getSettings(), ...partial };
  }
  persist();
}

export function getBillingSettings() {
  const settings = getSettings();
  const defaults = defaultData().settings.billing;
  return { ...defaults, ...(settings.billing || {}) };
}

export function saveBillingSettings(partial) {
  updateSettings({ billing: { ...getBillingSettings(), ...partial } });
}

// Teachers
export function getTeachers() {
  return scopeRecords(state.teachers);
}

export function getTeacher(id) {
  return scopeRecords(state.teachers).find((t) => t.id === id);
}

export function saveTeacher(teacher) {
  const idx = state.teachers.findIndex((t) => t.id === teacher.id);
  if (idx >= 0) state.teachers[idx] = withTenant(teacher);
  else state.teachers.push(withTenant({ ...teacher, id: uid('teacher') }));
  persist();
}

export function deleteTeacher(id) {
  state.teachers = state.teachers.filter((t) => t.id !== id);
  state.batches.forEach((b) => {
    if (b.teacherId === id) b.teacherId = null;
  });
  persist();
}

// CRM Leads
export function getLeads(stage) {
  let leads = scopeRecords(state.leads);
  if (stage) leads = leads.filter((l) => l.stage === stage);
  return leads;
}

export function getLead(id) {
  return scopeRecords(state.leads).find((l) => l.id === id);
}

export function saveLead(lead) {
  const idx = state.leads.findIndex((l) => l.id === lead.id);
  if (idx >= 0) {
    state.leads[idx] = lead;
    persist();
    return state.leads[idx];
  }
  const entry = withTenant({ ...lead, id: uid('lead'), createdAt: lead.createdAt || new Date().toISOString().slice(0, 10), activities: lead.activities || [] });
  state.leads.push(entry);
  persist();
  return entry;
}

const LEAD_STAGE_LABELS = {
  lead: 'Lead',
  inquiry: 'Inquiry',
  demo: 'Demo Class',
  counseling: 'Counseling',
  admission: 'Admission',
  payment: 'Payment',
  batch_allocation: 'Batch Allocation',
  converted: 'Enrolled',
};

export function addLeadActivity(leadId, type, note) {
  const lead = getLead(leadId);
  if (!lead) return;
  lead.activities = lead.activities || [];
  lead.activities.unshift({
    id: uid('act'),
    type,
    note,
    at: new Date().toISOString(),
  });
  persist();
}

export function updateLead(id, fields) {
  const lead = getLead(id);
  if (!lead) return null;
  Object.assign(lead, fields);
  persist();
  return lead;
}

export function moveLead(id, stage) {
  // Only a real enrolment (convertLeadToStudent) may mark a lead as enrolled.
  if (stage === 'converted') return;
  const lead = getLead(id);
  if (!lead) return;
  const prev = lead.stage;
  lead.stage = stage;
  if (prev !== stage) {
    addLeadActivity(id, 'stage', `Moved to ${LEAD_STAGE_LABELS[stage] || stage}`);
  }
  persist();
}

export function deleteLead(id) {
  state.leads = state.leads.filter((l) => l.id !== id);
  persist();
}

export function convertLeadToStudent(leadId, batchId) {
  const lead = getLead(leadId);
  if (!lead) return null;
  const batch = getBatch(batchId);
  if (batch && getStudents(batchId).length >= (batch.capacity || 999)) {
    return { error: 'Batch is at full capacity' };
  }
  const student = {
    name: lead.name,
    batchId,
    branchId: lead.branchId || batch?.branchId,
    grade: lead.grade || '',
    email: lead.email || '',
    phone: lead.phone || '',
    parentName: lead.parentName || lead.name + ' (Parent)',
    parentPhone: lead.parentPhone || lead.phone || '',
    parentEmail: lead.parentEmail || lead.email || '',
    joinDate: new Date().toISOString().slice(0, 10),
    feeStatus: 'active',
    feeStartDate: new Date().toISOString().slice(0, 10),
    notes: lead.notes || '',
  };
  const saved = saveStudent(student);
  if (saved?.error) return saved;
  ensureFamilyAccountForStudent(student, lead);
  lead.stage = 'converted';
  lead.convertedStudentId = student.id;
  addLeadActivity(leadId, 'converted', `Enrolled in ${batch?.name || 'batch'}`);
  persist();
  return student;
}

function ensureFamilyAccountForStudent(student, lead) {
  const parentEmail = (lead.parentEmail || lead.email || '').trim().toLowerCase();
  if (!parentEmail) return null;

  let user = findUserByEmail(parentEmail);
  if (user) {
    if (user.role === 'family') {
      const ids = new Set(user.linkedStudentIds || []);
      ids.add(student.id);
      updateUser(user.id, { linkedStudentIds: [...ids] });
    }
    return user;
  }

  user = createUser({
    centerId: student.centerId,
    name: lead.parentName || `${student.name}'s Family`,
    email: parentEmail,
    // Browser-only demo mode. In server mode the password is dropped and the family
    // sets their own with "Forgot password".
    password: 'demo123',
    role: 'family',
    parentName: lead.parentName || undefined,
    linkedStudentIds: [student.id],
  });
  persist();
  return user;
}

/**
 * Marks a class done (or not). When done, `coveredNotes` records what was actually taught;
 * `carryOver` puts "<topic> (continued)" on the batch's next scheduled class. Planned topics
 * are never changed.
 */
export function markSessionComplete(batchId, sessionId, completed = true, { coveredNotes, carryOver = false } = {}) {
  const batch = getBatch(batchId);
  const session = batch?.sessions?.find((s) => s.id === sessionId);
  if (!session) return false;
  normalizeSession(session);
  session.status = completed ? 'completed' : 'scheduled';
  session.completed = completed;
  if (completed) {
    if (coveredNotes !== undefined) session.coveredNotes = String(coveredNotes).trim();
    session.completedAt = new Date().toISOString();
    const next = (batch.sessions || [])
      .filter((s) => s.id !== session.id && normalizeSession(s).status === 'scheduled' && s.date >= session.date)
      .sort((a, b) => `${a.date}${a.startTime || ''}`.localeCompare(`${b.date}${b.startTime || ''}`))[0];
    if (next) {
      if (carryOver) next.carryOver = `${session.topic} (continued)`;
      else if (next.carryOver === `${session.topic} (continued)`) delete next.carryOver;
    }
  } else {
    delete session.completedAt;
  }
  persist();
  return true;
}

function findBatchSession(batchId, sessionId) {
  const batch = getBatch(batchId);
  const session = batch?.sessions?.find((s) => s.id === sessionId);
  return { batch, session };
}

async function notifyBatchParentsSession(batch, session, kind) {
  const { sendWhatsApp } = await import('./whatsapp.js');
  const academy = getState().settings.tutorName;
  const students = getStudents(batch.id);
  let notified = 0;

  for (const student of students) {
    if (!student.parentPhone) continue;
    let message;
    if (kind === 'cancelled') {
      message = `Dear ${student.parentName},

Class cancelled for ${student.name}:

📚 ${session.topic} (${batch.name})
📅 ${session.date} · ${formatTime(session.startTime)}${session.cancelReason ? `\nNote: ${session.cancelReason}` : ''}

— ${academy}`;
    } else {
      const old = session.rescheduledFrom;
      message = `Dear ${student.parentName},

Class rescheduled for ${student.name}:

📚 ${session.topic} (${batch.name})
${old ? `Was: ${old.date} · ${formatTime(old.startTime)}\n` : ''}Now: ${session.date} · ${formatTime(session.startTime)}–${formatTime(session.endTime)}
${session.rescheduleReason ? `Note: ${session.rescheduleReason}\n` : ''}${sessionJoinLink(session) ? `Join: ${sessionJoinLink(session)}` : ''}

— ${academy}`;
    }
    await sendWhatsApp({
      to: student.parentPhone,
      message,
      type: kind === 'cancelled' ? 'class_cancelled' : 'class_rescheduled',
      meta: { batchId: batch.id, sessionId: session.id, studentId: student.id },
    });
    notified += 1;
  }
  return notified;
}

export async function cancelBatchSession(batchId, sessionId, { reason = '', notifyParents = true } = {}) {
  const { batch, session } = findBatchSession(batchId, sessionId);
  if (!batch || !session) return { ok: false, error: 'Session not found' };
  normalizeSession(session);
  if (session.status === 'completed') return { ok: false, error: 'Completed classes cannot be cancelled' };
  session.status = 'cancelled';
  session.completed = false;
  session.cancelReason = reason.trim();
  session.cancelledAt = new Date().toISOString();
  persist();
  const notified = notifyParents ? await notifyBatchParentsSession(batch, session, 'cancelled') : 0;
  return { ok: true, notified };
}

export async function rescheduleBatchSession(
  batchId,
  sessionId,
  { date, startTime, endTime, reason = '', notifyParents = true } = {}
) {
  const { batch, session } = findBatchSession(batchId, sessionId);
  if (!batch || !session) return { ok: false, error: 'Session not found' };
  normalizeSession(session);
  if (session.status === 'completed') return { ok: false, error: 'Completed classes cannot be rescheduled' };
  if (!date || !startTime || !endTime) return { ok: false, error: 'Date and time are required' };

  session.rescheduledFrom = {
    date: session.date,
    startTime: session.startTime,
    endTime: session.endTime,
  };
  session.date = date;
  session.startTime = startTime;
  session.endTime = endTime;
  session.status = 'scheduled';
  session.completed = false;
  session.rescheduleReason = reason.trim();
  session.rescheduledAt = new Date().toISOString();
  persist();
  const notified = notifyParents ? await notifyBatchParentsSession(batch, session, 'rescheduled') : 0;
  return { ok: true, notified };
}

export function restoreBatchSession(batchId, sessionId) {
  const { batch, session } = findBatchSession(batchId, sessionId);
  if (!batch || !session) return { ok: false, error: 'Session not found' };
  session.status = 'scheduled';
  session.completed = false;
  session.cancelReason = '';
  delete session.cancelledAt;
  persist();
  return { ok: true };
}

export function getBatchSession(batchId, sessionId) {
  const { batch, session } = findBatchSession(batchId, sessionId);
  if (!batch || !session) return null;
  return normalizeSession({ ...session, batchId: batch.id, batchName: batch.name });
}

export function getTeacherReport(teacherId) {
  const teacher = getTeacher(teacherId);
  if (!teacher) return null;

  const batches = state.batches.filter((b) => b.teacherId === teacherId);
  const students = batches.flatMap((b) => getStudents(b.id));
  const sessions = batches.flatMap((b) => b.sessions || []);
  const progress = getSessionProgress(sessions);
  const upcoming = getUpcomingSessions(batches, 5);

  return {
    teacher,
    batchCount: batches.length,
    studentCount: students.length,
    sessionsTotal: sessions.length,
    sessionsCompleted: progress.completed,
    completionRate: progress.percent,
    upcoming,
    batches: batches.map((b) => ({
      id: b.id,
      name: b.name,
      students: getStudents(b.id).length,
      progress: getSessionProgress(b.sessions).percent,
    })),
  };
}

// Batches
export function getRawState() {
  ensureState();
  return state;
}

export function getBatches() {
  let batches = scopeRecords(state.batches);
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY));
    if (s?.role === 'teacher' && s.linkedTeacherId) {
      batches = batches.filter((b) => b.teacherId === s.linkedTeacherId);
    }
  } catch { /* ignore */ }
  return batches;
}

export function getBatch(id) {
  return scopeRecords(state.batches).find((b) => b.id === id);
}

function syncBatchAvailabilitySlotId(batch) {
  if (!batch?.teacherId) return batch;
  const slots = getTutorAvailability(batch.teacherId).slots || [];
  if (!slots.length) return batch;
  if (batch.availabilitySlotId && slots.some((s) => s.id === batch.availabilitySlotId)) return batch;
  const matched = findBatchAvailabilitySlot(batch, slots);
  if (matched?.id) batch.availabilitySlotId = matched.id;
  return batch;
}

export function saveBatch(batch) {
  const normalized = migrateBatch(batch);
  normalized.schedule =
    normalized.schedule ||
    formatScheduleLabel(normalized.scheduleDays, normalized.startTime, normalized.endTime);
  syncBatchAvailabilitySlotId(normalized);

  const idx = state.batches.findIndex((b) => b.id === normalized.id);
  if (idx >= 0) state.batches[idx] = normalized;
  else state.batches.push(withTenant({ ...normalized, id: uid('batch'), createdAt: new Date().toISOString() }));
  persist();
}

export function deleteBatch(id) {
  state.batches = state.batches.filter((b) => b.id !== id);
  state.students = state.students.filter((s) => s.batchId !== id);
  state.attendance = state.attendance.filter((a) => a.batchId !== id);
  state.tests = state.tests.filter((t) => t.batchId !== id);
  persist();
}

export function updateBatchSessions(batchId, sessions) {
  const batch = getBatch(batchId);
  if (!batch) return;
  batch.sessions = sessions;
  persist();
}

export function getBatchProgress(batchId) {
  const batch = getBatch(batchId);
  return getSessionProgress(batch?.sessions || []);
}

export function getStudentReport(studentId) {
  const student = getStudent(studentId);
  if (!student) return null;

  const batch = getBatch(student.batchId);
  const attendance = getStudentAttendanceStats(studentId);
  const tests = getStudentTestStats(studentId);
  const curriculum = getBatchProgress(student.batchId);

  return {
    student,
    batch,
    attendance,
    tests,
    curriculumProgress: curriculum.percent,
    sessionsCompleted: curriculum.completed,
    sessionsTotal: curriculum.total,
  };
}

// Students
export function getStudents(batchId) {
  let students = scopeRecords(state.students);
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY));
    if (s?.role === 'student' && s.linkedStudentId) {
      students = students.filter((x) => x.id === s.linkedStudentId);
    } else if (s?.role === 'parent' && s.linkedStudentIds?.length) {
      students = students.filter((x) => s.linkedStudentIds.includes(x.id));
    } else if (s?.role === 'family' && s.linkedStudentIds?.length) {
      if (s.familyView === 'student') {
        const sid = s.activeStudentId || s.linkedStudentIds[0];
        students = students.filter((x) => x.id === sid);
      } else {
        students = students.filter((x) => s.linkedStudentIds.includes(x.id));
      }
    } else if (s?.role === 'teacher' && s.linkedTeacherId) {
      const batchIds = new Set(getBatches().map((b) => b.id));
      students = students.filter((x) => batchIds.has(x.batchId));
    }
  } catch { /* ignore */ }
  if (batchId) students = students.filter((s) => s.batchId === batchId);
  return students;
}

export function getStudent(id) {
  return scopeRecords(state.students).find((s) => s.id === id);
}

export function saveStudent(student) {
  const normalized = {
    feeStatus: student.feeStatus || 'active',
    monthlyFeeOverride: student.monthlyFeeOverride ?? null,
    feeStartDate: student.feeStartDate || student.joinDate || new Date().toISOString().slice(0, 10),
    ...student,
  };
  const idx = state.students.findIndex((s) => s.id === normalized.id);
  if (idx < 0) {
    // The plan allows a set number of active students (the server checks this too).
    const seats = getStudentLimitInfo();
    if (seats && !seats.canAdd) return { error: seats.message, code: STUDENT_LIMIT_ERROR };
  }
  if (idx >= 0) state.students[idx] = normalized;
  else state.students.push(withTenant({ ...normalized, id: uid('student') }));
  persist();
  return null;
}

export function deleteStudent(id) {
  state.students = state.students.filter((s) => s.id !== id);
  persist();
}

// Billing / invoices
export function getInvoices(filters = {}) {
  let list = scopeRecords(state.invoices || []);
  if (filters.status) list = list.filter((i) => i.status === filters.status);
  if (filters.periodStart) list = list.filter((i) => i.periodStart === filters.periodStart);
  if (filters.batchId) list = list.filter((i) => i.batchId === filters.batchId);
  return list.sort((a, b) => b.periodStart.localeCompare(a.periodStart) || (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export function getInvoice(id) {
  return scopeRecords(state.invoices || []).find((i) => i.id === id);
}

export function saveInvoice(invoice) {
  state.invoices = state.invoices || [];
  const idx = state.invoices.findIndex((i) => i.id === invoice.id);
  const rec = invoice.centerId ? invoice : withTenant(invoice);
  if (idx >= 0) state.invoices[idx] = rec;
  else state.invoices.push(rec);
  persist();
  return rec;
}

// Attendance
export function getAttendance(batchId, date) {
  return state.attendance.find((a) => a.batchId === batchId && a.date === date);
}

export function getAttendanceHistory(batchId) {
  return scopeRecords(state.attendance)
    .filter((a) => !batchId || a.batchId === batchId)
    .sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Saves attendance and marks that class's lesson plans (same batch and date) as delivered
 * when the class was held. Returns the lesson plans it marked.
 */
export function saveAttendance(batchId, date, records) {
  const existing = getAttendance(batchId, date);
  if (existing) {
    existing.records = records;
  } else {
    state.attendance.push(withTenant({ id: uid('att'), batchId, date, records }));
  }
  const delivered = plansDeliveredByAttendance(state.lessonPlans, batchId, date, records);
  for (const lp of delivered) {
    lp.status = 'delivered';
    lp.deliveredAt = date;
    lp.deliveredBy = 'attendance';
  }
  persist();
  return delivered;
}

export function getStudentAttendanceStats(studentId) {
  const records = scopeRecords(state.attendance).flatMap((a) =>
    a.records[studentId] ? [{ date: a.date, status: a.records[studentId] }] : []
  );
  const total = records.length;
  const present = records.filter((r) => r.status === 'present').length;
  const absent = records.filter((r) => r.status === 'absent').length;
  const late = records.filter((r) => r.status === 'late').length;
  return { total, present, absent, late, rate: total ? Math.round((present / total) * 100) : 0, records };
}

// Tests
export function getTests(batchId) {
  let tests = scopeRecords(state.tests);
  if (batchId) tests = tests.filter((t) => t.batchId === batchId);
  return tests;
}

export function getTest(id) {
  return scopeRecords(state.tests).find((t) => t.id === id);
}

export function saveTest(test) {
  const idx = state.tests.findIndex((t) => t.id === test.id);
  if (idx >= 0) state.tests[idx] = test;
  else state.tests.push(withTenant({ ...test, id: uid('test') }));
  persist();
}

export function deleteTest(id) {
  state.tests = state.tests.filter((t) => t.id !== id);
  persist();
}

export function getStudentTestStats(studentId) {
  const results = scopeRecords(state.tests).flatMap((t) => {
    const score = t.marks[studentId];
    if (score == null) return [];
    return [{ test: t.name, subject: t.subject, date: t.date, score, max: t.maxMarks, pct: Math.round((score / t.maxMarks) * 100) }];
  });
  const avg = results.length
    ? Math.round(results.reduce((s, r) => s + r.pct, 0) / results.length)
    : 0;
  return { results, avg };
}

// Messages
export function getMessages() {
  return [...scopeRecords(state.messages)].sort((a, b) => b.sentAt.localeCompare(a.sentAt));
}

export function addMessage(message) {
  state.messages.unshift(withTenant({ ...message, id: uid('msg'), sentAt: new Date().toISOString() }));
  persist();
}

export function exportAll() {
  return JSON.stringify(state, null, 2);
}

export function importAll(json) {
  const parsed = JSON.parse(json);
  state = { ...defaultData(), ...parsed };
  state.batches = (state.batches || []).map(migrateBatch);
  persist();
  return state;
}

export { getUpcomingSessions, getSessionProgress };
