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

// Subjects offered as quick picks in the parents' door; each matches a marketplace category.
const DOOR_CATEGORIES = [
  { id: 'music', label: 'Music' },
  { id: 'dance', label: 'Dance' },
  { id: 'languages', label: 'Languages' },
  { id: 'academics', label: 'Academics' },
  { id: 'coding', label: 'Coding' },
  { id: 'art', label: 'Art' },
];

// Parents' three steps on the home page.
const PARENT_STEPS = [
  { title: 'Search', text: 'Tell us what your child wants to learn: a subject, an instrument, a dance style or a language.' },
  { title: 'Send a free trial request', text: 'Pick a teacher or centre and send a request. No sign-in, no payment.' },
  { title: 'The teacher gets back to you', text: 'Agree a trial class time, then decide whether to continue.' },
];

/** Parents' door: the search box and subject chips filter the marketplace below. */
function bindLandingDoors() {
  const goToMarketplace = () => document.getElementById('tuitions')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  document.querySelector('[data-door-search]')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = document.getElementById('doorSearch')?.value || '';
    const box = document.getElementById('tuitionSearch');
    if (box) {
      box.value = q;
      box.dispatchEvent(new Event('input', { bubbles: true }));
    }
    goToMarketplace();
  });
  document.querySelectorAll('[data-door-category]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelector(`.tuition-cat-chip[data-category="${btn.dataset.doorCategory}"]`)?.click();
      goToMarketplace();
    });
  });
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
        <div class="landing-nav" aria-hidden="true"></div>
        <div class="landing-header-cta">
          <button type="button" class="btn btn-ghost btn-sm landing-install-btn hidden" data-pwa-install>Install app</button>
          <a class="btn btn-cta btn-sm" href="/list-centre">List free</a>
          <button type="button" class="btn btn-primary btn-sm" data-auth-open-login>Log in</button>
        </div>
      </div>
    </header>`;
}

export function renderLandingHero() {
  return `
    <section class="landing-hero landing-hero-parents" id="top">
      <h1 class="landing-headline">Find the right teacher for your child</h1>
      <p class="landing-hero-sub">Music, dance, languages, shlokas, academics, coding and more. Online or near you. Send a free trial request, no sign-in needed.</p>
      <form class="landing-door-search landing-hero-search" data-door-search role="search">
        <label class="sr-only" for="doorSearch">What should your child learn?</label>
        <input id="doorSearch" type="search" placeholder="What should your child learn?" autocomplete="off">
        <button type="submit" class="btn btn-cta">Find a teacher</button>
      </form>
      <div class="landing-hero-chips" aria-label="Popular subjects">
        <span>Popular:</span>
        ${DOOR_CATEGORIES.map((c) => `<button type="button" class="landing-door-chip" data-door-category="${esc(c.id)}">${esc(c.label)}</button>`).join('')}
      </div>
    </section>`;
}

export function renderParentsHowItWorks() {
  return `
    <section class="landing-section landing-section-alt" id="parents-how">
      <div class="landing-section-head">
        <p class="landing-eyebrow">How it works</p>
        <h2>Find a teacher in three steps</h2>
      </div>
      <div class="landing-features-grid">
        ${PARENT_STEPS.map((st, i) => `
          <article class="landing-feature-card">
            <span class="landing-feature-icon">${i + 1}</span>
            <h3>${esc(st.title)}</h3>
            <p>${esc(st.text)}</p>
          </article>`).join('')}
      </div>
    </section>`;
}

export function renderWhySala() {
  return `
    <section class="landing-section landing-why-top" id="top">
      <div class="landing-section-head">
        <p class="landing-eyebrow">Why Tutor Śālā</p>
        <h1 class="landing-headline">One place for families and the teachers they trust</h1>
      </div>
      <div class="landing-why">
        <article class="landing-why-half">
          <h3>Are you a parent?</h3>
          <ul class="landing-why-list">
            <li><strong>Search easily</strong> by subject, online or near you.</li>
            <li><strong>Free trial first</strong>, so your child can try before you decide.</li>
            <li><strong>No sign-in</strong> to send a request. The teacher gets back to you.</li>
          </ul>
          <p class="landing-why-abroad"><strong>Living in the USA or abroad?</strong> Find teachers in India who teach online in your time zone.</p>
          <div class="landing-door-actions">
            <a class="btn btn-primary" href="/#tuitions" data-scroll="tuitions">Find a teacher</a>
            <a class="btn btn-secondary" href="/?abroad=1#tuitions" data-abroad-filter data-scroll="tuitions">Teachers who teach abroad</a>
          </div>
        </article>
        <article class="landing-why-half landing-why-teachers">
          <h3>Are you a teacher, coach or centre?</h3>
          <ul class="landing-why-list">
            <li><strong>List free in 2 minutes</strong> and be found by parents.</li>
            <li><strong>Your own page</strong> to share on WhatsApp and Instagram.</li>
            <li><strong>Fees go straight to your UPI.</strong> We take no cut of your fees.</li>
            <li><strong>Run your centre</strong> with the full app: free 30-day pilot, set up with you.</li>
          </ul>
          <div class="landing-door-actions">
            <a class="btn btn-cta" href="/list-centre">List my centre free</a>
            <a class="btn btn-secondary" href="/for-teachers">For teachers</a>
          </div>
        </article>
      </div>
    </section>`;
}

export function renderTeachersHero() {
  return `
    <section class="landing-hero landing-hero-parents" id="top">
      <p class="landing-eyebrow">For teachers, coaches and centres</p>
      <h1 class="landing-headline">Get found by parents. Run your centre without the chase.</h1>
      <p class="landing-hero-sub">List your classes free so parents can find you. When you're ready, run enquiries, batches, attendance, fees and parent updates in one app. Fees go straight to your own UPI or bank.</p>
      <div class="landing-door-actions landing-hero-actions-center">
        <a class="btn btn-cta" href="/list-centre">List my centre free</a>
        <a class="btn btn-secondary" href="${buildStartPageUrl()}">Book free pilot call</a>
      </div>
    </section>`;
}

export function renderLandingFeatures() {
  return `
    <section class="landing-section" id="features">
      <div class="landing-section-head">
        <p class="landing-eyebrow">What you get</p>
        <h2>Everything your tuition center needs</h2>
        <p class="landing-section-sub">Six integrated pillars — from first inquiry to parent satisfaction. Teaching stays on Zoom or Meet; Tutor Śālā runs the business around it.</p>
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
        <p>Find a teacher for your child. List and run your classes.</p>
        <p class="landing-footer-links">
          <a href="${buildStartPageUrl()}">Book free demo</a>
          <span aria-hidden="true">·</span>
          <a href="/privacy">Privacy</a>
          <span aria-hidden="true">·</span>
          <a href="/terms">Terms</a>
          <span aria-hidden="true">·</span>
          <a href="/contact">Contact</a>
          <span aria-hidden="true">·</span>
          <a href="/for-teachers">For teachers</a>
          <span aria-hidden="true">·</span>
          <a href="/list-centre">List your centre free</a>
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
        <p class="landing-eyebrow">Teachers and centres</p>
        <h2>Browse and send a free trial request</h2>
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
        ${renderWhySala()}
        ${renderLandingMarketplace(marketplaceHtml)}
        ${renderParentsHowItWorks()}
      </main>
      ${renderLandingFooter()}
    </div>`;
}

/** /for-teachers: everything for teachers and centres (moved off the home page). */
export function renderTeachersPage() {
  return `
    <div class="landing-page">
      ${renderLandingHeader()}
      <main>
        ${renderTeachersHero()}
        ${renderLandingFeatures()}
        ${renderLandingPricing()}
        ${renderLandingHowItWorks()}
      </main>
      ${renderLandingFooter()}
    </div>`;
}

export const STATIC_MARKETPLACE_PLACEHOLDER = '<p class="landing-section-sub">Loading tuition centers…</p>';

export function bindLandingScroll() {
  bindLandingDoors();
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
