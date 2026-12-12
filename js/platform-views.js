import { esc, safeUrl } from './html.js';
import { joinButtonHtml, sessionJoinLink, cleanMeetingLink, applyBatchMeetingLink } from './meeting-rules.js';
import { apiFetch } from './api-client.js';
import { getCenters, getTeachers, getStudents, getBatches, getLeads, updateCenterSubscription, platformCenterAccount } from './store.js';
import { closureInfo, confirmsName, RETENTION_DAYS } from './center-closure.js';
import { downloadCenterExport } from './data-export.js';
import {
  getSubscription,
  subscriptionStatus,
  nextPaidUntil,
  formatDay,
  formatRupees,
  todayIso,
  PLANS,
  PLAN_LABELS,
  PAYMENT_METHODS,
  STUDENTS_PER_BRANCH,
} from './subscription.js';
import { getSession, platformViewCenter, platformExitCenterView, setCenterStatus, isPlatformOwner } from './auth.js';
import { PLATFORM_LAYERS } from './intelligence.js';
import { getUpcomingSessions, formatTime, sessionNotesHtml } from './scheduler.js';

export const platformPageMeta = {
  platformDashboard: { title: 'Platform Dashboard', subtitle: 'Tutorsala operator — all tuition centers' },
  platformInboundLeads: { title: 'Demo requests', subtitle: 'Inbound leads from start-page and Meta ads' },
  platformSchools: { title: 'Schools (CBSE)', subtitle: 'Talk to school principals, one WhatsApp at a time' },
  platformCenters: { title: 'All Centers', subtitle: 'Registered tuition centers on Tutorsala' },
  platformCenterDetail: { title: 'Center detail', subtitle: 'Inspect and manage a center' },
  platformRoadmap: { title: 'Product Roadmap', subtitle: 'Capabilities included in every tuition center' },
};

function centerStats(centerId) {
  const inCenter = (items) => (items || []).filter((i) => i.centerId === centerId);
  const batches = inCenter(getBatches().concat([])); // getBatches scoped - need raw
  return null;
}

function rawByCenter(arr, centerId) {
  return (arr || []).filter((x) => x.centerId === centerId);
}

export function getCenterOpsStats(centerId, rawState) {
  // Server mode: the platform owner gets counts per center instead of every center's records.
  const counted = rawState.centerStats?.[centerId];
  if (rawState.centerStats) {
    return {
      teachers: counted?.teachers || 0,
      students: counted?.students || 0,
      batches: counted?.batches || 0,
      leads: counted?.leads || 0,
    };
  }
  return {
    teachers: rawByCenter(rawState.teachers, centerId).length,
    students: rawByCenter(rawState.students, centerId).length,
    batches: rawByCenter(rawState.batches, centerId).length,
    leads: rawByCenter(rawState.leads, centerId).filter((l) => l.stage !== 'converted').length,
  };
}

export function renderPlatformDashboard(rawState) {
  const centers = getCenters();
  const active = centers.filter((c) => c.status !== 'suspended' && c.status !== 'closed').length;
  const sumStats = (key) => Object.values(rawState.centerStats || {}).reduce((n, st) => n + (st[key] || 0), 0);
  const totalTeachers = rawState.centerStats ? sumStats('teachers') : (rawState.teachers || []).length;
  const totalStudents = rawState.centerStats ? sumStats('students') : (rawState.students || []).length;
  return `
    <div class="vision-banner"><h3>Platform owner</h3><p>You see every tuition center on Tutorsala — onboard, support, and monitor usage.</p></div>
    <div class="stats-grid">
      <div class="stat-card"><div class="label">Centers</div><div class="value">${esc(centers.length)}</div></div>
      <div class="stat-card"><div class="label">Active</div><div class="value">${active}</div></div>
      <div class="stat-card"><div class="label">Teachers (all)</div><div class="value">${totalTeachers}</div></div>
      <div class="stat-card"><div class="label">Students (all)</div><div class="value">${totalStudents}</div></div>
    </div>
    <div class="panel" style="margin-top:20px" id="platformInboundPanel">
      <div class="panel-header">
        <h3>Demo requests</h3>
        <button class="btn btn-sm btn-secondary" data-action="go-platformInboundLeads">View all</button>
      </div>
      <div class="panel-body" id="platformInboundPanelBody"><p class="empty-state">Loading inbound leads…</p></div>
    </div>
    <div class="panel" style="margin-top:20px"><div class="panel-header"><h3>Recent centers</h3><button class="btn btn-sm btn-secondary" data-action="go-platformCenters">View all</button></div>
    <div class="panel-body">${centers.slice(0, 5).map((c) => {
      const st = getCenterOpsStats(c.id, rawState);
      return `<div class="session-row"><div class="session-info"><h4>${esc(c.name)}</h4><p>${esc(c.city || '—')} · ${esc(st.teachers)} teachers · ${esc(st.students)} students · ${statusBadge(c)}</p></div>
      <button class="btn btn-sm btn-primary" data-action="open-center" data-id="${esc(c.id)}">Open</button></div>`;
    }).join('')}</div></div>`;
}

function inboundStageOptions(selected) {
  const stages = [
    ['inquiry', 'Inquiry'],
    ['contacted', 'Contacted'],
    ['demo', 'Demo scheduled'],
    ['pilot', 'Pilot'],
    ['won', 'Won'],
    ['lost', 'Lost'],
  ];
  return stages.map(([id, label]) => `<option value="${id}"${selected === id ? ' selected' : ''}>${label}</option>`).join('');
}

/** WhatsApp number in wa.me form: digits only, India (91) added to a 10-digit number. */
export function waNumber(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  if (d.length === 10) return `91${d}`;
  if (d.length === 11 && d.startsWith('0')) return `91${d.slice(1)}`;
  return d.length >= 11 ? d : '';
}

/** The message to the lead: a listing gets its page link once approved; a demo request a follow-up. */
export function leadWhatsAppText(lead, origin) {
  if (lead.kind !== 'listing') {
    return `Hi ${lead.firstName}, following up on your Tutor Śālā demo request for ${lead.centerName}.`;
  }
  if (lead.listedSlug) {
    return `Hi ${lead.firstName}, ${lead.centerName} is now listed on Tutor Śālā. Your page: ${origin}/c/${encodeURIComponent(lead.listedSlug)} Share it with parents on WhatsApp and Instagram.`;
  }
  return `Hi ${lead.firstName}, thanks for listing ${lead.centerName} on Tutor Śālā. We're checking your details and will send your page link here shortly.`;
}

// WhatsApp button that messages the teacher or centre (their number, not ours).
function leadWhatsAppHtml(lead) {
  const num = waNumber(lead.phone);
  if (!num) return '<small class="meta">No valid WhatsApp number</small>';
  const text = leadWhatsAppText(lead, window.location.origin);
  return `<a class="btn btn-sm btn-secondary" href="https://wa.me/${num}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>`;
}

// Listing rows: an Approve button until published, then the centre's public link.
function listingActionHtml(lead) {
  if (lead.kind !== 'listing') return '';
  if (lead.listedSlug) {
    const url = `${window.location.origin}/c/${encodeURIComponent(lead.listedSlug)}`;
    return `<span class="badge badge-green">Listed</span> <a href="${esc(url)}" target="_blank" rel="noopener">View page</a><br>`;
  }
  return `<button type="button" class="btn btn-sm btn-primary" data-approve-listing="${esc(lead.id)}">Approve listing</button><br>`;
}

// Parent trial requests for listing-only centres: forward each to the teacher on WhatsApp.
function renderListingInquiries(items) {
  if (!items.length) return '';
  return `<h3 style="margin:0 0 10px">Trial requests for listed centres</h3>
    <div class="table-wrap" style="margin-bottom:20px"><table>
    <thead><tr><th>When</th><th>Centre</th><th>Parent</th><th>Message</th><th></th></tr></thead>
    <tbody>${items.map((q) => {
      const text = `Hi ${q.teacherFirstName || ''}, a parent asked about classes at ${q.centerName} through Tutor Śālā.\n`
        + `Parent: ${q.parentName}${q.childName ? ` (child: ${q.childName})` : ''}\n`
        + `${q.parentPhone ? `Phone: ${q.parentPhone}\n` : ''}${q.parentEmail ? `Email: ${q.parentEmail}\n` : ''}${q.message ? `Message: ${q.message}` : ''}`;
      const num = waNumber(q.teacherPhone);
      const forward = num ? `https://wa.me/${num}?text=${encodeURIComponent(text)}` : '';
      return `<tr>
        <td><small>${esc((q.createdAt || '').slice(0, 10))}</small></td>
        <td>${esc(q.centerName)}</td>
        <td><strong>${esc(q.parentName || '')}</strong>${q.childName ? `<br><small>Child: ${esc(q.childName)}</small>` : ''}<br><small>${esc(q.parentPhone || q.parentEmail || '')}</small></td>
        <td style="max-width:260px;white-space:pre-wrap">${esc(q.message || '—')}</td>
        <td>${forward ? `<a class="btn btn-sm btn-primary" href="${esc(forward)}" target="_blank" rel="noopener noreferrer">Forward to teacher</a>` : ''}</td>
      </tr>`;
    }).join('')}</tbody></table></div>`;
}

// A free-listing row shows what the centre teaches instead of a demo pain point.
function listingSummary(lead) {
  return [lead.subjects, lead.mode, lead.languages, lead.slots && `Slots: ${lead.slots}`, lead.fee && `Fee: ${lead.fee}`, lead.teachesAbroad && 'Teaches abroad', lead.sampleLink]
    .filter(Boolean)
    .join(' · ');
}

function renderInboundLeadRows(leads) {
  if (!leads.length) {
    return '<p class="empty-state">No demo requests yet. Share <code>start-page.html</code> in Meta ads or from the website.</p>';
  }
  return `<div class="table-wrap"><table>
    <thead><tr><th>When</th><th>Contact</th><th>Center</th><th>Students</th><th>What breaks every month</th><th>Source</th><th>Stage</th><th></th></tr></thead>
    <tbody>${leads.map((lead) => `
      <tr data-inbound-id="${esc(lead.id)}">
        <td><small>${(lead.createdAt || '').slice(0, 10)}</small></td>
        <td><strong>${esc(lead.name)}</strong><br><small>${esc(lead.phone)}<br>${esc(lead.email)}</small></td>
        <td>${esc(lead.centerName)}<br><small>${esc(lead.city)}</small></td>
        <td>${esc(lead.kind === 'listing' ? lead.ages || '—' : lead.students || '—')}</td>
        <td style="max-width:260px;white-space:pre-wrap">${esc(lead.kind === 'listing' ? listingSummary(lead) : lead.pain || '—')}</td>
        <td><span class="badge ${lead.kind === 'listing' ? 'badge-green' : 'badge-gray'}">${esc(lead.kind === 'listing' ? 'Free listing' : lead.source || 'Start Page')}</span></td>
        <td><select class="inbound-stage-select" data-inbound-stage="${esc(lead.id)}">${inboundStageOptions(lead.stage)}</select></td>
        <td>${listingActionHtml(lead)}${leadWhatsAppHtml(lead)}</td>
      </tr>`).join('')}
    </tbody></table></div>`;
}

function renderInboundLeadCards(leads) {
  if (!leads.length) {
    return '<p class="empty-state">No demo requests yet.</p>';
  }
  return leads.slice(0, 5).map((lead) => `
    <div class="session-row">
      <div class="session-info">
        <h4>${esc(lead.centerName)} · ${esc(lead.city)}</h4>
        <p>${esc(lead.name)} · ${esc(lead.phone)} · ${esc(lead.students)} students · <span class="badge badge-gray">${esc(lead.source || 'Start Page')}</span></p>
        ${lead.pain ? `<p style="font-size:0.85rem;color:var(--text-muted)">“${esc(lead.pain.length > 140 ? `${lead.pain.slice(0, 140)}…` : lead.pain)}”</p>` : ''}
      </div>
      <span class="badge badge-orange">${esc(lead.stage || 'inquiry')}</span>
    </div>`).join('');
}

export function renderPlatformInboundLeads() {
  return `
    <div class="vision-banner"><h3>Demo request pipeline</h3><p>Leads captured from <code>start-page.html</code> — Meta ads and website CTAs. Updates sync from the server.</p></div>
    <div class="panel"><div class="panel-body" id="platformInboundFullBody"><p class="empty-state">Loading inbound leads…</p></div></div>`;
}

async function fetchInboundLeads() {
  const res = await apiFetch('/api/leads');
  if (res.status === 401 || res.status === 403) {
    throw new Error('Sign in as platform owner to view demo requests.');
  }
  if (res.status === 503) {
    throw new Error('Demo requests are stored in the database, which this browser-only demo does not use.');
  }
  if (!res.ok) throw new Error(`Could not load leads (${res.status})`);
  const payload = await res.json();
  return { leads: payload.leads || [], listingInquiries: payload.listingInquiries || [] };
}

export async function hydrateInboundLeadsPanels({ toast, navigate, full = false } = {}) {
  const bodyId = full ? 'platformInboundFullBody' : 'platformInboundPanelBody';
  const body = document.getElementById(bodyId);
  if (!body) return;

  try {
    const { leads, listingInquiries } = await fetchInboundLeads();
    body.innerHTML = full
      ? renderListingInquiries(listingInquiries) + renderInboundLeadRows(leads)
      : renderInboundLeadCards(leads);
    if (full) {
      bindInboundStageHandlers({ toast });
      bindApproveListing({ toast, navigate });
    }
  } catch (err) {
    body.innerHTML = `<p class="empty-state">${esc(err.message)}</p>`;
    if (full && err.message.includes('platform owner')) {
      body.innerHTML += '<p class="empty-state">Local dev: log in as <code>owner@tutorsala.app</code> or disable JWT auth.</p>';
    }
  }
}

function bindApproveListing({ toast, navigate }) {
  document.querySelectorAll('[data-approve-listing]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const res = await apiFetch(`/api/leads/${encodeURIComponent(btn.dataset.approveListing)}/approve-listing`, {
          method: 'POST',
          credentials: 'include',
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok && body.error !== 'already_listed') throw new Error(body.error || 'approve_failed');
        toast?.('Listing published in Browse tuitions', 'success');
        hydrateInboundLeadsPanels({ toast, navigate, full: true });
      } catch {
        btn.disabled = false;
        toast?.('Could not publish the listing', 'error');
      }
    });
  });
}

function bindInboundStageHandlers({ toast }) {
  document.querySelectorAll('[data-inbound-stage]').forEach((select) => {
    select.addEventListener('change', async (e) => {
      const id = e.target.dataset.inboundStage;
      const stage = e.target.value;
      try {
        const res = await apiFetch('/api/leads', {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, stage }),
        });
        if (!res.ok) throw new Error('update_failed');
        toast?.('Lead stage updated', 'success');
      } catch {
        toast?.('Could not update stage', 'error');
      }
    });
  });
}

export function renderPlatformCenters(rawState) {
  const centers = getCenters();
  return `
    <div class="toolbar"><input id="centerSearch" placeholder="Search centers…" style="flex:1;max-width:280px"></div>
    <div class="panel"><div class="panel-body table-wrap">
      <table><thead><tr><th>Center</th><th>City</th><th>Plan</th><th>Subscription</th><th>Teachers</th><th>Students / limit</th><th>Leads</th><th>Status</th><th></th></tr></thead>
      <tbody id="centersTableBody">${centersTableRows(centers, rawState)}</tbody></table>
    </div></div>`;
}

function centersTableRows(centers, rawState) {
  return centers.map((c) => {
    const st = getCenterOpsStats(c.id, rawState);
    const sub = getSubscription(c);
    return `<tr data-center-row="${esc(c.name.toLowerCase())}">
      <td><strong>${esc(c.name)}</strong><br><small>${esc(c.slug || '')}</small></td>
      <td>${esc(c.city || '—')}</td>
      <td>${c.listingOnly ? 'Free listing' : esc(PLAN_LABELS[sub.plan])}</td>
      <td>${c.listingOnly ? '<span class="badge badge-gray">No account</span>' : subscriptionChip(c)}</td>
      <td>${esc(st.teachers)}</td>
      <td>${studentsUsedHtml(st.students, sub.studentLimit)}</td>
      <td>${esc(st.leads)}</td>
      <td>${statusBadge(c)}</td>
      <td><button class="btn btn-sm btn-primary" data-action="open-center" data-id="${esc(c.id)}">Open</button></td>
    </tr>`;
  }).join('');
}

const STATUS_BADGE = { suspended: 'badge-red', closed: 'badge-orange' };
function statusBadge(center) {
  const status = center.status || 'active';
  return `<span class="badge ${STATUS_BADGE[status] || 'badge-green'}">${esc(status)}</span>`;
}

// Close / reopen / delete a center's account, and download its data.
function renderAccountPanel(center) {
  const info = closureInfo(center);
  const id = esc(center.id);
  const download = `<button class="btn btn-secondary" data-action="export-center" data-id="${id}">Download all data (.zip)</button>`;
  if (!info.closed) {
    return `
    <div class="panel" style="margin-top:20px" id="accountPanel">
      <div class="panel-header"><h3>Account</h3>${statusBadge(center)}</div>
      <div class="panel-body">
        <p style="font-size:0.88rem;line-height:1.7">Closing the account stops teachers and families from signing in and hides the center from the marketplace.
          The admin can still sign in, but only to download the data. Everything is deleted ${esc(RETENTION_DAYS)} days later. You can reopen it until then.</p>
        <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap">
          ${download}
          <button class="btn btn-danger" data-action="close-account" data-id="${id}">Close account</button>
        </div>
      </div>
    </div>`;
  }
  return `
    <div class="panel" style="margin-top:20px" id="accountPanel">
      <div class="panel-header"><h3>Account</h3>${statusBadge(center)}</div>
      <div class="panel-body">
        <p style="font-size:0.88rem;line-height:1.7"><strong>Closed on:</strong> ${esc(formatDay(info.closedAt))} ·
          <strong>Data deleted after:</strong> ${esc(formatDay(info.deleteAfter))}</p>
        <p style="font-size:0.85rem;color:var(--text-muted)">${info.canPurge
    ? 'The 90 days are over. The daily clean-up deletes this center automatically, or you can delete it now.'
    : 'Teachers and families cannot sign in. The admin can only download the data.'}</p>
        <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap">
          ${download}
          ${info.canReopen ? `<button class="btn btn-primary" data-action="reopen-account" data-id="${id}">Reopen account</button>` : ''}
          ${info.canPurge ? `<button class="btn btn-danger" data-action="purge-account" data-id="${id}">Delete permanently now</button>` : ''}
        </div>
      </div>
    </div>`;
}

function showTypeNameModal(center, { title, intro, confirmLabel, onConfirm }, { showModal, closeModal, toast }) {
  showModal({
    title,
    body: `${intro}
      <div class="form-group" style="margin-top:12px"><label for="confirmCenterName">Type <strong>${esc(center.name)}</strong> to confirm</label>
        <input id="confirmCenterName" autocomplete="off"></div>`,
    footer: `<button class="btn btn-secondary" data-modal-cancel>Cancel</button><button class="btn btn-danger" id="confirmCenterBtn" disabled>${esc(confirmLabel)}</button>`,
    onMount: () => {
      const input = document.getElementById('confirmCenterName');
      const btn = document.getElementById('confirmCenterBtn');
      input.addEventListener('input', () => { btn.disabled = !confirmsName(input.value, center.name); });
      btn.onclick = async () => {
        btn.disabled = true;
        const result = await onConfirm(input.value);
        if (result.error) {
          btn.disabled = false;
          return toast(result.error, 'error');
        }
        closeModal();
      };
      input.focus();
    },
  });
}

const TONE_BADGE = { green: 'badge-green', orange: 'badge-orange', red: 'badge-red', gray: 'badge-gray' };

function subscriptionChip(center) {
  const st = subscriptionStatus(center);
  return `<span class="badge ${TONE_BADGE[st.tone] || 'badge-gray'}">${esc(st.label)}</span>`;
}

function studentsUsedHtml(used, limit) {
  const full = used >= limit;
  return `<span${full ? ' style="color:var(--danger);font-weight:600"' : ''}>${esc(used)} / ${esc(limit)}</span>`;
}

// Starter ₹18,000/year (launch price) + ₹12,000 per extra branch. Only pre-fills the payment form.
function suggestedAmount(sub) {
  return 18000 + 12000 * sub.extraBranches;
}

function renderSubscriptionPanel(center, st) {
  const sub = getSubscription(center);
  const status = subscriptionStatus(center);
  const payments = [...sub.payments].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const id = esc(center.id);
  return `
    <div class="panel" style="margin-top:20px" id="subscriptionPanel">
      <div class="panel-header"><h3>Subscription</h3>${subscriptionChip(center)}</div>
      <div class="panel-body">
        <p style="font-size:0.88rem;line-height:1.7">
          <strong>Plan:</strong> ${esc(PLAN_LABELS[sub.plan])} ·
          <strong>Pilot ends:</strong> ${esc(formatDay(sub.pilotEndsAt))} ·
          <strong>Paid until:</strong> ${esc(sub.paidUntil ? formatDay(sub.paidUntil) : 'Not paid yet')} ·
          <strong>Active students:</strong> ${studentsUsedHtml(st.students, sub.studentLimit)} ·
          <strong>Extra branches:</strong> ${esc(sub.extraBranches)}
        </p>
        ${status.kind === 'demo' ? '<p style="font-size:0.85rem;color:var(--text-muted)">Demo center: its admin sees no reminders until you save a plan here.</p>' : ''}
        <div class="form-grid" style="margin-top:12px">
          <div class="form-group"><label for="subPlan">Plan</label>
            <select id="subPlan">${PLANS.map((p) => `<option value="${p}"${sub.plan === p ? ' selected' : ''}>${esc(PLAN_LABELS[p])}</option>`).join('')}</select></div>
          <div class="form-group"><label for="subPilotEnds">Pilot ends on</label>
            <input type="date" id="subPilotEnds" value="${esc(sub.pilotEndsAt || '')}"></div>
          <div class="form-group"><label for="subPaidUntil">Paid until</label>
            <input type="date" id="subPaidUntil" value="${esc(sub.paidUntil || '')}"></div>
          <div class="form-group"><label for="subExtraBranches">Extra branches allowed</label>
            <input type="number" id="subExtraBranches" min="0" max="500" step="1" value="${esc(sub.extraBranches)}"></div>
          <div class="form-group"><label for="subStudentLimit">Active student limit</label>
            <input type="number" id="subStudentLimit" min="1" step="1" value="${esc(sub.studentLimitOverride ?? '')}" placeholder="Default: ${esc(STUDENTS_PER_BRANCH)} per branch (${esc(STUDENTS_PER_BRANCH * (1 + sub.extraBranches))})"></div>
        </div>
        <div style="margin-top:12px;display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn btn-primary" data-action="save-subscription" data-id="${id}">Save plan</button>
          <button class="btn btn-secondary" data-action="record-payment" data-id="${id}">Record a payment</button>
        </div>
        <h4 style="margin-top:20px">Payments</h4>
        ${payments.length ? `<div class="table-wrap"><table class="data-table">
          <thead><tr><th>Date</th><th>Amount</th><th>Method</th><th>Reference</th><th>Note</th></tr></thead>
          <tbody>${payments.map((p) => `<tr>
            <td>${esc(formatDay(p.date))}</td>
            <td>${esc(formatRupees(p.amount))}</td>
            <td>${esc(p.method || '—')}</td>
            <td>${esc(p.reference || '—')}</td>
            <td>${esc(p.note || '')}</td>
          </tr>`).join('')}</tbody></table></div>` : '<p class="empty-state">No payments recorded yet.</p>'}
      </div>
    </div>`;
}

function readSubscriptionForm() {
  const val = (elId) => document.getElementById(elId)?.value.trim() ?? '';
  const update = {
    plan: val('subPlan'),
    extraBranches: Number(val('subExtraBranches') || 0),
    studentLimit: val('subStudentLimit') === '' ? null : Number(val('subStudentLimit')),
    paidUntil: val('subPaidUntil') || null,
  };
  if (val('subPilotEnds')) update.pilotEndsAt = val('subPilotEnds');
  if (!Number.isInteger(update.extraBranches) || update.extraBranches < 0) return { error: 'Extra branches must be a whole number' };
  if (update.studentLimit !== null && (!Number.isInteger(update.studentLimit) || update.studentLimit < 1)) {
    return { error: 'Student limit must be a whole number, or leave it blank' };
  }
  return { update };
}

function showRecordPaymentModal(center, { showModal, closeModal, toast, refresh }) {
  const sub = getSubscription(center);
  const today = todayIso();
  showModal({
    title: `Record a payment — ${center.name}`,
    body: `<div class="form-grid">
      <div class="form-group"><label for="payDate">Payment date</label><input type="date" id="payDate" value="${esc(today)}"></div>
      <div class="form-group"><label for="payAmount">Amount (₹)</label><input type="number" id="payAmount" min="1" step="1" value="${esc(suggestedAmount(sub))}"></div>
      <div class="form-group"><label for="payMethod">Paid by</label>
        <select id="payMethod">${PAYMENT_METHODS.map((m) => `<option value="${esc(m)}">${esc(m === 'cash' ? 'Cash' : m)}</option>`).join('')}</select></div>
      <div class="form-group"><label for="payReference">Reference (UTR / transaction id)</label><input id="payReference" maxlength="120"></div>
      <div class="form-group"><label for="payPaidUntil">Paid until</label><input type="date" id="payPaidUntil" value="${esc(nextPaidUntil(center, today))}"></div>
      <div class="form-group full"><label for="payNote">Note (only you see this)</label><textarea id="payNote" maxlength="500"></textarea></div>
    </div>
    <p style="font-size:0.82rem;color:var(--text-muted)">Paid until moves one year on by default. Change it if this payment covers a different period.${sub.plan === 'pilot' ? ' The center moves from the free pilot to the Starter plan.' : ''}</p>`,
    footer: '<button class="btn btn-secondary" data-modal-cancel>Cancel</button><button class="btn btn-primary" id="savePaymentBtn">Save payment</button>',
    onMount: () => {
      const dateEl = document.getElementById('payDate');
      const untilEl = document.getElementById('payPaidUntil');
      let untilEdited = false;
      untilEl.addEventListener('input', () => { untilEdited = true; });
      dateEl.addEventListener('change', () => {
        if (!untilEdited && dateEl.value) untilEl.value = nextPaidUntil(center, dateEl.value);
      });
      const btn = document.getElementById('savePaymentBtn');
      btn.onclick = async () => {
        const amount = Number(document.getElementById('payAmount').value);
        if (!dateEl.value) return toast('Enter the payment date', 'error');
        if (!(amount > 0)) return toast('Enter the amount paid', 'error');
        if (!untilEl.value) return toast('Enter the paid-until date', 'error');
        btn.disabled = true;
        const result = await updateCenterSubscription(center.id, {
          payment: {
            date: dateEl.value,
            amount,
            method: document.getElementById('payMethod').value,
            reference: document.getElementById('payReference').value.trim(),
            note: document.getElementById('payNote').value.trim(),
          },
          paidUntil: untilEl.value,
        });
        btn.disabled = false;
        if (result.error) return toast(result.error, 'error');
        closeModal();
        toast(`Payment of ${formatRupees(amount)} recorded`, 'success');
        refresh();
      };
    },
  });
}

export function renderPlatformCenterDetail(centerId, rawState) {
  const center = getCenters().find((c) => c.id === centerId);
  if (!center) return '<p class="empty-state">Center not found</p>';
  const st = getCenterOpsStats(centerId, rawState);
  const session = getSession();
  const viewing = session?.viewCenterId === centerId;
  return `
    <div class="toolbar">
      <button class="btn btn-secondary" data-action="go-platformCenters">← All centers</button>
      ${viewing ? `<button class="btn btn-primary" data-action="enter-center-app">Enter center workspace</button>` : `<button class="btn btn-primary" data-action="support-view" data-id="${esc(center.id)}">Support view</button>`}
    </div>
    <div class="panel"><div class="panel-header"><h3>${esc(center.name)}</h3><span class="badge badge-gray">${esc(PLAN_LABELS[getSubscription(center).plan])}</span></div>
    <div class="panel-body">
      <p style="font-size:0.88rem;line-height:1.7"><strong>City:</strong> ${esc(center.city || '—')} · <strong>Phone:</strong> ${esc(center.phone || '—')} · <strong>Owner email:</strong> ${esc(center.ownerEmail || '—')} · <strong>Joined:</strong> ${esc(center.createdAt || '—')}</p>
      <div class="stats-grid" style="margin-top:16px">
        <div class="stat-card"><div class="label">Teachers</div><div class="value">${esc(st.teachers)}</div></div>
        <div class="stat-card"><div class="label">Students</div><div class="value">${esc(st.students)}</div></div>
        <div class="stat-card"><div class="label">Batches</div><div class="value">${esc(st.batches)}</div></div>
        <div class="stat-card"><div class="label">Active leads</div><div class="value">${esc(st.leads)}</div></div>
      </div>
      <div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap">
        ${center.status === 'closed' ? ''
    : center.status === 'suspended'
      ? `<button class="btn btn-secondary" data-action="activate-center" data-id="${esc(center.id)}">Reactivate center</button>`
      : `<button class="btn btn-danger" data-action="suspend-center" data-id="${esc(center.id)}">Suspend center</button>`}
      </div>
    </div></div>
    ${renderAccountPanel(center)}
    ${renderSubscriptionPanel(center, st)}`;
}

export function renderPlatformRoadmap() {
  return `
    <div class="vision-banner"><h3>Tutorsala product roadmap</h3><p>What each tuition center gets on the platform.</p></div>
    <div class="layer-grid">
      ${PLATFORM_LAYERS.map((layer) => `
        <div class="batch-card">
          <div class="meta">${esc(layer.name)} · ${esc(layer.status)} · ${esc(layer.pct)}%</div>
          <h4>${esc(layer.name)}</h4>
          <p style="font-size:0.82rem;color:var(--text-muted)">${esc(layer.desc)}</p>
        </div>`).join('')}
    </div>`;
}

export function bindPlatformEvents(ctx) {
  const { navigate, toast, refresh, rawState } = ctx;

  hydrateInboundLeadsPanels({ toast, navigate, full: false });
  if (document.getElementById('platformInboundFullBody')) {
    hydrateInboundLeadsPanels({ toast, navigate, full: true });
  }

  document.querySelectorAll('[data-action="open-center"]').forEach((btn) => {
    btn.addEventListener('click', () => navigate('platformCenterDetail', { centerId: btn.dataset.id }));
  });

  document.querySelector('[data-action="go-platformCenters"]')?.addEventListener('click', () => navigate('platformCenters'));

  document.querySelector('[data-action="go-platformInboundLeads"]')?.addEventListener('click', () => navigate('platformInboundLeads'));

  document.querySelector('[data-action="support-view"]')?.addEventListener('click', async (e) => {
    await platformViewCenter(e.target.dataset.id);
    toast('Support view enabled — open center workspace', 'success');
    refresh();
  });

  document.querySelector('[data-action="enter-center-app"]')?.addEventListener('click', () => {
    navigate('dashboard');
  });

  document.querySelector('[data-action="suspend-center"]')?.addEventListener('click', (e) => {
    if (!confirm('Suspend this center? Users cannot log in.')) return;
    setCenterStatus(e.target.dataset.id, 'suspended');
    toast('Center suspended', 'success');
    refresh();
  });

  document.querySelector('[data-action="activate-center"]')?.addEventListener('click', (e) => {
    setCenterStatus(e.target.dataset.id, 'active');
    toast('Center reactivated', 'success');
    refresh();
  });

  document.querySelector('[data-action="export-center"]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    toast('Preparing the download…');
    const result = await downloadCenterExport(btn.dataset.id);
    btn.disabled = false;
    toast(result.ok ? 'Download ready' : result.error, result.ok ? 'success' : 'error');
  });

  const centerFor = (e) => getCenters().find((c) => c.id === e.currentTarget.dataset.id);

  document.querySelector('[data-action="close-account"]')?.addEventListener('click', (e) => {
    const center = centerFor(e);
    if (!center) return;
    showTypeNameModal(center, {
      title: `Close account — ${center.name}`,
      intro: `<p>Teachers and families will be signed out and can no longer sign in. The center disappears from the marketplace.
        The admin can still sign in, but only to download the data.</p>
        <p>All data is deleted permanently ${esc(RETENTION_DAYS)} days from today. You can reopen the account until then.</p>`,
      confirmLabel: 'Close account',
      onConfirm: async (typed) => {
        const result = await platformCenterAccount(center.id, 'close', { confirmName: typed });
        if (!result.error) {
          toast('Account closed', 'success');
          refresh();
        }
        return result;
      },
    }, ctx);
  });

  document.querySelector('[data-action="reopen-account"]')?.addEventListener('click', async (e) => {
    const center = centerFor(e);
    if (!center || !confirm(`Reopen ${center.name}? Everyone can sign in again.`)) return;
    const result = await platformCenterAccount(center.id, 'reopen');
    if (result.error) return toast(result.error, 'error');
    toast('Account reopened', 'success');
    refresh();
  });

  document.querySelector('[data-action="purge-account"]')?.addEventListener('click', (e) => {
    const center = centerFor(e);
    if (!center) return;
    showTypeNameModal(center, {
      title: `Delete permanently — ${center.name}`,
      intro: '<p><strong>This cannot be undone.</strong> Every record, login and setting of this center is deleted now.</p>',
      confirmLabel: 'Delete permanently',
      onConfirm: async (typed) => {
        if (getSession()?.viewCenterId === center.id) await platformExitCenterView();
        const result = await platformCenterAccount(center.id, 'purge', { confirmName: typed });
        if (!result.error) {
          toast(`${center.name} deleted`, 'success');
          navigate('platformCenters');
        }
        return result;
      },
    }, ctx);
  });

  document.querySelector('[data-action="save-subscription"]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const { update, error } = readSubscriptionForm();
    if (error) return toast(error, 'error');
    btn.disabled = true;
    const result = await updateCenterSubscription(btn.dataset.id, update);
    btn.disabled = false;
    if (result.error) return toast(result.error, 'error');
    toast('Subscription saved', 'success');
    refresh();
  });

  document.querySelector('[data-action="record-payment"]')?.addEventListener('click', (e) => {
    const center = getCenters().find((c) => c.id === e.currentTarget.dataset.id);
    if (center) showRecordPaymentModal(center, ctx);
  });

  document.getElementById('centerSearch')?.addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase();
    document.querySelectorAll('[data-center-row]').forEach((row) => {
      row.style.display = row.dataset.centerRow.includes(q) ? '' : 'none';
    });
  });
}

export function renderTeacherHome() {
  const batches = getBatches();
  const upcoming = getUpcomingSessions(batches, 6);
  return `
    <div class="vision-banner"><h3>Teacher workspace</h3><p>Your classes and ops tasks — scoped to your batches only.</p></div>
    <div class="stats-grid">
      <div class="stat-card"><div class="label">My batches</div><div class="value">${esc(batches.length)}</div></div>
      <div class="stat-card"><div class="label">My students</div><div class="value">${esc(getStudents().length)}</div></div>
    </div>
    <div class="panel" style="margin-top:16px">
      <div class="panel-header">
        <h3>Upcoming classes</h3>
        <button type="button" class="btn btn-sm btn-secondary" data-view-link="schedule">Open calendar</button>
      </div>
      <div class="panel-body">${upcoming.length ? upcoming.map((s) => `
        <div class="session-row">
          <div class="session-info">
            <h4>${esc(s.topic)}</h4>
            <p>${esc(s.batchName)} · ${esc(s.date)} · ${formatTime(s.startTime)}–${formatTime(s.endTime)}${sessionNotesHtml(s)}</p>
          </div>
          <div class="session-actions">
            ${joinButtonHtml(s, 'Join')}
            <button type="button" class="btn btn-sm btn-secondary" data-action="complete-session" data-batch="${esc(s.batchId)}" data-session="${esc(s.id)}">Mark done</button>
            <button type="button" class="btn btn-sm btn-secondary" data-action="open-session" data-batch="${esc(s.batchId)}" data-session="${esc(s.id)}">Cancel / reschedule</button>
          </div>
        </div>`).join('') : '<p class="empty-state">No upcoming classes</p>'}
      </div>
    </div>`;
}

export function renderStudentHome() {
  const student = getStudents()[0];
  const batch = student ? getBatches().find((b) => b.id === student.batchId) : null;
  return `
    <div class="vision-banner"><h3>Student portal</h3><p>Your schedule and homework status — teaching happens on your tutor's platform.</p></div>
    ${student ? `<div class="panel"><div class="panel-body"><p><strong>${esc(student.name)}</strong> · Grade ${esc(student.grade)} · ${esc(batch?.name || 'No batch')}</p></div></div>` : '<p class="empty-state">Profile not linked</p>'}
    <div class="panel" style="margin-top:16px"><div class="panel-header"><h3>Quick links</h3></div><div class="panel-body" style="display:flex;gap:10px;flex-wrap:wrap">
      <button class="btn btn-secondary" data-view-link="schedule">My classes</button>
      <button class="btn btn-secondary" data-view-link="studentSuccess">Homework</button>
      <button class="btn btn-secondary" data-view-link="tuitionMarketplace">Find tuitions</button>
    </div></div>`;
}
