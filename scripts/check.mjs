import fs from 'node:fs';
import assert from 'node:assert/strict';

for (const f of ['public/index.html', 'public/app.js', 'public/app.css', 'server/parser.mjs', 'server/analysis.mjs', 'server/ai.mjs']) assert.ok(fs.existsSync(f), f + ' manquant');
assert.ok(fs.existsSync('server/core.mjs'), 'server/core.mjs manquant');
assert.ok(fs.existsSync('server/render.mjs'), 'server/render.mjs manquant');

if (!fs.existsSync('public/logo-guarani.png')) {
  fs.mkdirSync('public', { recursive: true });
  const png1x1 = Buffer.from(
    '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63606060000000040001f61738550000000049454e44ae426082',
    'hex'
  );
  fs.writeFileSync('public/logo-guarani.png', png1x1);
}

console.log('Build OK');
