// The demo publisher runs independently of Docusaurus and its dependencies.
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Review this digest alongside reviewed.json from Inspector's scripts/prepare-demo-packs.mjs.
// Never sign files from the static fixtures or the documentation build.
const approved = '41cdb76d24189469f07ef550f13dcdf5847cb7cb01d2a753c0d489dd2ae1646a';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const stamp = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

export async function publish(directory, privateKey, publicKey, now = Date.now()) {
  if (privateKey.asymmetricKeyType !== 'ed25519' || createPublicKey(privateKey).export({ format: 'jwk' }).x !== publicKey) {
    throw new Error('Expected the configured Inspector demo signing key');
  }
  const data = await readFile(new URL('reviewed.json', import.meta.url));
  if (digest(data) !== approved) throw new Error('Unreviewed Inspector packs');
  const reviewed = JSON.parse(data);
  if (!reviewed.length || reviewed.length > 50) throw new Error('Invalid pack count');

  // Start in a new directory. The workflow publishes the complete directory in one Pages deployment.
  await mkdir(directory);
  const packs = [];
  for (const pack of reviewed) {
    const { version, schema } = pack;
    const bytes = json(pack);
    if (!/^\d+\.\d+\.\d+$/.test(version) || schema !== 1 || bytes.length > 65536) throw new Error('Invalid pack');
    const sha256 = digest(bytes);
    await mkdir(join(directory, version));
    await writeFile(join(directory, version, sha256 + '.json'), bytes);
    packs.push({ version, schema, sha256, bytes: bytes.length });
  }
  const index = json({
    schema: 1, kind: 'scalardb-inspector-pack-index',
    issuedAt: stamp(now), expiresAt: stamp(now + 14 * 86400000), packs,
  });
  await mkdir(join(directory, 'signatures'));
  await writeFile(join(directory, 'signatures', digest(index) + '.sig'), sign(null, index, privateKey));
  await writeFile(join(directory, 'index.json'), index);
}

function isMain() {
  if (import.meta.main !== undefined) return import.meta.main;

  // Node.js 24.0 and 24.1 keep symlinks in argv but resolve them in the module URL.
  const entry = process.argv[1];
  return entry !== undefined && existsSync(entry) && realpathSync(entry) === realpathSync(import.meta.filename);
}

if (isMain()) {
  const privateKey = createPrivateKey(process.env.INSPECTOR_DEMO_SIGNING_KEY);
  await publish('signed-packs', privateKey, process.env.INSPECTOR_DEMO_PUBLIC_KEY);
}
