import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { publish } from './publish.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const trusted = publicKey.export({ format: 'jwk' }).x;

test('the signed index covers only reviewed demo packs and expires after 14 days', async t => {
  const root = await mkdtemp(join(tmpdir(), 'inspector-demo-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'packs');
  await assert.rejects(publish(directory, privateKey, 'wrong-key'), /signing key/);
  await publish(directory, privateKey, trusted, Date.parse('2026-12-13T12:34:56.999Z'));
  const index = await readFile(join(directory, 'index.json'));
  const signature = await readFile(join(directory, 'signatures', digest(index) + '.sig'));
  assert.ok(verify(null, index, publicKey, signature));
  const { issuedAt, expiresAt, packs } = JSON.parse(index);
  assert.equal(issuedAt, '2026-12-13T12:34:56Z');
  assert.equal(expiresAt, '2026-12-27T12:34:56Z');
  const expected = JSON.parse(await readFile(new URL('reviewed.json', import.meta.url)));
  assert.deepEqual(packs.map(pack => pack.version), expected.map(pack => pack.version));
  for (const [i, entry] of packs.entries()) {
    const bytes = await readFile(join(directory, entry.version, entry.sha256 + '.json'));
    assert.equal(bytes.length, entry.bytes);
    assert.equal(digest(bytes), entry.sha256);
    assert.deepEqual(JSON.parse(bytes), expected[i]);
  }
  await assert.rejects(publish(directory, privateKey, trusted), { code: 'EEXIST' });
});
