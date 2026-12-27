// What the oldest Node the package supports is held to in CI, in place of the
// suite: every entry point imports, and a rectangle drawn through the client
// reads back from node-x11's in-process X server. No display needed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import xserver from 'x11/lib/xserver/index.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const entries = Object.keys(pkg.exports).filter((key) => key !== './package.json');
for (const key of entries) await import(pkg.name + key.slice(1));

const { createClient, StaticFontSource } = await import(pkg.name);
const server = xserver.createServer({ width: 64, height: 64 });
const [serverEnd, clientEnd] = xserver.createStreamPair();
server.addClientStream(serverEnd);
const app = await createClient({ stream: clientEnd, fontSource: new StaticFontSource() });

const pixmap = app.createPixmap({ width: 16, height: 16, depth: 24 });
const ctx = pixmap.getContext('2d');
ctx.fillStyle = 'red';
ctx.fillRect(0, 0, 16, 16);
const { data } = await ctx.getImageData(0, 0, 16, 16);
assert.deepEqual([...data.slice(0, 3)], [255, 0, 0]);
app.X.terminate();

console.log(`smoke: ${entries.length} entry points on ${process.version}`);
