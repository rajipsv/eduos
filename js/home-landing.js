import { esc } from './html.js';

export const LANDING_FEATURES = [
  {
    icon: '→',
    title: 'Education CRM',
    desc: 'Capture leads from your website, WhatsApp, and walk-ins. Run demos and enroll students in one pipeline.',
  },
  {
    icon: '▣',
    title: 'Academy OS',
    desc: 'Batches, schedules, attendance, tests, and tutors — the daily operations backbone of your center.',
  },
  {
    icon: '▩',
    title: 'Parent Communication',
    desc: 'Automated WhatsApp, email, and SMS when attendance drops or test results are posted.',
  },
  {
    icon: '★',
    title: 'Student Success',
    desc: 'Track homework, skills, interventions, and progress — not just grades, but learning journeys.',
  },
  {
    icon: '◆',
    title: 'Business Intelligence',
    desc: 'KPIs, trends, and daily decisions. Tutor Śālā tells you what to do next, not just what happened.',
  },
  {
    icon: '✦',
    title: 'AI Assistants',
    desc: 'Role-aware AI for owners, tutors, parents, and students — insights and message drafts in seconds.',
  },
];

/** First-month steps for a new center. Replace with real customer quotes once centers agree to share them. */
export const LANDING_STEPS = [
  {
    step: '1',
    title: 'Day 1: we set up your center with you',
    desc: 'On a call, we add your batches, teachers and fees, and import your students from Excel. Nothing to install.',
  },
  {
    step: '2',
    title: 'Week 1: classes run on Tutor Śālā',
    desc: 'Teachers mark attendance and homework in seconds. Parents get WhatsApp updates and see their child in the parent portal.',
  },
  {
    step: '3',
    title: 'Month 1: you see the whole center',
    desc: 'Fees due and paid, new enquiries, and which students need attention, without chasing anyone on the phone.',
  },
];

export const LANDING_STATS = [
  { value: '6', label: 'Platform pillars' },
  { value: '4', label: 'Role-based portals' },
  { value: '1', label: 'Ops platform — not an LMS' },
];

/** Internal sales WhatsApp — not shown on UI; used for wa.me links only. */
const TUTORSALA_SALES_WHATSAPP = '919553371972';
export const TUTORSALA_SALES_EMAIL = 'hello@tutorsala.com';

/** Meta ads / demo funnel — standalone page at repo root. */
export const START_PAGE_PATH = 'start-page.html';

const UTM_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'utm_id',
  'fbclid',
];

/** Link to the demo funnel; forwards current UTM tags when present. */
export function buildStartPageUrl(extra = {}) {
  const base = typeof window !== 'undefined' ? window.location.origin : '';
  const url = new URL(START_PAGE_PATH, base || 'http://localhost');
  if (typeof window !== 'undefined') {
    const current = new URLSearchParams(window.location.search);
    UTM_KEYS.forEach((key) => {
      const value = current.get(key);
      if (value) url.searchParams.set(key, value);
    });
  }
  Object.entries(extra).forEach(([key, value]) => {
    if (value != null && value !== '') url.searchParams.set(key, value);
  });
  const path = `${url.pathname}${url.search}`;
  return base ? `${base}${path}` : path;
}

// The free pilot replaces public prices: pricing is shared one-to-one after the pilot.
export const LANDING_PILOT_STEPS = [
  {
    title: 'Book a 15-minute call',
    text: 'Tell us about your batches, teachers and fees. We show you the app for a centre like yours.',
  },
  {
    title: 'We set it up with you',
    text: 'On the call we add your batches, teachers and fees, and import your students from Excel. Nothing to install.',
  },
  {
    title: 'Run your centre free for 30 days',
    text: 'Use enquiries, attendance, fees and parent updates for real. After the pilot, we talk one-to-one about what suits your centre.',
  },
];

export const LOGIN_PORTALS = [
  { id: 'platform', title: 'Platform owner', subtitle: 'All centers · monitor · support' },
  { id: 'center', title: 'Center admin', subtitle: 'CRM, batches, staff, BI' },
  { id: 'teacher', title: 'Teacher', subtitle: 'Schedule, attendance, classes' },
  { id: 'family', title: 'Family', subtitle: 'One login — parent & student views' },
];

export function buildPricingWhatsAppUrl(planName) {
  const digits = String(TUTORSALA_SALES_WHATSAPP).replace(/\D/g, '');
  const text = `Hi Tutor Śālā team, I'd like to know more about the ${planName} for my tuition center.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function renderLandingHeader() {
  return `
    <header class="landing-header">
      <div class="landing-header-inner">
        <a href="#" class="landing-logo" data-scroll="top" aria-label="Tutor Śālā home">
          <span class="brand-icon"><svg class="hall-icon" viewBox="0 0 22 18" width="22" height="18" fill="none" aria-hidden="true"><path d="M11 1L1 7V8H21V7L11 1Z" fill="#0F8B8D"/><rect x="3.5" y="8.5" width="2.5" height="8" rx="0.5" fill="#0F8B8D"/><rect x="9.75" y="8.5" width="2.5" height="8" rx="0.5" fill="#0F8B8D"/><rect x="16" y="8.5" width="2.5" height="8" rx="0.5" fill="#0F8B8D"/><rect x="1" y="16.5" width="20" height="1" rx="0.5" fill="#FFFFFF" fill-opacity="0.9"/></svg></span>
          <span class="landing-logo-text">
            <strong>Tutor Śālā</strong>
            <small>Less Chasing. More Teaching.</small>
          </span>
        </a>
        <nav class="landing-nav" aria-label="Main">
          <button type="button" class="landing-nav-link" data-scroll="features">Features</button>
          <button type="button" class="landing-nav-link" data-scroll="pricing">Free pilot</button>
          <button type="button" class="landing-nav-link" data-scroll="how-it-works">How it works</button>
          <button type="button" class="landing-nav-link" data-scroll="tuitions">Browse tuitions</button>
        </nav>
        <div class="landing-header-cta">
          <button type="button" class="btn btn-ghost btn-sm landing-install-btn hidden" data-pwa-install>Install app</button>
          <a class="btn btn-cta btn-sm" href="${buildStartPageUrl()}">Book free demo</a>
          <button type="button" class="btn btn-primary btn-sm" data-auth-open-login>Log in</button>
        </div>
      </div>
    </header>`;
}

export function renderLandingHero() {
  return `
    <section class="landing-hero" id="top">
      <div class="landing-hero-grid">
        <div class="landing-hero-copy">
          <p class="landing-eyebrow">Tuition center management software</p>
          <h1 class="landing-headline">Run your entire tuition center<br><em>for the fee of one student.</em></h1>
          <p class="landing-meaning"><strong>Śālā (शाला)</strong>: Sanskrit for a hall of learning.</p>
          <p class="landing-lead">Tutor Śālā runs enquiries, batches, attendance, fees and parent updates across your whole center, so you can get back to teaching. <strong>Free 30-day pilot for a few centres, set up with you on a call.</strong></p>
          <div class="landing-hero-actions">
            <a class="btn btn-cta" href="${buildStartPageUrl()}">Book free demo</a>
            <button type="button" class="btn btn-secondary" data-scroll="pricing">How the pilot works</button>
          </div>
          <div class="landing-stats">
            ${LANDING_STATS.map((s) => `
              <div class="landing-stat">
                <span class="landing-stat-value">${esc(s.value)}</span>
                <span class="landing-stat-label">${esc(s.label)}</span>
              </div>`).join('')}
          </div>
        </div>
        <div class="landing-hero-visual" aria-hidden="true">
          <div class="landing-hero-card landing-hero-card-1">
            <span class="landing-hero-card-label">Today's decisions</span>
            <p>3 tutors absent · 12 fee follow-ups · Open Batch B for Physics</p>
          </div>
          <div class="landing-hero-card landing-hero-card-2">
            <span class="landing-hero-card-label">Parent update sent</span>
            <p>Aarav scored 92/100 on Physics test — WhatsApp ✓</p>
          </div>
          <div class="landing-hero-card landing-hero-card-3">
            <span class="landing-hero-card-label">CRM pipeline</span>
            <p>4 demos this week · 2 ready for admission</p>
          </div>
        </div>
      </div>
    </section>`;
}

export function renderLandingFeatures() {
  return `
    <section class="landing-section" id="features">
      <div class="landing-section-head">
        <p class="landing-eyebrow">Platform capabilities</p>
        <h2>Everything your tuition center needs</h2>
        <p class="landing-section-sub">Nine integrated pillars — from first inquiry to parent satisfaction. Teaching stays on Zoom or Meet; Tutor Śālā runs the business around it.</p>
      </div>
      <div class="landing-features-grid">
        ${LANDING_FEATURES.map((f) => `
          <article class="landing-feature-card">
            <span class="landing-feature-icon">${esc(f.icon)}</span>
            <h3>${esc(f.title)}</h3>
            <p>${esc(f.desc)}</p>
          </article>`).join('')}
      </div>
    </section>`;
}

export function renderLandingPricing() {
  const generalUrl = buildPricingWhatsAppUrl('Tutor Śālā free pilot');
  return `
    <section class="landing-section landing-section-alt" id="pricing">
      <div class="landing-section-head">
        <p class="landing-eyebrow">Free 30-day pilot</p>
        <h2>Try it in your centre, free for 30 days</h2>
        <p class="landing-section-sub">For a few early centres. No payment to start. Tuition fees always go straight to your own UPI or bank, never through us.</p>
      </div>
      <div class="landing-pricing-grid">
        ${LANDING_PILOT_STEPS.map((step, i) => `
          <article class="landing-pricing-card${i === 2 ? ' landing-pricing-card-featured' : ''}">
            <span class="landing-pricing-badge">Step ${i + 1}</span>
            <h3>${esc(step.title)}</h3>
            <p class="landing-pricing-note">${esc(step.text)}</p>
          </article>`).join('')}
      </div>
      <div class="landing-pricing-foot">
        <p>Pricing is shared one-to-one after you've tried it.</p>
        <div class="landing-pricing-contact">
          <a class="btn btn-cta" href="${buildStartPageUrl()}">Book free pilot call</a>
          <a class="btn btn-secondary" href="/list-centre">List my centre free</a>
          <a class="btn btn-secondary" href="${generalUrl}" target="_blank" rel="noopener noreferrer">Ask on WhatsApp</a>
          <a class="landing-pricing-email" href="mailto:${TUTORSALA_SALES_EMAIL}?subject=Tutor%20%C5%9A%C4%81l%C4%81%20free%20pilot">${TUTORSALA_SALES_EMAIL}</a>
        </div>
      </div>
    </section>`;
}

export function renderLandingHowItWorks() {
  return `
    <section class="landing-section landing-section-alt" id="how-it-works">
      <div class="landing-section-head">
        <p class="landing-eyebrow">How it works</p>
        <h2>Running on Tutor Śālā in your first month</h2>
        <p class="landing-section-sub">Start with a free 30-day pilot. We set it up with you, so your team and parents can begin from day one.</p>
      </div>
      <div class="landing-features-grid">
        ${LANDING_STEPS.map((st) => `
          <article class="landing-feature-card">
            <span class="landing-feature-icon">${esc(st.step)}</span>
            <h3>${esc(st.title)}</h3>
            <p>${esc(st.desc)}</p>
          </article>`).join('')}
      </div>
    </section>`;
}

export function renderLandingFooter() {
  return `
    <footer class="landing-footer">
      <div class="landing-footer-inner">
        <div class="landing-logo landing-logo-footer">
          <span class="brand-icon"><svg class="hall-icon" viewBox="0 0 22 18" width="22" height="18" fill="none" aria-hidden="true"><path d="M11 1L1 7V8H21V7L11 1Z" fill="#0F8B8D"/><rect x="3.5" y="8.5" width="2.5" height="8" rx="0.5" fill="#0F8B8D"/><rect x="9.75" y="8.5" width="2.5" height="8" rx="0.5" fill="#0F8B8D"/><rect x="16" y="8.5" width="2.5" height="8" rx="0.5" fill="#0F8B8D"/><rect x="1" y="16.5" width="20" height="1" rx="0.5" fill="#FFFFFF" fill-opacity="0.9"/></svg></span>
          <strong>Tutor Śālā</strong>
        </div>
        <p>Operations platform for tuition centers — not course hosting.</p>
        <p class="landing-footer-links">
          <a href="${buildStartPageUrl()}">Book free demo</a>
          <span aria-hidden="true">·</span>
          <a href="/privacy">Privacy</a>
          <span aria-hidden="true">·</span>
          <a href="/terms">Terms</a>
          <span aria-hidden="true">·</span>
          <a href="/contact">Contact</a>
          <span aria-hidden="true">·</span>
          <button type="button" class="landing-footer-link" data-scroll="pricing">Free pilot</button>
          <span aria-hidden="true">·</span>
          <a href="${buildPricingWhatsAppUrl('Tutor Śālā platform')}" target="_blank" rel="noopener noreferrer">Contact via WhatsApp</a>
          <span aria-hidden="true">·</span>
          <a href="mailto:${TUTORSALA_SALES_EMAIL}">${TUTORSALA_SALES_EMAIL}</a>
        </p>
        <p class="landing-footer-copy">© ${new Date().getFullYear()} Tutor Śālā</p>
      </div>
    </footer>`;
}

export function renderLandingMarketplace(marketplaceHtml) {
  return `
    <section class="landing-section landing-marketplace-wrap" id="tuitions">
      <div class="landing-section-head">
        <p class="landing-eyebrow">Tuition marketplace</p>
        <h2>Find the right tuition center</h2>
        <p class="landing-section-sub">Browse academics, dance, art, drawing, music, sports, coding, and more — send an inquiry without signing in. The center will follow up to schedule a demo and enrollment.</p>
      </div>
      <div class="auth-marketplace" id="authMarketplace">
        ${marketplaceHtml}
      </div>
    </section>`;
}

/**
 * The whole public home page. The app renders it with the live marketplace;
 * scripts/build-landing.mjs writes it into index.html with a loading note instead,
 * so the page can be read before any script runs.
 */
export function renderLandingPage(marketplaceHtml) {
  return `
    <div class="landing-page">
      ${renderLandingHeader()}
      <main>
        ${renderLandingHero()}
        ${renderLandingFeatures()}
        ${renderLandingPricing()}
        ${renderLandingHowItWorks()}
        ${renderLandingMarketplace(marketplaceHtml)}
      </main>
      ${renderLandingFooter()}
    </div>`;
}

export const STATIC_MARKETPLACE_PLACEHOLDER = '<p class="landing-section-sub">Loading tuition centers…</p>';

export function bindLandingScroll() {
  document.querySelectorAll('[data-scroll]').forEach((el) => {
    el.addEventListener('click', (e) => {
      const target = el.dataset.scroll;
      if (target === 'top') {
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      const section = document.getElementById(target);
      if (section) {
        e.preventDefault();
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });
}
