// Rules for the platform owner's school outreach (CBSE schools): message text, WhatsApp
// numbers and the daily limit. Shared by the browser and the server; no DOM, no database.

/** At most this many schools are marked contacted per day (India time), to protect the WhatsApp number. */
export const DAILY_SCHOOL_LIMIT = 20;

export const DEFAULT_SCHOOL_MESSAGE = `Dear {principal},
I'm Rajeshwari. I bring 22 years of experience in IT, building and delivering the systems that large companies depend on every day. What I do best is find what wastes people's time and optimize it.
I'm now focusing on schools, I want to understand the real challenges from the people who run them: what still takes too much time, what your current systems don't handle well, and what you wish worked better.
I'd value 15 minutes of your time to hear about {school}'s experience. There's nothing to buy. I simply want to learn from you.
Would you be available for a short call this week?
Warm regards,
Rajeshwari`;

const HONORIFICS = /^(mr|mrs|ms|miss|dr|sri|smt|shri|rev|fr|sr|br)\.?\s+/i;

/** "MRS. K SUNITHA RAO" -> "Mrs. K Sunitha Rao"; empty -> "Principal". */
export function principalName(raw) {
  const s = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s || /^(na|n\/a|nil|-|\.)$/i.test(s)) return 'Principal';
  const title = (w) =>
    w.length <= 2 && w === w.toUpperCase() ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  const m = s.match(HONORIFICS);
  const rest = m ? s.slice(m[0].length) : s;
  const head = m ? `${m[1].charAt(0).toUpperCase()}${m[1].slice(1).toLowerCase()}. ` : '';
  return head + rest.split(' ').map(title).join(' ');
}

/** "ST. JOHN'S SCHOOL" -> "St. John's School". */
export function schoolName(raw) {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/(^|[\s(./-])([a-z])/g, (_, p, c) => p + c.toUpperCase());
}

/** Fill {principal} and {school} in the owner's message. */
export function schoolMessage(template, school) {
  return String(template || DEFAULT_SCHOOL_MESSAGE)
    .replaceAll('{principal}', principalName(school?.principal))
    .replaceAll('{school}', schoolName(school?.name) || 'your school');
}

/** First usable Indian mobile in a field like "9876543210, 040-2345678" -> "919876543210" or "". */
export function schoolMobile(raw) {
  for (const part of String(raw || '').split(/[,;/|\n]+/)) {
    let d = part.replace(/\D/g, '');
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    if (d.length === 10 && /^[6-9]/.test(d)) return `91${d}`;
  }
  return '';
}

/** Start of today in India (UTC+5:30), as a Date, for the daily limit. */
export function indiaDayStart(now = new Date()) {
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  const start = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 330 * 60 * 1000;
  return new Date(start);
}
