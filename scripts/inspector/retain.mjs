// Run on the Pages build runner without the signing key. Each Actions artifact contains one
// publication. Never extract an archive into the site or replace the new index with an old one.
import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const day = 86400000;
const now = Date.now();
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function publicKey(x) {
  const key = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x } });
  if (key.export({ format: 'jwk' }).x !== x) throw new Error('Invalid Inspector public key');
  return key;
}

const keys = [publicKey(process.env.INSPECTOR_DEMO_PUBLIC_KEY)];
const previous = process.env.INSPECTOR_DEMO_PREVIOUS_PUBLIC_KEY;
if (previous) keys.push(publicKey(previous));
const current = await readFile('signed-packs/index.json');
// Fixed-width UTC stamps sort in time order, so they compare as strings.
const stampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const currentIssuedAt = JSON.parse(current).issuedAt;
if (!stampPattern.test(currentIssuedAt)) throw new Error('Invalid Inspector issue time');

const endpoint = `repos/${process.env.GITHUB_REPOSITORY}/actions/artifacts`;
const api = (...args) => execFileSync('gh', ['api', ...args], { maxBuffer: 8 * 1024 * 1024 });

async function retain(archive) {
  const read = path => execFileSync('unzip', ['-p', archive, path], { maxBuffer: 65536 });
  const index = read('index.json');
  const path = `signatures/${digest(index)}.sig`;
  const signature = read(path);
  if (!keys.some(key => verify(null, index, key, signature))) {
    throw new Error('Invalid previous Inspector signature');
  }
  // Identical index bytes share a signature path. Keep the current signing key's signature.
  if (index.equals(current)) return;

  // Inspector refuses an index issued before the last one it verified, or at the same second with other bytes.
  // Stop here rather than publish an index that clients would refuse as replayed.
  const { issuedAt, expiresAt, packs } = JSON.parse(index);
  if (!stampPattern.test(issuedAt)) throw new Error('Invalid previous Inspector issue time');
  if (issuedAt >= currentIssuedAt) throw new Error(`Inspector index issued at ${currentIssuedAt}, not after ${issuedAt}`);

  // Inspector accepts a one-day clock difference after the 14-day publication window.
  if (Date.parse(expiresAt) + day <= now) return;
  for (const { version, sha256, bytes } of packs) {
    if (!/^\d+\.\d+\.\d+$/.test(version) || !/^[a-f0-9]{64}$/.test(sha256)) throw new Error('Invalid pack path');
    const file = `${version}/${sha256}.json`;
    const data = read(file);
    if (data.length !== bytes || digest(data) !== sha256) throw new Error('Corrupt previous Inspector pack');
    await mkdir(join('signed-packs', version), { recursive: true });
    await writeFile(join('signed-packs', file), data);
  }
  await writeFile(join('signed-packs', path), signature);
}

const pages = JSON.parse(api(`${endpoint}?name=signed-inspector-packs&per_page=100`, '--paginate', '--slurp'));
const temp = await mkdtemp(join(tmpdir(), 'inspector-history-'));
try {
  const archive = join(temp, 'publication.zip');
  for (const { artifacts } of pages) {
    for (const { id, workflow_run: run, created_at, expired } of artifacts) {
      if (expired || Date.parse(created_at) + 15 * day <= now) continue;
      if (run?.head_branch !== 'main' || run.head_repository_id !== run.repository_id) continue;
      if (String(id) === process.env.CURRENT_ARTIFACT_ID) continue;
      await writeFile(archive, api(`${endpoint}/${id}/zip`));
      await retain(archive);
    }
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
