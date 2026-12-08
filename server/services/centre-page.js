// @ts-check
// Public centre pages: tutorsala.com/c/<slug>
// Rendered on the server so Google can read them and WhatsApp/Instagram show a proper
// link preview. Shows only public listing fields (never phone or email). Parents send a
// free trial request through the existing public enquiry endpoint.
//   GET /api/public/centre-page/:slug   (the /c/:slug URL is rewritten here)
import { listPublicCenters } from './public.js';
import { esc } from '../../js/html.js';

const SITE = 'https://www.tutorsala.com';
const MODE_LABEL = { online: 'Online classes', 'in-person': 'In-person classes', both: 'Online and in-person classes' };

const HALL_SVG =
  '<svg viewBox="0 0 22 18" width="22" height="18" fill="none" aria-hidden="true"><path d="M11 1L1 7V8H21V7L11 1Z" fill="#0F8B8D"/>' +
  '<rect x="3.5" y="8.5" width="2.5" height="8" rx="0.5" fill="#0F8B8D"/><rect x="9.75" y="8.5" width="2.5" height="8" rx="0.5" fill="#0F8B8D"/>' +
  '<rect x="16" y="8.5" width="2.5" height="8" rx="0.5" fill="#0F8B8D"/><rect x="1" y="16.5" width="20" height="1" rx="0.5" fill="#FFFFFF" fill-opacity="0.9"/></svg>';

/** "Carnatic vocal, veena" style list, at most `n` items. */
const listText = (arr, n = 4) => (Array.isArray(arr) ? arr : []).slice(0, n).join(', ');

/** Title for the browser tab and Google: name, what, where. */
export function pageTitle(c) {
  const what = listText(c.publicSubjects, 2);
  return [c.name, what && `${what} classes`, c.city && `in ${c.city}`].filter(Boolean).join(' – ') + ' | Tutor Śālā';
}

/** One-sentence summary for search results and link previews. */
export function pageDescription(c) {
  const parts = [
    c.publicSubjects?.length ? `${c.name} teaches ${listText(c.publicSubjects, 5)}` : c.name,
    c.city && `in ${c.city}`,
  ].filter(Boolean);
  const extra = [MODE_LABEL[c.mode], c.languages && `in ${c.languages}`].filter(Boolean).join(', ');
  return `${parts.join(' ')}${extra ? `. ${extra}` : ''}. Send a free trial request on Tutor Śālā.`.slice(0, 300);
}

const safeHttps = (u) => (/^https:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? String(u) : '');

/** The whole HTML page for one centre. `c` is a public listing from listPublicCenters. */
export function renderCentrePage(c) {
  const url = `${SITE}/c/${encodeURIComponent(c.slug || c.id)}`;
  const title = pageTitle(c);
  const desc = pageDescription(c);
  const subjects = (c.publicSubjects || []).map((s) => `<li>${esc(s)}</li>`).join('');
  const sample = safeHttps(c.sampleLink);
  const rating = c.reviewCount ? `★ ${esc(c.rating)} (${esc(c.reviewCount)} reviews)` : 'New on Tutor Śālā';
  const details = [
    c.mode && MODE_LABEL[c.mode] && ['How', MODE_LABEL[c.mode]],
    c.languages && ['Languages', c.languages],
    c.ages && ['Ages', c.ages],
    c.slots && ['Free slots (India time)', c.slots],
    c.teachesAbroad && ['Students abroad', 'Teaches online for families outside India (US and other time zones)'],
  ].filter(Boolean);
  const share = `https://wa.me/?text=${encodeURIComponent(`${c.name} on Tutor Śālā: ${url}`)}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Tutor Śālā">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${SITE}/img/og-image.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0b7275">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Sora:wght@500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/css/app.css">
</head>
<body class="centre-page-body">
<header class="landing-header">
  <div class="landing-header-inner">
    <a href="/" class="landing-logo" aria-label="Tutor Śālā home">
      <span class="brand-icon">${HALL_SVG}</span>
      <span class="landing-logo-text"><strong>Tutor Śālā</strong><small>Less Chasing. More Teaching.</small></span>
    </a>
    <div class="landing-nav" aria-hidden="true"></div>
    <div class="landing-header-cta">
      <a class="btn btn-secondary btn-sm" href="/#tuitions">More teachers</a>
    </div>
  </div>
</header>
<main class="centre-page">
  <nav class="centre-crumbs" aria-label="Breadcrumb"><a href="/">Home</a> › <a href="/#tuitions">Teachers and centres</a>${c.city ? ` › ${esc(c.city)}` : ''}</nav>
  <div class="centre-grid">
    <article class="centre-main">
      <p class="landing-eyebrow">${esc(c.city || '')}${c.city ? ' · ' : ''}${rating}</p>
      <h1 class="centre-name">${esc(c.name)}</h1>
      ${c.publicTagline ? `<p class="centre-tagline">${esc(c.publicTagline)}</p>` : ''}
      ${c.teachesAbroad ? '<p><span class="centre-badge">Teaches students abroad</span></p>' : ''}
      ${subjects ? `<h2 class="centre-h2">What they teach</h2><ul class="centre-subjects">${subjects}</ul>` : ''}
      ${details.length ? `<h2 class="centre-h2">Details</h2><dl class="centre-details">${details.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}
      ${sample ? `<p><a class="btn btn-secondary" href="${esc(sample)}" target="_blank" rel="noopener noreferrer nofollow">Watch a sample class</a></p>` : ''}
      <p class="centre-share"><a href="${esc(share)}" target="_blank" rel="noopener noreferrer">Share this page on WhatsApp</a></p>
    </article>
    <aside class="centre-side">
      <form class="centre-form" id="trialForm" data-centre="${esc(c.id)}" novalidate>
        <h2 class="centre-h2">Request a free trial</h2>
        <p class="centre-form-note">No sign-in, no payment. ${esc(c.name)} will get back to you.</p>
        <label>Your name *<input name="name" required maxlength="120" autocomplete="name"></label>
        <label>Phone or WhatsApp *<input name="phone" type="tel" maxlength="20" autocomplete="tel"></label>
        <label>Email<input name="email" type="email" maxlength="200" autocomplete="email"></label>
        <label>Child's name<input name="childName" maxlength="120"></label>
        <label>Class or level<input name="grade" maxlength="20" placeholder="e.g. Class 6, beginner"></label>
        <label>Message<textarea name="message" maxlength="2000" rows="3" placeholder="What would you like to learn? Preferred days and times."></textarea></label>
        <label class="sr-only" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>
        <button type="submit" class="btn btn-cta">Send free trial request</button>
        <p class="centre-form-error" role="alert" hidden></p>
        <p class="centre-form-ok" role="status" hidden><strong>Request sent.</strong> The teacher will contact you soon.</p>
      </form>
    </aside>
  </div>
  <section class="centre-teach">
    <p><strong>Do you teach or coach?</strong> Get your own page like this, free. <a href="/list-centre">List your centre free</a></p>
  </section>
</main>
<footer class="landing-footer"><div class="landing-footer-inner"><p class="landing-footer-links"><a href="/">Tutor Śālā</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/contact">Contact</a></p></div></footer>
<script>
(function () {
  var f = document.getElementById('trialForm');
  if (!f) return;
  var err = f.querySelector('.centre-form-error');
  var ok = f.querySelector('.centre-form-ok');
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    err.hidden = true;
    var d = Object.fromEntries(new FormData(f).entries());
    if (!d.name || !(d.phone || d.email)) { err.textContent = 'Please add your name and a phone number or email.'; err.hidden = false; return; }
    var btn = f.querySelector('button[type="submit"]');
    btn.disabled = true;
    fetch('/api/public/centers/' + encodeURIComponent(f.dataset.centre) + '/inquiries', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d)
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { return { r: r, b: b }; }); })
      .then(function (x) {
        if (!x.r.ok) throw new Error(x.r.status === 429 ? 'Please wait a minute and try again.' : 'Could not send right now. Please try again.');
        Array.prototype.forEach.call(f.querySelectorAll('label, button, .centre-form-note'), function (el) { el.hidden = true; });
        ok.hidden = false;
      })
      .catch(function (e2) { err.textContent = e2.message; err.hidden = false; btn.disabled = false; });
  });
})();
</script>
</body>
</html>`;
}

function notFoundPage() {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page not found | Tutor Śālā</title><meta name="robots" content="noindex"><link rel="stylesheet" href="/css/app.css"></head>
<body class="centre-page-body"><main class="centre-page"><h1 class="centre-name">This page isn't available</h1>
<p>The centre may have changed its link or is no longer listed.</p>
<p><a class="btn btn-primary" href="/#tuitions">Browse teachers and centres</a></p></main></body></html>`;
}

/** GET /api/public/centre-page/:slug */
export async function handleCentrePage(req, res, slug) {
  const wanted = decodeURIComponent(String(slug || '')).toLowerCase();
  const { body } = await listPublicCenters({ includeDemo: req.query?.demo === '1' });
  const centre = (body.centers || []).find((c) => String(c.slug || '').toLowerCase() === wanted || c.id === wanted);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (!centre) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(404).send(notFoundPage());
  }
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300');
  return res.status(200).send(renderCentrePage(centre));
}
