// Class meeting links: one link per batch, optional per-class override, no made-up links.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isGeneratedMeetingLink,
  cleanMeetingLink,
  sessionJoinLink,
  applyBatchMeetingLink,
  joinButtonHtml,
} from '../js/meeting-rules.js';

const FAKE_ZOOM = 'https://zoom.us/j/4829103756?pwd=123456';
const FAKE_MEET = 'https://meet.google.com/abc-defg-hij';
const REAL_ZOOM = 'https://us05web.zoom.us/j/81195516350?pwd=AbCdEf';

test('recognises the old placeholder links', () => {
  assert.equal(isGeneratedMeetingLink(FAKE_ZOOM), true);
  assert.equal(isGeneratedMeetingLink(FAKE_MEET), true);
  assert.equal(isGeneratedMeetingLink('https://teams.microsoft.com/l/meetup-join/19%3Ameeting_12345678'), true);
  assert.equal(isGeneratedMeetingLink(REAL_ZOOM), false);
  assert.equal(isGeneratedMeetingLink(''), false);
});

test('cleans pasted links and rejects non-https', () => {
  assert.equal(cleanMeetingLink(`  ${REAL_ZOOM} `), REAL_ZOOM);
  assert.equal(cleanMeetingLink(''), '');
  assert.equal(cleanMeetingLink('zoom.us/j/123'), null);
  assert.equal(cleanMeetingLink('javascript:alert(1)'), null);
});

test('placeholder links are hidden unless a person entered them', () => {
  assert.equal(sessionJoinLink({ meetingLink: FAKE_ZOOM }), '');
  assert.equal(sessionJoinLink({ meetingLink: FAKE_MEET, meetingLinkSet: true }), FAKE_MEET);
  assert.equal(sessionJoinLink({ meetingLink: REAL_ZOOM }), REAL_ZOOM);
  assert.equal(sessionJoinLink({}), '');
  assert.equal(sessionJoinLink(null), '');
});

test('batch link fills every class except ones with their own link', () => {
  const out = applyBatchMeetingLink(
    [
      { id: 1, meetingLink: FAKE_ZOOM },
      { id: 2, meetingLink: 'https://meet.google.com/xyz', meetingLinkCustom: true, meetingLinkSet: true },
    ],
    REAL_ZOOM,
  );
  assert.equal(sessionJoinLink(out[0]), REAL_ZOOM);
  assert.equal(sessionJoinLink(out[1]), 'https://meet.google.com/xyz');
  const cleared = applyBatchMeetingLink([{ id: 1, meetingLink: REAL_ZOOM, meetingLinkSet: true }], '');
  assert.equal(sessionJoinLink(cleared[0]), '');
});

test('join button only when there is a link', () => {
  assert.match(joinButtonHtml({ meetingLink: REAL_ZOOM }, 'Join Class'), /href="https:\/\/us05web\.zoom\.us/);
  assert.match(joinButtonHtml({ meetingLink: FAKE_ZOOM }), /No meeting link yet/);
});
