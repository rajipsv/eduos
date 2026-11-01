// The only page a center admin sees once their Tutorsala account is closed: when the data
// will be deleted, a download button, and how to reach us.
import { esc, safeUrl } from './html.js';
import { formatDay } from './subscription.js';
import { SUPPORT_EMAIL } from './center-closure.js';
import { downloadCenterExport } from './data-export.js';

const SUPPORT_WHATSAPP = '919553371972';

function whatsAppUrl(centerName) {
  const text = `Hi Tutorsala, about the closed account of ${centerName || 'my tuition center'}.`;
  return `https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent(text)}`;
}

export function renderClosedAccountPage(session) {
  const name = session.centerName || 'your center';
  const when = session.centerDeleteAfter ? formatDay(session.centerDeleteAfter) : null;
  const subject = encodeURIComponent(`Closed account: ${name}`);
  return `
    <div class="auth-shell auth-shell-form">
      <div class="auth-card" role="main">
        <h2 style="font-family:var(--font-display)">Your Tutorsala account is closed</h2>
        <p class="auth-sub">The account for <strong>${esc(name)}</strong> has been closed${session.centerClosedAt ? ` on ${esc(formatDay(session.centerClosedAt))}` : ''}.
          Teachers and families can no longer sign in.</p>
        <p class="auth-sub">Your records are kept until <strong>${esc(when || 'the end of the 90 days')}</strong>, then they are deleted permanently.
          Download a copy before then: one .zip file with all your students, batches, attendance, marks, fees and more
          (CSV files open in Excel).</p>
        <button class="btn btn-primary" type="button" style="width:100%;margin-top:16px" data-closed-download>Download all my data</button>
        <p id="closedDownloadStatus" class="auth-sub" role="status" style="min-height:1.2em;margin-top:8px"></p>
        <p class="auth-sub" style="margin-top:8px">Want to keep using Tutorsala, or have a question?</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <a class="btn btn-secondary" target="_blank" rel="noopener noreferrer" href="${safeUrl(whatsAppUrl(name))}">WhatsApp us</a>
          <a class="btn btn-secondary" href="mailto:${esc(SUPPORT_EMAIL)}?subject=${esc(subject)}">Email ${esc(SUPPORT_EMAIL)}</a>
        </div>
        <button class="btn btn-ghost" type="button" style="margin-top:16px" data-closed-logout>Log out</button>
      </div>
    </div>`;
}

/** @param {{ session: any, onLogout: () => void }} options */
export function bindClosedAccountPage({ session, onLogout }) {
  const status = document.getElementById('closedDownloadStatus');
  document.querySelector('[data-closed-download]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    status.textContent = 'Preparing your download…';
    const result = await downloadCenterExport(session.centerId);
    btn.disabled = false;
    status.textContent = result.ok ? `Downloaded ${result.name}` : result.error;
  });
  document.querySelector('[data-closed-logout]')?.addEventListener('click', onLogout);
}
