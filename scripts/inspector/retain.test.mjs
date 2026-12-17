import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { publish } from './publish.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const day = 86400000;
const stamp = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

test('Pages retains authenticated files across multiple deployments without replacing the current index', {
  skip: process.platform === 'win32' && 'The Pages runner uses POSIX zip and unzip tools',
}, async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'inspector-rollover-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const trusted = publicKey.export({ format: 'jwk' }).x;
  const directory = join(cwd, 'signed-packs');
  await publish(directory, privateKey, trusted);
  const current = await readFile(join(directory, 'index.json'));

  // Model a version that disappeared from the current review. Only signed paths should survive.
  const version = '3.17.7';
  const data = Buffer.from(JSON.stringify({ version }));
  const sha256 = digest(data);
  const file = `${version}/${sha256}.json`;
  const previous = join(cwd, 'previous');
  await mkdir(join(previous, version), { recursive: true });
  await mkdir(join(previous, 'signatures'));
  await writeFile(join(previous, 'extra.html'), 'must not be published');
  async function archive(id, expiresIn, corruption, signer = privateKey, issuedAt = stamp(Date.now() + expiresIn - 14 * day)) {
    const index = Buffer.from(JSON.stringify({
      issuedAt, expiresAt: stamp(Date.now() + expiresIn),
      packs: [{ version, sha256, bytes: data.length }],
    }));
    const signature = sign(null, index, signer);
    if (corruption === 'signature') signature[0] ^= 1;
    const path = `signatures/${digest(index)}.sig`;
    await writeFile(join(previous, path), signature);
    await writeFile(join(previous, file), corruption === 'pack' ? 'wrong' : data);
    await writeFile(join(previous, 'index.json'), index);
    execFileSync('zip', ['-q', join(cwd, id + '.zip'), 'index.json', path, file, 'extra.html'], { cwd: previous });
    return { path, signature };
  }

  // Use the same zip reader and paginated artifact listing as the Ubuntu workflow.
  await writeFile(join(cwd, 'gh'), `#!/bin/sh
set -eu
case "$2" in
  'repos/demo/docs/actions/artifacts?name=signed-inspector-packs&per_page=100')
    test "$3 $4" = '--paginate --slurp'
    cat pages.json ;;
  repos/demo/docs/actions/artifacts/*/zip)
    archive=\${2%/zip}
    cat "\${archive##*/}.zip" ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
  const artifact = id => ({
    id, created_at: new Date().toISOString(),
    workflow_run: { head_branch: 'main', head_repository_id: 1, repository_id: 1 },
  });
  async function stage(entries, previousKey = '') {
    await writeFile(join(cwd, 'pages.json'), JSON.stringify(entries.map(entry => ({ artifacts: [entry] }))));
    return spawnSync(process.execPath, [join(import.meta.dirname, 'retain.mjs')], {
      cwd, encoding: 'utf8', timeout: 10000,
      env: {
        PATH: cwd + ':' + process.env.PATH, GITHUB_REPOSITORY: 'demo/docs',
        INSPECTOR_DEMO_PUBLIC_KEY: trusted, CURRENT_ARTIFACT_ID: '10',
        INSPECTOR_DEMO_PREVIOUS_PUBLIC_KEY: previousKey,
      },
    });
  }

  const recent = await archive(1, day);
  const withinSkew = await archive(2, -day / 2);
  const expired = await archive(3, -2 * day);
  const result = await stage([artifact(10), { ...artifact(9), expired: true },
    { ...artifact(8), workflow_run: { head_branch: 'main', head_repository_id: 2, repository_id: 1 } },
    artifact(1), artifact(2), artifact(3)]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(await readFile(join(directory, 'index.json')), current);
  assert.deepEqual(await readFile(join(directory, file)), data);
  for (const { path, signature } of [recent, withinSkew]) {
    assert.deepEqual(await readFile(join(directory, path)), signature);
  }
  await assert.rejects(readFile(join(directory, expired.path)), { code: 'ENOENT' });
  assert.ok(!(await readdir(directory)).includes('extra.html'));

  const old = generateKeyPairSync('ed25519');
  const previousKey = old.publicKey.export({ format: 'jwk' }).x;
  const rotated = await archive(6, 2 * day, undefined, old.privateKey);
  assert.match((await stage([artifact(6)])).stderr, /Invalid previous Inspector signature/);
  const rollover = await stage([artifact(1), artifact(6)], previousKey);
  assert.equal(rollover.status, 0, rollover.stderr);
  assert.deepEqual(await readFile(join(directory, rotated.path)), rotated.signature);

  await archive(7, 3 * day, undefined, generateKeyPairSync('ed25519').privateKey);
  assert.match((await stage([artifact(7)], previousKey)).stderr, /Invalid previous Inspector signature/);

  // A previous key must never replace the signature on the current index.
  const path = `signatures/${digest(current)}.sig`;
  const signature = await readFile(join(directory, path));
  await writeFile(join(previous, 'index.json'), current);
  await writeFile(join(previous, path), sign(null, current, old.privateKey));
  execFileSync('zip', ['-q', join(cwd, '8.zip'), 'index.json', path], { cwd: previous });
  const duplicate = await stage([artifact(8)], previousKey);
  assert.equal(duplicate.status, 0, duplicate.stderr);
  assert.deepEqual(await readFile(join(directory, path)), signature);

  await archive(4, day, 'signature');
  assert.match((await stage([artifact(4)])).stderr, /Invalid previous Inspector signature/);
  await archive(5, day, 'pack');
  assert.match((await stage([artifact(5)])).stderr, /Corrupt previous Inspector pack/);
});

test('Pages stops before publishing an index that is not issued after every earlier signed index', {
  skip: process.platform === 'win32' && 'The Pages runner uses POSIX zip and unzip tools',
}, async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'inspector-order-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const issued = Date.parse('2026-12-16T12:13:14.500Z');
  await publish(join(cwd, 'signed-packs'), privateKey, publicKey.export({ format: 'jwk' }).x, issued);
  const current = JSON.parse(await readFile(join(cwd, 'signed-packs', 'index.json')));

  // Retention runs at the real time, so keep the earlier indexes unexpired.
  const expiresAt = stamp(Date.now() + 2 * day);
  async function stagePrevious(issuedAt) {
    const index = Buffer.from(JSON.stringify({ ...current, issuedAt, expiresAt, packs: [] }));
    const path = `signatures/${digest(index)}.sig`;
    const previous = join(cwd, 'previous');
    await rm(previous, { recursive: true, force: true });
    await mkdir(join(previous, 'signatures'), { recursive: true });
    await writeFile(join(previous, 'index.json'), index);
    await writeFile(join(previous, path), sign(null, index, privateKey));
    await rm(join(cwd, '1.zip'), { force: true });
    execFileSync('zip', ['-q', join(cwd, '1.zip'), 'index.json', path], { cwd: previous });
    await writeFile(join(cwd, 'gh'), `#!/bin/sh
case "$2" in
  *'artifacts?name='*) echo '[{"artifacts":[{"id":1,"created_at":"${new Date().toISOString()}","workflow_run":{"head_branch":"main","head_repository_id":1,"repository_id":1}}]}]' ;;
  */1/zip) cat 1.zip ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
    return spawnSync(process.execPath, [join(import.meta.dirname, 'retain.mjs')], {
      cwd, encoding: 'utf8', timeout: 10000,
      env: {
        PATH: cwd + ':' + process.env.PATH, GITHUB_REPOSITORY: 'demo/docs', CURRENT_ARTIFACT_ID: '10',
        INSPECTOR_DEMO_PUBLIC_KEY: publicKey.export({ format: 'jwk' }).x,
      },
    });
  }

  const earlier = await stagePrevious('2026-12-16T12:13:13Z');
  assert.equal(earlier.status, 0, earlier.stderr);
  for (const issuedAt of ['2026-12-16T12:13:14Z', '2026-12-23T04:23:00Z']) {
    assert.match((await stagePrevious(issuedAt)).stderr, /issued at 2026-12-16T12:13:14Z, not after/);
  }
  assert.match((await stagePrevious(undefined)).stderr, /Invalid previous Inspector issue time/);
});
