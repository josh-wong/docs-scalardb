import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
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

async function checkPublisherCli(t, script) {
  const cwd = await mkdtemp(join(tmpdir(), 'inspector-cli-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const run = env => spawnSync(process.execPath, [script], { cwd, env, encoding: 'utf8', timeout: 10000 });

  const missing = run({ INSPECTOR_DEMO_PUBLIC_KEY: trusted });
  assert.equal(missing.status, 1, 'Publishing without a signing key must fail');

  const signed = run({
    INSPECTOR_DEMO_PUBLIC_KEY: trusted,
    INSPECTOR_DEMO_SIGNING_KEY: privateKey.export({ format: 'pem', type: 'pkcs8' }),
  });
  assert.equal(signed.status, 0, signed.stderr);
  const directory = join(cwd, 'signed-packs');
  const index = await readFile(join(directory, 'index.json'));
  const signature = await readFile(join(directory, 'signatures', digest(index) + '.sig'));
  assert.ok(verify(null, index, publicKey, signature));
}

const publisher = join(import.meta.dirname, 'publish.mjs');
test('the publisher CLI requires a key and writes a signed index', t => checkPublisherCli(t, publisher));

test('the publisher CLI also checks and signs through a symlink', async t => {
  const root = await mkdtemp(join(tmpdir(), 'inspector-link-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const link = join(root, 'publish.mjs');
  try {
    await symlink(publisher, link);
  } catch (error) {
    if (process.platform === 'win32' && error.code === 'EPERM') return t.skip('File symlinks require Windows privileges');
    throw error;
  }
  await checkPublisherCli(t, link);
});
