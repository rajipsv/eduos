// "List my centre free" page: saves the listing to Tutor Śālā (POST /api/leads, kind "listing").
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign'];

const ERRORS = {
  missing_fields: 'Please fill in the fields marked * and tick the agreement box.',
  invalid_mode: 'Please choose how you teach.',
  invalid_phone: 'Please enter a WhatsApp number with at least 10 digits.',
  invalid_email: 'Please check the email address.',
  invalid_link: 'The sample class link should start with https://',
};

function showError(message) {
  const el = document.querySelector('.form__error');
  el.textContent = message;
  el.hidden = !message;
}

async function handleSubmit(event) {
  event.preventDefault();
  showError('');
  const form = event.currentTarget;
  if (!form.reportValidity()) return;

  const btn = form.querySelector('.form__submit');
  const label = btn.querySelector('span');
  const original = label.textContent;
  btn.disabled = true;
  label.textContent = 'Saving…';

  const data = Object.fromEntries(new FormData(form).entries());
  try {
    const res = await fetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 429) showError(`Please wait ${body.retryAfterSec || 45} seconds and try again.`);
      else showError(ERRORS[body.error] || 'Could not save right now. Please try again, or message us on WhatsApp.');
      return;
    }
    form.classList.add('is-submitted');
    form.querySelector('.form__success').classList.add('is-visible');
    form.querySelector('.form__success').focus?.();
  } catch {
    showError('No connection. Please check your internet and try again.');
  } finally {
    btn.disabled = false;
    label.textContent = original;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const params = new URLSearchParams(window.location.search);
  UTM_KEYS.forEach((key) => {
    const input = document.querySelector(`input[name="${key}"]`);
    if (input && params.get(key)) input.value = params.get(key);
  });
  document.getElementById('listing-form')?.addEventListener('submit', handleSubmit);
});
