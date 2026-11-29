// Class meeting links. Each batch has one link the centre pastes (their Zoom or Meet room);
// a single class can override it. Tutorsala never makes up a link.
import { esc, safeUrl } from './html.js';

// Older versions filled classes with random placeholder links in these shapes. They lead to
// "meeting not found", so they are ignored unless a person entered them.
const GENERATED_LINK_PATTERNS = [
  /^https:\/\/zoom\.us\/j\/\d{10}\?pwd=\d{6}$/,
  /^https:\/\/teams\.microsoft\.com\/l\/meetup-join\/19%3Ameeting_\d{8}$/,
  /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/,
];

export function isGeneratedMeetingLink(url) {
  const u = String(url || '').trim();
  return GENERATED_LINK_PATTERNS.some((re) => re.test(u));
}

/** A pasted link, trimmed. Returns '' for empty input and null when it is not an https link. */
export function cleanMeetingLink(input) {
  const u = String(input || '').trim();
  if (!u) return '';
  return /^https:\/\/[^\s]+$/i.test(u) ? u : null;
}

/** The link to join this class, or '' when none has been added. */
export function sessionJoinLink(session) {
  const link = String(session?.meetingLink || '').trim();
  if (!link) return '';
  if (session.meetingLinkSet || session.meetingLinkCustom) return link;
  return isGeneratedMeetingLink(link) ? '' : link;
}

/** Puts the batch link on every class that has no link of its own. */
export function applyBatchMeetingLink(sessions, batchLink) {
  const link = String(batchLink || '').trim();
  return (sessions || []).map((s) =>
    s.meetingLinkCustom ? s : { ...s, meetingLink: link, meetingLinkSet: Boolean(link) },
  );
}

/** A Join button when the class has a link, otherwise a quiet "No meeting link yet". */
export function joinButtonHtml(session, label = 'Join', cls = 'btn btn-sm btn-primary') {
  const link = sessionJoinLink(session);
  if (!link) return '<span class="meta" style="color:var(--text-muted)">No meeting link yet</span>';
  return `<a href="${safeUrl(link)}" target="_blank" rel="noopener" class="${esc(cls)}">${esc(label)}</a>`;
}
