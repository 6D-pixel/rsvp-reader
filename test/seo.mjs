// What search engines and assistants see. Offline: node test/seo.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import { exceedsDepth } from '../api/extract.js';

const pub = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'public');
const read = (f) => fs.readFileSync(path.join(pub, f), 'utf8');
const BASE = 'https://speedreader-app.vercel.app';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + detail}`);
};

const pages = { '/': 'index.html', '/wordglide': 'wordglide.html', '/rsvp-reading': 'rsvp-reading.html', '/reading-time': 'reading-time.html' };
const map = [...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
check('the sitemap lists exactly the pages', map.sort().join() === Object.keys(pages).map((p) => BASE + p).sort().join(), map.join());

const titles = new Set();
for (const [url, file] of Object.entries(pages)) {
  const { document: d } = parseHTML(read(file));
  const attr = (sel, a) => d.querySelector(sel)?.getAttribute(a) || '';
  const title = d.querySelector('title').textContent;
  const desc = attr('meta[name=description]', 'content');
  titles.add(title);
  check(`${url} title fits a result`, title.length >= 30 && title.length <= 62, `${title.length}`);
  check(`${url} description fits a result`, desc.length >= 110 && desc.length <= 160, `${desc.length}`);
  check(`${url} canonical is itself`, attr('link[rel=canonical]', 'href') === BASE + url);
  check(`${url} may be indexed`, !/noindex/.test(attr('meta[name=robots]', 'content')));
  check(`${url} has one h1`, d.querySelectorAll('h1').length === 1);
  check(`${url} share image exists`, fs.existsSync(path.join(pub, new URL(attr('meta[property="og:image"]', 'content')).pathname)));
  let ld = null;
  try { ld = JSON.parse(d.querySelector('script[type="application/ld+json"]').textContent); } catch { /* reported below */ }
  check(`${url} structured data parses`, !!ld?.['@context']);
  check(`${url} has no inline style, which the CSP would drop`, !d.querySelector('[style], style'));
  const dead = [...d.querySelectorAll('a[href^="/"], link[href^="/"], script[src^="/"]')]
    .map((n) => n.getAttribute('href') || n.getAttribute('src'))
    .filter((h) => !pages[h] && !fs.existsSync(path.join(pub, h)));
  check(`${url} internal links resolve`, !dead.length, dead.join());
  const lost = [...d.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute('href').slice(1)).filter((h) => h && !d.getElementById(h));
  check(`${url} anchors resolve`, !lost.length, lost.join());
  for (const other of Object.keys(pages)) {
    if (other !== url) check(`${url} links to ${other}`, !!d.querySelector(`a[href="${other}"]`));
  }
}
check('there is a favicon a crawler can fetch', ['favicon.ico', 'favicon.svg'].every((f) => fs.existsSync(path.join(pub, f))));
check('titles are all different', titles.size === Object.keys(pages).length);
check('robots.txt blocks nobody', !/^\s*Disallow:\s*\S/mi.test(read('robots.txt')));
check('llms.txt names every page', Object.keys(pages).every((p) => read('llms.txt').includes(BASE + p + ')')));

// The extractor is advertised to programs, so its depth guard has to hold.
const many = (s, n = 5000) => s.repeat(n);
check('depth: nested divs', exceedsDepth(many('<div>'), 400));
check('depth: <div/> opens a div', exceedsDepth(many('<div/>'), 400));
check('depth: stray closing tags do not hide it', exceedsDepth(many('<div></x>'), 400));
check('depth: html inside an svg', exceedsDepth('<svg><foreignObject>' + many('<div/>'), 400));
check('depth: a big flat icon is fine', !exceedsDepth('<svg>' + many('<path d="M0 0"/>') + '</svg>', 400));
check('depth: a long page is fine', !exceedsDepth(many('<div><p>a<br/>b</p></div>'), 400));
check('depth: unclosed paragraphs are fine', !exceedsDepth(many('<p>a'), 400));

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
