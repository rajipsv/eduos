// The test site (Vercel preview) uses a copy of live data, so it must not email real people.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canEmailRecipient, deploymentEnv } from '../server/env.js';

function withEnv(values, fn) {
  const keys = ['VERCEL_ENV', 'EMAIL_TEST_RECIPIENTS'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, values);
  try {
    return fn();
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

test('live and local sites email anyone', () => {
  withEnv({}, () => {
    assert.equal(deploymentEnv(), 'development');
    assert.equal(canEmailRecipient('parent@example.com'), true);
  });
  withEnv({ VERCEL_ENV: 'production' }, () => assert.equal(canEmailRecipient('parent@example.com'), true));
});

test('the test site emails only the listed test recipients', () => {
  withEnv({ VERCEL_ENV: 'preview' }, () => assert.equal(canEmailRecipient('parent@example.com'), false));
  withEnv({ VERCEL_ENV: 'preview', EMAIL_TEST_RECIPIENTS: 'me@tutorsala.com, Tester@Example.com' }, () => {
    assert.equal(canEmailRecipient('tester@example.com'), true);
    assert.equal(canEmailRecipient('me@tutorsala.com'), true);
    assert.equal(canEmailRecipient('parent@example.com'), false);
  });
});

test('the home page marks any non-live host as the test site', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const re = new RegExp(html.match(/!\/(\^\(www[^/]+)\/\.test\(location\.hostname\)/)[1]);
  for (const live of ['www.tutorsala.com', 'tutorsala.com', 'localhost', '127.0.0.1']) assert.ok(re.test(live), live);
  for (const other of ['eduos-git-staging-raj.vercel.app', 'tutorsala.com.evil.io']) assert.ok(!re.test(other), other);
});
