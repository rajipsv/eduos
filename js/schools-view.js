// Platform owner: "Schools (CBSE)" screen. One WhatsApp at a time to school principals, with
// the owner's own message, a daily limit and a do-not-contact option. Private to the owner.
import { esc } from './html.js';
import { apiFetch } from './api-client.js';
import { DEFAULT_SCHOOL_MESSAGE, schoolMessage, principalName, schoolName } from './school-outreach.js';

const TEMPLATE_KEY = 'tutorsala_school_message';
const STATUS_LABEL = { new: 'Not contacted', contacted: 'Contacted', not_interested: 'Do not contact' };
const STATUS_BADGE = { new: 'badge-gray', contacted: 'badge-green', not_interested: 'badge-red' };

function readTemplate() {
  try {
    return localStorage.getItem(TEMPLATE_KEY) || DEFAULT_SCHOOL_MESSAGE;
  } catch {
    return DEFAULT_SCHOOL_MESSAGE;
  }
}

function saveTemplate(text) {
  try {
    localStorage.setItem(TEMPLATE_KEY, text);
  } catch {
    /* storage blocked: the message still works for this visit */
  }
}

export function renderPlatformSchools() {
  return `
    <div class="vision-banner"><h3>Schools (CBSE)</h3><p>Andhra Pradesh and Telangana schools with a mobile number. Click WhatsApp to open the principal's chat with your message filled in, then press Send yourself. Private to you.</p></div>
    <div class="panel"><div class="panel-body">
      <div class="toolbar" style="flex-wrap:wrap;gap:10px;align-items:flex-end">
        <label style="display:flex;flex-direction:column;gap:4px;font-size:0.85rem">District<select id="schoolDistrict"><option value="">All districts</option></select></label>
        <label style="display:flex;flex-direction:column;gap:4px;font-size:0.85rem">Status<select id="schoolStatus">
          <option value="new">Not contacted</option><option value="contacted">Contacted</option><option value="not_interested">Do not contact</option><option value="">All</option>
        </select></label>
        <p id="schoolToday" class="meta" style="margin:0 0 6px auto"></p>
      </div>
      <details style="margin-top:12px">
        <summary style="cursor:pointer;font-weight:600">Your message</summary>
        <p class="meta" style="margin:8px 0">{principal} and {school} are filled in for each school. Changes are saved in this browser.</p>
        <textarea id="schoolTemplate" rows="9" style="width:100%;font:inherit;padding:10px;border:1px solid var(--border);border-radius:10px"></textarea>
        <div style="margin-top:8px;display:flex;gap:8px"><button type="button" class="btn btn-sm btn-primary" data-school-save>Save message</button><button type="button" class="btn btn-sm btn-ghost" data-school-reset>Reset to default</button></div>
      </details>
    </div></div>
    <div class="panel"><div class="panel-body" id="schoolsBody"><p class="empty-state">Loading schools…</p></div></div>`;
}

function todayText(t) {
  return t
    ? `Today: ${t.used} of ${t.limit} WhatsApp messages used${t.remaining ? '' : ' · limit reached, back tomorrow'}`
    : '';
}

function rowsHtml(schools, today) {
  if (!schools.length) return '<p class="empty-state">No schools match these filters.</p>';
  const full = today && today.remaining <= 0;
  return `<div class="table-wrap"><table>
    <thead><tr><th>School</th><th>Principal</th><th>Area</th><th>Status</th><th></th></tr></thead>
    <tbody>${schools
      .map(
        (s) => `
      <tr data-school-row="${esc(s.id)}">
        <td><strong>${esc(schoolName(s.name))}</strong><br><small class="meta">Aff. ${esc(s.id)}${s.email ? ` · ${esc(s.email)}` : ''}</small></td>
        <td>${esc(principalName(s.principal))}<br><small class="meta">${esc(s.mobileDisplay || '')}</small></td>
        <td>${esc(s.district || '')}<br><small class="meta">${esc(s.pin || '')}</small></td>
        <td><span class="badge ${STATUS_BADGE[s.status] || 'badge-gray'}">${esc(STATUS_LABEL[s.status] || s.status)}</span>${s.contactedAt ? `<br><small class="meta">${esc(String(s.contactedAt).slice(0, 10))}</small>` : ''}</td>
        <td style="white-space:nowrap">
          ${s.status === 'new' ? `<button type="button" class="btn btn-sm btn-primary" data-school-wa="${esc(s.id)}" ${full ? 'disabled title="Daily limit reached"' : ''}>WhatsApp</button>` : ''}
          ${s.status === 'contacted' ? `<button type="button" class="btn btn-sm btn-secondary" data-school-wa-again="${esc(s.id)}">Open chat</button>` : ''}
          ${s.status !== 'not_interested' ? `<button type="button" class="btn btn-sm btn-ghost" data-school-status="not_interested" data-id="${esc(s.id)}">Do not contact</button>` : `<button type="button" class="btn btn-sm btn-ghost" data-school-status="new" data-id="${esc(s.id)}">Undo</button>`}
        </td>
      </tr>`,
      )
      .join('')}</tbody></table></div>`;
}

export async function hydratePlatformSchools({ toast } = {}) {
  const body = document.getElementById('schoolsBody');
  if (!body) return;
  const districtSel = document.getElementById('schoolDistrict');
  const statusSel = document.getElementById('schoolStatus');
  const tmpl = document.getElementById('schoolTemplate');
  tmpl.value = readTemplate();

  let schools = [];
  let today = null;

  const load = async () => {
    body.innerHTML = '<p class="empty-state">Loading schools…</p>';
    const q = new URLSearchParams({ district: districtSel.value, status: statusSel.value });
    const res = await apiFetch(`/api/platform/schools?${q}`);
    if (!res.ok) {
      body.innerHTML = `<p class="empty-state">${res.status === 403 ? 'Sign in as platform owner to see schools.' : `Could not load schools (${res.status}).`}</p>`;
      return;
    }
    const data = await res.json();
    schools = data.schools || [];
    today = data.today;
    if (districtSel.options.length <= 1) {
      (data.districts || []).forEach((d) => {
        const o = document.createElement('option');
        o.value = d.district;
        o.textContent = `${d.district} (${d.fresh} new of ${d.n})`;
        districtSel.appendChild(o);
      });
    }
    document.getElementById('schoolToday').textContent = todayText(today);
    body.innerHTML = rowsHtml(schools, today);
  };

  const waUrl = (s) => `https://wa.me/${s.mobile}?text=${encodeURIComponent(schoolMessage(tmpl.value, s))}`;

  const setStatus = async (id, status) => {
    const res = await apiFetch(`/api/platform/schools/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const out = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, out };
  };

  body.addEventListener('click', async (e) => {
    const wa = e.target.closest('[data-school-wa]');
    const again = e.target.closest('[data-school-wa-again]');
    const st = e.target.closest('[data-school-status]');
    if (wa) {
      const s = schools.find((x) => x.id === wa.dataset.schoolWa);
      if (!s) return;
      // Open the tab first (pop-up blockers allow it only straight after the click).
      const win = window.open('', '_blank');
      wa.disabled = true;
      const r = await setStatus(s.id, 'contacted');
      if (!r.ok) {
        win?.close();
        wa.disabled = false;
        toast?.(
          r.out.error === 'daily_limit'
            ? `Daily limit of ${r.out.limit} reached. Continue tomorrow.`
            : 'Could not update the school',
          'error',
        );
        return;
      }
      if (win) win.location.href = waUrl(s);
      else window.location.href = waUrl(s);
      await load();
    } else if (again) {
      const s = schools.find((x) => x.id === again.dataset.schoolWaAgain);
      if (s) window.open(waUrl(s), '_blank', 'noopener');
    } else if (st) {
      const r = await setStatus(st.dataset.id, st.dataset.schoolStatus);
      if (!r.ok) toast?.('Could not update the school', 'error');
      await load();
    }
  });

  districtSel.addEventListener('change', load);
  statusSel.addEventListener('change', load);
  document.querySelector('[data-school-save]')?.addEventListener('click', () => {
    saveTemplate(tmpl.value);
    toast?.('Message saved', 'success');
  });
  document.querySelector('[data-school-reset]')?.addEventListener('click', () => {
    tmpl.value = DEFAULT_SCHOOL_MESSAGE;
    saveTemplate(tmpl.value);
  });

  await load();
}
