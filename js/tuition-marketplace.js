import { esc } from './html.js';
import { getCenters, saveLead, getBranches, getDefaultBranch, isDatabaseMode } from './store.js';
import { apiFetch } from './api-client.js';
import { listingTutors, tutorCardHtml, tutorProfileHtml } from './tutor-profile.js';
import {
  getSession, getCurrentUser, getEffectiveRole,
  getLinkedStudentId, getLinkedStudentIds,
} from './auth.js';
import {
  TUITION_CATEGORIES,
  inferCategoriesFromSubjects,
  renderCategoryChips,
  renderCategoryBadges,
  getCategoryLabel,
} from './tuition-categories.js';

export const TUITION_PENDING_KEY = 'tuition_pending_center';
export const TUITION_OPEN_KEY = 'tuition_open_center';
export const TUITION_PAGE_SIZE = 6;
export const TUITION_PAGE_STEP = 6;

export function canSendTuitionInquiry() {
  const role = getEffectiveRole();
  return role === 'student' || role === 'parent';
}

function rawByCenter(arr, centerId) {
  return (arr || []).filter((x) => x.centerId === centerId);
}

function getCenterStats(centerId, rawState) {
  // Server mode: public listings carry their own counts.
  const listed = rawState?.centers?.find((c) => c.id === centerId)?._stats;
  if (listed) return listed;
  return {
    teachers: rawByCenter(rawState?.teachers, centerId).length,
    students: rawByCenter(rawState?.students, centerId).length,
    batches: rawByCenter(rawState?.batches, centerId).length,
  };
}

export function enrichCenterListing(center, rawState) {
  const batches = rawByCenter(rawState?.batches, center.id);
  const fromBatches = [...new Set(
    batches.flatMap((b) => [...(b.subjects || []), ...(b.topics || [])].filter(Boolean)),
  )];
  const stats = getCenterStats(center.id, rawState || {});
  const subjects = center.publicSubjects?.length ? center.publicSubjects : fromBatches.slice(0, 8);
  const categories = center.categories?.length ? center.categories : inferCategoriesFromSubjects(subjects);

  return {
    ...center,
    ...stats,
    subjects,
    categories,
    tagline: center.publicTagline || `Expert tutoring in ${center.city || 'your city'}`,
    // No made-up rating: a center without reviews shows as new.
    rating: center.reviewCount ? center.rating ?? null : null,
    reviewCount: center.reviewCount ?? 0,
  };
}

export function getListedCenters(rawState) {
  // Server mode: the public listing of every center (signed-in users only load their own center).
  const centers = rawState?.publicCenters?.length ? rawState.publicCenters : getCenters();
  return centers
    .filter((c) => c.status !== 'suspended' && c.status !== 'closed' && c.listingEnabled !== false)
    .map((c) => enrichCenterListing(c, rawState));
}

function getEnrolledCenterIds(rawState) {
  const session = getSession();
  const ids = new Set();
  const role = getEffectiveRole();

  if (role === 'student') {
    const sid = getLinkedStudentId();
    const student = rawState?.students?.find((s) => s.id === sid);
    if (student?.centerId) ids.add(student.centerId);
    else if (session?.centerId) ids.add(session.centerId);
  }

  if (role === 'parent') {
    const childIds = getLinkedStudentIds();
    for (const cid of childIds) {
      const student = rawState?.students?.find((s) => s.id === cid);
      if (student?.centerId) ids.add(student.centerId);
    }
    if (!ids.size && session?.centerId) ids.add(session.centerId);
  }

  return ids;
}

function enrolledBadge(centerId, rawState) {
  const ids = getEnrolledCenterIds(rawState);
  if (!ids.has(centerId)) return '';
  const role = getEffectiveRole();
  if (role === 'parent') {
    return '<span class="badge badge-green" style="margin-left:6px">Your child enrolled here</span>';
  }
  return '<span class="badge badge-green" style="margin-left:6px">Your center</span>';
}

/** "★ 4.6 (12 reviews)" only when there are real reviews, else "New on Tutor Śālā". */
function ratingText(listing) {
  return listing.rating && listing.reviewCount ? `★ ${listing.rating} (${listing.reviewCount} reviews)` : 'New on Tutor Śālā';
}

/** The link a center shares: opens the home page with its details shown. */
export function centerShareUrl(listing, origin = window.location.origin) {
  return `${origin}/c/${encodeURIComponent(listing.slug || listing.id)}`;
}

function tuitionCard(listing, rawState) {
  const subjectLine = listing.subjects.length
    ? listing.subjects.slice(0, 4).join(', ')
    : 'Multiple programs';
  const catBadges = renderCategoryBadges(listing.categories?.slice(0, 3) || []);
  return `
    <div class="batch-card" data-tuition-card="${esc(listing.id)}" data-search="${[
      listing.name,
      listing.city,
      ...listing.subjects,
      ...(listing.categories || []).map(getCategoryLabel),
    ].join(' ').toLowerCase()}">
      <div class="meta">${esc(listing.city || '—')} · ${esc(ratingText(listing))}</div>
      <h4>${esc(listing.name)}${enrolledBadge(listing.id, rawState)}</h4>
      <div class="tuition-card-cats">${catBadges}${listing.teachesAbroad ? '<span class="badge badge-green" style="margin-left:6px">Teaches abroad</span>' : ''}</div>
      <p style="font-size:0.82rem;color:var(--text-muted);margin:8px 0">${esc(listing.tagline)}</p>
      <p style="font-size:0.78rem;color:var(--text-muted)">${subjectLine}</p>
      ${listing.listingOnly ? '' : `<div class="meta" style="margin-top:8px">${esc(listing.batches)} batch(es) · ${esc(listing.teachers)} teacher(s)</div>`}
      <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-sm btn-primary" data-action="tuition-view" data-id="${esc(listing.id)}">View details</button>
        ${listing.slug ? `<a class="btn btn-sm btn-secondary" href="/c/${encodeURIComponent(listing.slug)}">Open page</a>` : ''}
      </div>
    </div>`;
}

function sortListings(listings, rawState) {
  const enrolled = getEnrolledCenterIds(rawState);
  return [...listings].sort((a, b) => {
    const aEn = enrolled.has(a.id) ? 1 : 0;
    const bEn = enrolled.has(b.id) ? 1 : 0;
    if (aEn !== bEn) return bEn - aEn;
    if (a.featured !== b.featured) return (b.featured ? 1 : 0) - (a.featured ? 1 : 0);
    if (b.rating !== a.rating) return b.rating - a.rating;
    return (b.reviewCount || 0) - (a.reviewCount || 0);
  });
}

function hasActiveFilters({ q = '', city = '', subject = '', category = '' } = {}) {
  return Boolean(q.trim() || city || subject || category);
}

function filterListings(listings, { q = '', city = '', subject = '', category = '' } = {}) {
  const query = q.trim().toLowerCase();
  return listings.filter((l) => {
    if (category && !(l.categories || []).includes(category)) return false;
    if (city && (l.city || '').toLowerCase() !== city.toLowerCase()) return false;
    if (subject && !l.subjects.some((s) => s.toLowerCase().includes(subject.toLowerCase()))) return false;
    if (!query) return true;
    const hay = [
      l.name,
      l.city,
      l.tagline,
      ...l.subjects,
      ...(l.categories || []).map(getCategoryLabel),
    ].join(' ').toLowerCase();
    return hay.includes(query);
  });
}

function pagerHtml({ shown, total, filtering }) {
  // The grid already says when nothing matches; no second message here.
  if (!total) return '';
  if (shown >= total) {
    return `<p class="tuition-pager-note">Showing all <strong>${total}</strong> matching center${total === 1 ? '' : 's'}</p>`;
  }
  const hint = filtering
    ? 'Refine search or load more results below.'
    : `${total} centers on Tutorsala — search by city or subject, or load more.`;
  return `
    <p class="tuition-pager-note">Showing <strong>${shown}</strong> of <strong>${total}</strong> centers · ${hint}</p>
    <button type="button" class="btn btn-secondary btn-sm" data-action="tuition-load-more">Show more centers</button>`;
}

function getFilterValues() {
  return {
    q: document.getElementById('tuitionSearch')?.value || '',
    city: document.getElementById('tuitionCityFilter')?.value || '',
    subject: document.getElementById('tuitionSubjectFilter')?.value || '',
    category: document.querySelector('.tuition-cat-chip.active')?.dataset.category || '',
  };
}

function syncCategoryChips(activeId) {
  const wrap = document.getElementById('tuitionCategoryFilters');
  if (!wrap) return;
  wrap.querySelectorAll('.tuition-cat-chip').forEach((btn) => {
    const on = btn.dataset.category === activeId;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
}

function cityOptions(listings) {
  const cities = [...new Set(listings.map((l) => l.city).filter(Boolean))].sort();
  return cities.map((c) => `<option value="${c}">${c}</option>`).join('');
}

function subjectOptions(listings) {
  const subjects = [...new Set(listings.flatMap((l) => l.subjects))].sort();
  return subjects.map((s) => `<option value="${s}">${s}</option>`).join('');
}

export function renderTuitionMarketplace(rawState, options = {}) {
  const { publicHome = false } = options;
  const listings = sortListings(getListedCenters(rawState), rawState);
  const cities = [...new Set(listings.map((l) => l.city).filter(Boolean))];
  const categoryCount = new Set(listings.flatMap((l) => l.categories || [])).size;
  const initial = listings.slice(0, TUITION_PAGE_SIZE);

  const banner = publicHome ? '' : `
    <div class="vision-banner">
      <h3>Tuition Marketplace</h3>
      <p>Search tuition centers on Tutorsala — academics, dance, art, music, sports, coding, and more.</p>
    </div>`;

  if (!listings.length) {
    return `${banner}<div class="tuition-empty">
      <p><strong>Teachers and centres are joining now.</strong> Check back soon.</p>
      <p>Do you teach or coach? <a href="/list-centre">List your centre free</a> and parents can find you here.</p>
    </div>`;
  }

  // Counters help centre owners inside the app; parents on the home page don't need them.
  const stats = publicHome ? '' : `<div class="stats-grid tuition-stats">
      <div class="stat-card"><div class="label">Centers on platform</div><div class="value">${esc(listings.length)}</div></div>
      <div class="stat-card"><div class="label">Categories</div><div class="value">${categoryCount || TUITION_CATEGORIES.length}</div></div>
      <div class="stat-card"><div class="label">Cities</div><div class="value">${esc(cities.length)}</div></div>
    </div>`;

  return `
    ${banner}
    ${stats}
    ${renderCategoryChips('')}
    <div class="tuition-search-panel">
      <label class="tuition-search-label" for="tuitionSearch">Refine your search</label>
      <div class="toolbar tuition-toolbar">
        <input id="tuitionSearch" type="search" placeholder="Search name, city, program…" autocomplete="off">
        <select id="tuitionCityFilter" aria-label="Filter by city"><option value="">All cities</option>${cityOptions(listings)}</select>
        <select id="tuitionSubjectFilter" aria-label="Filter by program"><option value="">All programs</option>${subjectOptions(listings)}</select>
      </div>
    </div>
    <div class="card-grid" id="tuitionGrid">${initial.length
    ? initial.map((l) => tuitionCard(l, rawState)).join('')
    : '<p class="empty-state">Centres are joining now. Do you teach? <a href="/list-centre">List your centre free</a>.</p>'}</div>
    <div class="tuition-pager" id="tuitionPager">${pagerHtml({
    shown: initial.length,
    total: listings.length,
    filtering: false,
  })}</div>`;
}

function inquiryFormHtml(listing, rawState) {
  const role = getEffectiveRole();
  const user = getCurrentUser();
  const session = getSession();
  const branchField = branchPickerHtml(listing);

  if (role === 'parent') {
    const childIds = getLinkedStudentIds();
    const children = (rawState?.students || []).filter((s) => childIds.includes(s.id));
    return `
      <div class="form-grid">
        ${branchField}
        <div class="form-group"><label>Child</label>
          <select id="tmChild">${children.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} · Grade ${esc(s.grade || '—')}</option>`).join('') || '<option value="">No linked child</option>'}
          </select>
        </div>
        <div class="form-group"><label>Your name</label><input id="tmName" value="${esc(user?.parentName || user?.name || '')}"></div>
        <div class="form-group"><label>Email</label><input id="tmEmail" value="${esc(user?.email || '')}"></div>
        <div class="form-group full"><label>Message</label><textarea id="tmMessage" rows="3" placeholder="Tell ${esc(listing.name)} what you are looking for…"></textarea></div>
      </div>`;
  }

  const sid = getLinkedStudentId();
  const student = rawState?.students?.find((s) => s.id === sid) || getStudentsFallback(rawState, session);
  return `
    <div class="form-grid">
      ${branchField}
      <div class="form-group"><label>Your name</label><input id="tmName" value="${esc(student?.name || user?.name || '')}"></div>
      <div class="form-group"><label>Email</label><input id="tmEmail" value="${esc(user?.email || '')}"></div>
      <div class="form-group"><label>Grade</label><input id="tmGrade" value="${esc(student?.grade || '')}"></div>
      <div class="form-group full"><label>Message</label><textarea id="tmMessage" rows="3" placeholder="Tell ${esc(listing.name)} what you are looking for…"></textarea></div>
    </div>`;
}

function getStudentsFallback(rawState, session) {
  if (!session?.centerId) return null;
  return (rawState?.students || []).find((s) => s.centerId === session.centerId);
}

// Server mode: other centers' branches come with their public listing.
function listingBranches(listing) {
  return listing._branches || getBranches(listing.id);
}

function listingDefaultBranch(listing) {
  if (listing._branches) return listing._branches.find((b) => b.isDefault) || listing._branches[0] || null;
  return getDefaultBranch(listing.id);
}

function branchPickerHtml(listing) {
  const branches = listingBranches(listing);
  if (branches.length <= 1) return '';
  const defaultId = listingDefaultBranch(listing)?.id || branches[0]?.id;
  return `
    <div class="form-group">
      <label>Preferred branch</label>
      <select id="tmBranch">${branches.map((b) =>
    `<option value="${esc(b.id)}"${b.id === defaultId ? ' selected' : ''}>${esc(b.name)}${b.city ? ` · ${b.city}` : ''}</option>`,
  ).join('')}</select>
    </div>`;
}

function resolveInquiryBranchId(listing, rawState, role) {
  const picked = document.getElementById('tmBranch')?.value;
  if (picked) return picked;

  if (role === 'student') {
    const sid = getLinkedStudentId();
    const student = rawState?.students?.find((s) => s.id === sid);
    if (student?.branchId) return student.branchId;
  }

  if (role === 'parent') {
    const childId = document.getElementById('tmChild')?.value;
    const child = rawState?.students?.find((s) => s.id === childId);
    if (child?.branchId) return child.branchId;
  }

  return listingDefaultBranch(listing)?.id || null;
}

function guestInquiryFormHtml(listing) {
  return `
    <div class="panel">
      <div class="panel-header"><h3>Send inquiry</h3></div>
      <div class="panel-body">
        <p style="font-size:0.88rem;color:var(--text-muted);line-height:1.6;margin-bottom:14px">No sign-in needed. Tell <strong>${esc(listing.name)}</strong> what you are looking for — they will contact you to schedule a demo and complete enrollment.</p>
        <div class="form-grid">
          ${branchPickerHtml(listing)}
          <div class="form-group"><label>Your name</label><input id="tmName" placeholder="Parent or guardian name" autocomplete="name"></div>
          <div class="form-group"><label>Mobile</label><input id="tmPhone" type="tel" placeholder="10-digit mobile" autocomplete="tel"></div>
          <div class="form-group"><label>Email</label><input id="tmEmail" type="email" placeholder="you@email.com" autocomplete="email"></div>
          <div class="form-group"><label>Child name</label><input id="tmChildName" placeholder="Student name (optional)"></div>
          <div class="form-group"><label>Grade</label><input id="tmGrade" placeholder="8, 9, 10…"></div>
          <div class="form-group full"><label>Message</label><textarea id="tmMessage" rows="3" placeholder="Programs interested in, preferred timing…"></textarea></div>
          <div aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden"><label>Website <input id="tmWebsite" tabindex="-1" autocomplete="off"></label></div>
        </div>
        <button class="btn btn-primary" style="margin-top:12px" data-action="tuition-inquire" data-id="${esc(listing.id)}">Send inquiry</button>
        <p style="font-size:0.78rem;color:var(--text-muted);margin-top:12px">Already enrolled? <button type="button" class="btn btn-ghost btn-sm" data-action="tuition-login" data-portal="family" data-id="${esc(listing.id)}">Family sign in</button></p>
      </div>
    </div>`;
}

function inquiryBlockHtml(listing, rawState) {
  if (canSendTuitionInquiry()) {
    return `<div class="panel">
      <div class="panel-header"><h3>Send inquiry</h3></div>
      <div class="panel-body">
        ${inquiryFormHtml(listing, rawState)}
        <button class="btn btn-primary" style="margin-top:12px" data-action="tuition-inquire" data-id="${esc(listing.id)}">Send inquiry</button>
      </div>
    </div>`;
  }
  return guestInquiryFormHtml(listing);
}

/** Teaching details a free listing gave: languages, ages, slots and a sample class. */
function listingDetailsHtml(listing) {
  const safe = /^https:\/\//i.test(listing.sampleLink || '') ? listing.sampleLink : '';
  const rows = [
    listing.languages && `<strong>Languages:</strong> ${esc(listing.languages)}`,
    listing.ages && `<strong>Ages:</strong> ${esc(listing.ages)}`,
    listing.slots && `<strong>Free slots (India time):</strong> ${esc(listing.slots)}`,
    safe && `<a href="${esc(safe)}" target="_blank" rel="noopener noreferrer nofollow">Watch a sample class</a>`,
  ].filter(Boolean);
  return rows.length ? `<p style="font-size:0.84rem;margin-top:8px;line-height:1.7">${rows.join('<br>')}</p>` : '';
}

function centerDetailHtml(listing, rawState) {
  const subjects = listing.subjects.length
    ? listing.subjects.map((s) => `<span class="badge badge-gray" style="margin:0 6px 6px 0">${s}</span>`).join('')
    : '<span class="badge badge-gray">General programs</span>';
  const categories = renderCategoryBadges(listing.categories || []);

  const inquiryBlock = inquiryBlockHtml(listing, rawState);

  return `
    <div class="panel" style="margin-bottom:16px">
      <div class="panel-header">
        <h3>${esc(listing.name)}</h3>
        <span class="badge badge-green">${esc(listing.status || 'active')}</span>
      </div>
      <div class="panel-body">
        <p style="font-size:0.88rem;line-height:1.7">${esc(listing.tagline)}</p>
        <p style="font-size:0.84rem;margin-top:10px"><strong>${esc(listing.city || '—')}</strong> · ${esc(ratingText(listing))} · Joined ${esc(listing.createdAt || '—')}</p>
        ${listingDetailsHtml(listing)}
        ${listing.phone ? `<p style="font-size:0.84rem;margin-top:6px"><strong>Phone:</strong> ${esc(listing.phone)}</p>` : ''}
        ${categories ? `<div style="margin-top:12px">${categories}</div>` : ''}
        <div style="margin-top:12px"><strong style="font-size:0.82rem">Programs:</strong><br>${subjects}</div>
        ${listing.listingOnly ? '' : `<div class="stats-grid" style="margin-top:16px">
          <div class="stat-card"><div class="label">Batches</div><div class="value">${esc(listing.batches)}</div></div>
          <div class="stat-card"><div class="label">Teachers</div><div class="value">${esc(listing.teachers)}</div></div>
          <div class="stat-card"><div class="label">Students</div><div class="value">${esc(listing.students)}</div></div>
        </div>`}
      </div>
    </div>
    ${ourTutorsHtml(listing, rawState)}
    ${inquiryBlock}`;
}

// Tutors whose public profile the center has published.
function ourTutorsHtml(listing, rawState) {
  const tutors = listingTutors(listing, rawState);
  if (!tutors.length) return '';
  return `
    <div class="panel" style="margin-bottom:16px">
      <div class="panel-header"><h3>Our tutors</h3></div>
      <div class="panel-body"><div class="tutor-card-grid">${tutors.map(tutorCardHtml).join('')}</div></div>
    </div>`;
}

function bindDetailModalActions(listing, rawState, ctx) {
  const { closeModal, toast, onLoginRequest, showModal } = ctx;

  document.querySelectorAll('[data-action="open-tutor"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tutor = listingTutors(listing, rawState).find((t) => t.id === btn.dataset.id);
      if (!tutor) return;
      showModal({
        title: `${tutor.name} · ${listing.name}`,
        wide: true,
        body: tutorProfileHtml(tutor),
        footer: '<button type="button" class="btn btn-secondary" id="tutorBack">← Back to center</button>',
        onMount: () => {
          document.getElementById('tutorBack').onclick = () => openCenterModal(listing, rawState, ctx);
        },
      });
    });
  });

  document.querySelector('[data-action="tuition-inquire"]')?.addEventListener('click', () => {
    submitInquiry(listing, rawState, toast, closeModal);
  });

  document.querySelectorAll('[data-action="tuition-login"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeModal?.();
      onLoginRequest?.(btn.dataset.portal, btn.dataset.id || listing.id);
    });
  });
}

function openCenterModal(listing, rawState, ctx) {
  const { showModal, closeModal } = ctx;
  if (!listing || !showModal) return;
  showModal({
    title: listing.name,
    body: centerDetailHtml(listing, rawState),
    footer: '<button class="btn btn-secondary" data-modal-cancel>Close</button>',
    wide: true,
    onMount: () => bindDetailModalActions(listing, rawState, ctx),
  });
}

export function bindTuitionMarketplaceEvents(ctx) {
  const { showModal, closeModal, toast, rawState, onLoginRequest } = ctx;
  const modalCtx = { showModal, closeModal, toast, rawState, onLoginRequest };
  let displayCount = TUITION_PAGE_SIZE;

  const bindViewButtons = () => {
    const listings = getListedCenters(rawState);
    document.querySelectorAll('[data-action="tuition-view"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const listing = listings.find((l) => l.id === btn.dataset.id);
        openCenterModal(listing, rawState, modalCtx);
      });
    });
  };

  // "Teaches abroad" filter for families outside India: ?abroad=1 or the home page button.
  let abroadOnly = new URLSearchParams(window.location.search).get('abroad') === '1';

  const refreshGrid = ({ resetPage = false } = {}) => {
    const grid = document.getElementById('tuitionGrid');
    const pager = document.getElementById('tuitionPager');
    if (!grid) return;

    const filters = getFilterValues();
    if (resetPage) displayCount = TUITION_PAGE_SIZE;

    const all = sortListings(getListedCenters(rawState), rawState);
    const filtered = filterListings(all, filters).filter((l) => !abroadOnly || l.teachesAbroad);
    const visible = filtered.slice(0, displayCount);
    const filtering = hasActiveFilters(filters);

    const abroadNote = abroadOnly
      ? '<p class="tuition-abroad-note">Showing teachers who teach students abroad online. <button type="button" class="btn btn-ghost btn-sm" data-action="tuition-abroad-clear">Show all teachers</button></p>'
      : '';
    const empty = abroadOnly
      ? '<p class="empty-state">Teachers who teach abroad are joining now. Check back soon, or show all teachers.</p>'
      : '<p class="empty-state">No centers match your search. Try another category, city, or program.</p>';
    grid.innerHTML = abroadNote + (visible.length ? visible.map((l) => tuitionCard(l, rawState)).join('') : empty);
    grid.querySelector('[data-action="tuition-abroad-clear"]')?.addEventListener('click', () => {
      abroadOnly = false;
      refreshGrid({ resetPage: true });
    });

    if (pager) {
      pager.innerHTML = pagerHtml({
        shown: visible.length,
        total: filtered.length,
        filtering,
      });
      pager.querySelector('[data-action="tuition-load-more"]')?.addEventListener('click', () => {
        displayCount += TUITION_PAGE_STEP;
        refreshGrid({ resetPage: false });
      });
    }

    bindViewButtons();
  };

  refreshGrid({ resetPage: true });

  document.querySelectorAll('[data-abroad-filter]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      abroadOnly = true;
      refreshGrid({ resetPage: true });
      document.getElementById('tuitions')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  // A shared link (?centre=<slug>) opens that center's details straight away.
  const wanted = new URLSearchParams(window.location.search).get('centre');
  if (wanted) {
    const hit = getListedCenters(rawState).find((l) => l.slug === wanted || l.id === wanted);
    if (hit) {
      document.getElementById('tuitions')?.scrollIntoView({ block: 'start' });
      openCenterModal(hit, rawState, modalCtx);
    }
  }

  const search = document.getElementById('tuitionSearch');
  const cityFilter = document.getElementById('tuitionCityFilter');
  const subjectFilter = document.getElementById('tuitionSubjectFilter');

  const onFilterChange = () => refreshGrid({ resetPage: true });

  document.getElementById('tuitionCategoryFilters')?.querySelectorAll('.tuition-cat-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const current = document.querySelector('.tuition-cat-chip.active')?.dataset.category || '';
      const next = current === btn.dataset.category && btn.dataset.category ? '' : btn.dataset.category;
      syncCategoryChips(next);
      refreshGrid({ resetPage: true });
    });
  });

  if (search && !search.dataset.bound) {
    search.dataset.bound = '1';
    search.addEventListener('input', onFilterChange);
  }
  if (cityFilter && !cityFilter.dataset.bound) {
    cityFilter.dataset.bound = '1';
    cityFilter.addEventListener('change', onFilterChange);
  }
  if (subjectFilter && !subjectFilter.dataset.bound) {
    subjectFilter.dataset.bound = '1';
    subjectFilter.addEventListener('change', onFilterChange);
  }

  const openId = sessionStorage.getItem(TUITION_OPEN_KEY);
  if (openId) {
    sessionStorage.removeItem(TUITION_OPEN_KEY);
    const listing = getListedCenters(rawState).find((l) => l.id === openId);
    if (listing) openCenterModal(listing, rawState, modalCtx);
  }
}

async function submitInquiry(listing, rawState, toast, closeModal) {
  const role = getEffectiveRole();
  const name = document.getElementById('tmName')?.value?.trim();
  const email = document.getElementById('tmEmail')?.value?.trim() || '';
  const phone = document.getElementById('tmPhone')?.value?.trim() || '';
  const message = document.getElementById('tmMessage')?.value?.trim() || '';
  const branchId = resolveInquiryBranchId(listing, rawState, role);

  if (!name) {
    toast('Name is required', 'error');
    return;
  }

  if (!canSendTuitionInquiry() && !phone && !email) {
    toast('Please enter a mobile number or email so the center can reach you', 'error');
    return;
  }

  let grade = '';
  let notes = message;
  let source = 'Guest Marketplace';
  let leadName = name;

  if (role === 'parent') {
    const childId = document.getElementById('tmChild')?.value;
    const child = rawState?.students?.find((s) => s.id === childId);
    grade = child?.grade || document.getElementById('tmGrade')?.value?.trim() || '';
    source = 'Parent Marketplace';
    notes = child
      ? `Child: ${child.name}. ${message}`.trim()
      : message;
  } else if (role === 'student') {
    grade = document.getElementById('tmGrade')?.value?.trim() || '';
    source = 'Student Marketplace';
  } else {
    const childName = document.getElementById('tmChildName')?.value?.trim();
    grade = document.getElementById('tmGrade')?.value?.trim() || '';
    if (childName) {
      leadName = childName;
      notes = [`Parent: ${name}`, childName ? `Child: ${childName}` : '', message].filter(Boolean).join('. ');
    } else {
      notes = message;
    }
  }

  if (isDatabaseMode()) {
    // The server stores the inquiry and creates the lead in that center's CRM.
    const childName = role === 'parent' || role === 'student' ? '' : document.getElementById('tmChildName')?.value?.trim() || '';
    const res = await apiFetch(`/api/public/centers/${encodeURIComponent(listing.id)}/inquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        phone,
        email,
        childName,
        grade,
        message: role === 'parent' ? notes : message,
        branchId: branchId || '',
        source,
        website: document.getElementById('tmWebsite')?.value || '',
      }),
    }).catch(() => null);
    if (!res?.ok) {
      const body = await res?.json().catch(() => ({}));
      const msg = res?.status === 429
        ? 'Too many inquiries. Please wait a minute and try again.'
        : body?.error === 'phone_or_email_required'
          ? 'Please enter a mobile number or email so the center can reach you'
          : 'Could not send your inquiry. Please try again.';
      toast(msg, 'error');
      return;
    }
    closeModal?.();
    toast(`Inquiry sent to ${listing.name}. The center will contact you soon.`, 'success');
    return;
  }

  saveLead({
    centerId: listing.id,
    branchId,
    name: leadName,
    email,
    grade,
    phone,
    parentName: canSendTuitionInquiry() && role === 'parent' ? name : (role === 'student' ? undefined : name),
    course: listing.subjects.slice(0, 3).join(', '),
    source,
    stage: 'inquiry',
    notes,
    activities: [{
      id: `act_${Date.now()}`,
      type: 'inquiry',
      note: `Submitted via Tuition Marketplace (${source})`,
      at: new Date().toISOString(),
    }],
  });

  closeModal?.();
  toast(`Inquiry sent to ${listing.name}. The center will contact you soon.`, 'success');
}
