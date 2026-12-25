/* Notify IndexNow that the site changed.
 *
 * Google does NOT participate — it evaluated IndexNow after the 2021 launch
 * and never adopted it. This covers Bing, and therefore DuckDuckGo and the
 * Bing-backed AI search tools. For Google, the only routes are Search Console
 * or an inbound link from a page Google already crawls.
 *
 *   npm run indexnow                  # submits every page in the sitemap
 *   node scripts/indexnow.mjs <url>…  # submits specific URLs
 *
 * The key is public by design: it is served at /<key>.txt so the search engine
 * can confirm whoever submitted actually controls the host. It is not a secret
 * and is committed deliberately.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HOST = 'speedreader-app.vercel.app';

const key = fs.readFileSync(path.join(root, '.indexnow-key'), 'utf8').trim();
if (!/^[A-Za-z0-9-]{8,128}$/.test(key)) {
  console.error('.indexnow-key must be 8–128 chars of [A-Za-z0-9-]');
  process.exit(1);
}
if (!fs.existsSync(path.join(root, 'public', `${key}.txt`))) {
  console.error(`public/${key}.txt is missing — the engines verify the key there.`);
  process.exit(1);
}

const urls = process.argv.slice(2);
if (!urls.length) {
  const map = fs.readFileSync(path.join(root, 'public', 'sitemap.xml'), 'utf8');
  for (const [, loc] of map.matchAll(/<loc>(.*?)<\/loc>/g)) urls.push(loc);
}

const body = {
  host: HOST,
  key,
  keyLocation: `https://${HOST}/${key}.txt`,
  urlList: urls,
};

// api.indexnow.org fans out to every participating engine; bing.com is also
// hit directly, since Bing is the one that actually matters here.
const endpoints = ['https://api.indexnow.org/indexnow', 'https://www.bing.com/indexnow'];

let rejected = 0;
for (const endpoint of endpoints) {
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
    });
    // 200 = accepted. 202 = accepted, key validation pending. Both are success.
    const ok = res.status === 200 || res.status === 202;
    if (!ok) rejected++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${res.status}  ${endpoint}`);
    if (!ok) {
      const detail = (await res.text()).slice(0, 200).replace(/\s+/g, ' ').trim();
      if (detail) console.log(`     ${detail}`);
    }
  } catch (err) {
    rejected++;
    console.log(`FAIL  ${endpoint} — ${err.message}`);
  }
}

console.log(rejected ? `\n${rejected} endpoint(s) rejected it` : `\nsubmitted ${urls.length} URL(s)`);
process.exit(rejected === endpoints.length ? 1 : 0);
