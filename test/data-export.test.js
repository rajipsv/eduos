// The "Download all my data" zip: the zip writer (read back and checked byte by byte),
// CSV flattening for Excel, and the files that go into the archive.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createZip, crc32 } from '../js/zip.js';
import { toCsv, buildExportFiles, buildExportZip, exportFileName } from '../js/data-export.js';
import { closureInfo, confirmsName, deleteAfterFor } from '../js/center-closure.js';

/** A minimal zip reader: walks the central directory and checks every local header and CRC. */
function readZip(bytes) {
  const buf = Buffer.from(bytes);
  const eocd = buf.length - 22;
  assert.equal(buf.readUInt32LE(eocd), 0x06054b50, 'end of central directory');
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  let p = buf.readUInt32LE(eocd + 16);
  assert.equal(p + cdSize, eocd, 'central directory ends where the end record starts');
  const entries = [];
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50, 'central header');
    assert.equal(buf.readUInt16LE(p + 10), 0, 'stored, no compression');
    const crc = buf.readUInt32LE(p + 16);
    const size = buf.readUInt32LE(p + 20);
    assert.equal(buf.readUInt32LE(p + 24), size);
    const nameLen = buf.readUInt16LE(p + 28);
    const extra = buf.readUInt16LE(p + 30);
    const comment = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);

    assert.equal(buf.readUInt32LE(offset), 0x04034b50, `local header of ${name}`);
    assert.equal(buf.readUInt32LE(offset + 14), crc);
    assert.equal(buf.readUInt32LE(offset + 18), size);
    const localName = buf.readUInt16LE(offset + 26);
    const localExtra = buf.readUInt16LE(offset + 28);
    assert.equal(buf.toString('utf8', offset + 30, offset + 30 + localName), name);
    const start = offset + 30 + localName + localExtra;
    const data = buf.subarray(start, start + size);
    assert.equal(crc32(data), crc, `CRC of ${name}`);
    entries.push({ name, data });
    p += 46 + nameLen + extra + comment;
  }
  return entries;
}

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
});

test('createZip writes an archive that reads back exactly', () => {
  const binary = new Uint8Array(70000).map((_, i) => (i * 7) & 0xff);
  const zip = createZip(
    [
      { name: 'a.txt', data: 'hello' },
      { name: 'नाम/उदाहरण.csv', data: 'ünïcödé ✓' },
      { name: 'empty.json', data: '' },
      { name: 'bin.dat', data: binary },
    ],
    { date: new Date(2026, 9, 31, 14, 30, 10) },
  );
  const entries = readZip(zip);
  assert.deepEqual(
    entries.map((e) => e.name),
    ['a.txt', 'नाम/उदाहरण.csv', 'empty.json', 'bin.dat'],
  );
  assert.equal(entries[0].data.toString('utf8'), 'hello');
  assert.equal(entries[1].data.toString('utf8'), 'ünïcödé ✓');
  assert.equal(entries[2].data.length, 0);
  assert.deepEqual(new Uint8Array(entries[3].data), binary);
  // The UTF-8 name flag and the DOS date (2026-10-31 14:30:10).
  const buf = Buffer.from(zip);
  assert.equal(buf.readUInt16LE(6) & 0x0800, 0x0800);
  assert.equal(buf.readUInt16LE(12), ((2026 - 1980) << 9) | (10 << 5) | 31);
  assert.equal(buf.readUInt16LE(10), (14 << 11) | (30 << 5) | 5);
});

// bsdtar reads zip files (it ships with Windows 10+ and macOS); GNU tar does not.
function findBsdtar() {
  const candidates = [
    process.env.SystemRoot ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : null,
    'bsdtar',
    'tar',
  ].filter(Boolean);
  for (const cmd of candidates) {
    const probe = spawnSync(cmd, ['--version'], { encoding: 'utf8' });
    if (probe.status === 0 && /bsdtar/i.test(probe.stdout)) return cmd;
  }
  return null;
}

test('an ordinary zip tool can list and extract the archive', (t) => {
  const tar = findBsdtar();
  if (!tar) return t.skip('bsdtar is not available');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tutorsala-zip-'));
  try {
    const file = path.join(dir, 'export.zip');
    fs.writeFileSync(file, createZip([{ name: 'data.json', data: '{"ok":true}' }, { name: 'students.csv', data: 'a,b\r\n' }]));
    const list = spawnSync(tar, ['-tf', 'export.zip'], { cwd: dir, encoding: 'utf8' });
    assert.equal(list.status, 0, list.stderr);
    assert.deepEqual(list.stdout.trim().split(/\r?\n/), ['data.json', 'students.csv']);
    const out = path.join(dir, 'out');
    fs.mkdirSync(out);
    const x = spawnSync(tar, ['-xf', path.join('..', 'export.zip')], { cwd: out, encoding: 'utf8' });
    assert.equal(x.status, 0, x.stderr);
    assert.equal(fs.readFileSync(path.join(out, 'data.json'), 'utf8'), '{"ok":true}');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('toCsv: BOM, CRLF, quoted fields, id first, nested values as JSON', () => {
  const csv = toCsv([
    { name: 'Aarav "AK" Shah', id: 's1', fees: 1500, active: true, batchIds: ['b1', 'b2'], meta: { a: 1 } },
    { id: 's2', name: 'Line\nbreak, comma', phone: '+91 98765 43210', note: null },
  ]);
  assert.ok(csv.startsWith('﻿'), 'UTF-8 byte-order mark for Excel');
  assert.ok(csv.endsWith('\r\n'));
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines[0], '"id","name","fees","active","batchIds","meta","phone","note"');
  assert.equal(lines[1], '"s1","Aarav ""AK"" Shah","1500","true","[""b1"",""b2""]","{""a"":1}","",""');
  assert.equal(lines[2], '"s2","Line\nbreak, comma","","","","","+91 98765 43210",""');
  assert.equal(toCsv([]), '﻿\r\n');
});

test('toCsv: text that a spreadsheet would run as a formula is neutralised', () => {
  const csv = toCsv([{ id: 'x', a: '=HYPERLINK("http://evil")', b: '@SUM(1)', c: '-5', d: '+cmd|calc', e: 7 }]);
  const row = csv.slice(1).split('\r\n')[1];
  assert.equal(row, '"x","\'=HYPERLINK(""http://evil"")","\'@SUM(1)","-5","\'+cmd|calc","7"');
});

const sample = {
  format: 'tutorsala-export',
  exportedAt: '2026-10-31T10:00:00.000Z',
  center: { id: 'c1', name: 'Bright Minds', slug: 'bright-minds' },
  users: [{ id: 'u1', name: 'Admin', email: 'a@x.in', role: 'center_admin' }],
  inquiries: [],
  collections: { students: [{ id: 's1', name: 'A' }], 'odd/name': [{ id: 'z' }] },
};

test('buildExportFiles: data.json plus one CSV per collection', () => {
  const files = buildExportFiles(sample);
  const names = files.map((f) => f.name);
  assert.deepEqual(names, ['README.txt', 'data.json', 'center.csv', 'users.csv', 'inquiries.csv', 'students.csv', 'odd_name.csv']);
  assert.deepEqual(JSON.parse(files[1].data), sample);
  assert.match(files.find((f) => f.name === 'students.csv').data, /"s1","A"/);
});

test('buildExportZip names the file after the center and the day', () => {
  const { name, bytes } = buildExportZip(sample, new Date(2026, 9, 31, 12));
  assert.equal(name, 'tutorsala-bright-minds-2026-10-31.zip');
  assert.equal(readZip(bytes).length, 7);
  assert.equal(exportFileName({ name: 'Sri Vidya  Academy!' }, new Date(2026, 0, 5, 12)), 'tutorsala-sri-vidya-academy-2026-01-05.zip');
  assert.equal(exportFileName(null, new Date(2026, 0, 5, 12)), 'tutorsala-center-2026-01-05.zip');
});

test('closure rules: 90 days, reopen before, delete after', () => {
  const closedAt = '2026-01-01T00:00:00.000Z';
  assert.equal(deleteAfterFor(closedAt), '2026-04-01T00:00:00.000Z');
  const center = { status: 'closed', closedAt, deleteAfter: deleteAfterFor(closedAt) };
  assert.deepEqual(closureInfo(center, new Date('2026-03-31T23:59:00Z')), {
    closed: true, closedAt, deleteAfter: '2026-04-01T00:00:00.000Z', canReopen: true, canPurge: false,
  });
  const later = closureInfo(center, new Date('2026-04-01T00:00:00Z'));
  assert.equal(later.canReopen, false);
  assert.equal(later.canPurge, true);
  assert.equal(closureInfo({ status: 'active' }).canPurge, false);
  assert.ok(confirmsName('  bright   MINDS ', 'Bright Minds'));
  assert.ok(!confirmsName('', ''));
  assert.ok(!confirmsName('Bright', 'Bright Minds'));
});
