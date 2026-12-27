/**
 * Tries the finished app on the computer this runs on:   node try/try.mjs <the app's program> <folder for the results>
 * Converts the files in samples.json with the app's own self-test, looks at every result, then opens the window, takes a picture of it and
 * asks it to reach the internet, which it must refuse.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, openSync, readFileSync, readSync, closeSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { _electron } from 'playwright-core';

const [program, folder] = process.argv.slice(2).map((p) => path.resolve(p));
const here = import.meta.dirname;
const files = path.join(folder, 'files');
mkdirSync(files, { recursive: true });
const samples = JSON.parse(readFileSync(path.join(here, 'samples.json'), 'utf8'));
await Promise.all([...new Map(samples.map((s) => [s.file, s])).values()].map(async (s) => {
  const to = path.join(files, s.file);
  if (!s.url) return cpSync(path.join(here, 'samples', s.file), to);
  if (existsSync(to)) return;
  const data = Buffer.from(await (await fetch(s.url)).arrayBuffer());
  // Project Gutenberg makes its books again now and then, so theirs has no checksum.
  if (s.sha256 && createHash('sha256').update(data).digest('hex') !== s.sha256) return console.log(`${s.file}: the download changed, left out`);
  writeFileSync(to, data);
}));
const jobs = samples.filter((s) => existsSync(path.join(files, s.file))).map((s) => ({ path: path.join(files, s.file), to: s.to }));
writeFileSync(path.join(folder, 'jobs.json'), JSON.stringify(jobs));

// How each kind of result begins.
const START = { pdf: '%PDF', docx: 'PK', xlsx: 'PK', odt: 'PK', zip: 'PK', epub: 'PK', '7z': '7z', png: '\x89PNG', jpg: '\xff\xd8', gif: 'GIF8', woff2: 'wOF2', webm: '\x1aE\xdf\xa3', ttf: '\x00\x01\x00\x00' };
const began = Date.now();
const results = path.join(folder, 'results.json');
await new Promise((done) => {
  const child = execFile(program, [`--user-data-dir=${path.join(folder, 'profile-1')}`, '--self-test', path.join(folder, 'jobs.json'), results], { timeout: 25 * 60_000, maxBuffer: 1 << 28 }, (error, _out, err) => {
    if (error) console.log('The app ended with:', error.message.slice(0, 500), err.slice(-1500));
    done();
  });
  child.on('error', () => {});
});
const list = existsSync(results) ? JSON.parse(readFileSync(results, 'utf8')) : [];
let bad = jobs.length - list.length;
for (const r of list) {
  const name = path.basename(r.path);
  // A workbook with several sheets becomes a folder with a file for each.
  let out = r.output && existsSync(r.output) ? r.output : '';
  if (out && statSync(out).isDirectory()) out = readdirSync(out).map((f) => path.join(out, f))[0] ?? '';
  let fault = r.state === 'done' ? '' : `${r.state}: ${JSON.stringify(r.problem ?? r.detail ?? '')}`;
  if (!fault && !out) fault = 'no result found';
  if (!fault && START[r.to]) {
    const head = Buffer.alloc(8);
    const fd = openSync(out, 'r');
    readSync(fd, head, 0, 8, 0);
    closeSync(fd);
    if (!head.toString('latin1').startsWith(START[r.to])) fault = `not a ${r.to}`;
  }
  if (fault) bad++;
  console.log(`${fault ? 'BAD ' : 'ok  '} ${name} -> ${r.to}  ${(r.ms / 1000).toFixed(1)} s  ${out ? `${Math.ceil(statSync(out).size / 1024)} KB` : ''}  ${fault}`);
}
console.log(`${jobs.length - bad} of ${jobs.length} conversions good, ${Math.round((Date.now() - began) / 1000)} s`);

const app = await _electron.launch({ executablePath: program, args: [`--user-data-dir=${path.join(folder, 'profile-2')}`] });
const page = await app.firstWindow();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.waitForSelector('.empty');
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(folder, 'window.png') });
const network = await page.evaluate(() => fetch('https://example.com/').then(() => 'REACHED', () => 'refused'));
console.log(`window opened, ${errors.length} errors ${errors.join()}, internet: ${network}`);
await app.close();
if (bad || errors.length || network !== 'refused') process.exitCode = 1;
