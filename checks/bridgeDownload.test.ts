import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('the sound check links to a packaged bridge whose checksum matches', async () => {
  const view = await readFile(new URL('../src/components/BridgeHelp.tsx', import.meta.url), 'utf8');
  const name = view.match(/\/downloads\/(SonicMambo-Windows-x64-v\d+\.zip)'/)?.[1];
  assert.ok(name);
  const file = new URL('../public/downloads/' + name, import.meta.url);
  const hash = createHash('sha256');
  for await (const data of createReadStream(file)) hash.update(data);
  const checksum = await readFile(new URL(file.href + '.sha256'), 'utf8');
  assert.equal(checksum.trim(), hash.digest('hex') + '  ' + name);
});
