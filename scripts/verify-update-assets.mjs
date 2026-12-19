import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';

const output = process.argv[2] || 'release';
const { version, productName } = JSON.parse(readFileSync('package.json', 'utf8'));
const manifest = load(readFileSync(join(output, 'latest.yml'), 'utf8'));
const installer = `${productName}.Setup.${version}.exe`;
const portable = `${productName}.${version}.exe`;

if (process.env.BUILD_TAG) assert.equal(process.env.BUILD_TAG, `v${version}`);
assert.equal(manifest.version, version);
assert.equal(manifest.path, installer);
assert.deepEqual(manifest.files.map((file) => file.url), [installer]);
const [entry] = manifest.files;
const installerPath = join(output, installer);
assert.equal(entry.size, statSync(installerPath).size);
const sha512 = createHash('sha512');
for await (const chunk of createReadStream(installerPath)) sha512.update(chunk);
assert.equal(entry.sha512, sha512.digest('base64'));
assert.equal(manifest.sha512, entry.sha512);
assert.ok(statSync(join(output, `${installer}.blockmap`)).size > 0);
assert.ok(statSync(join(output, portable)).size > 0);
console.log(`Update assets verified for ${version}`);
