// Opening files, offline. DOMParser comes from linkedom; the EPUB is a stored
// (uncompressed) zip written here byte by byte, so nothing is fixtured.
import { DOMParser } from 'linkedom';
import { readFile, unwrap, blocksFromMarkdown, blocksFromMarkup } from '../public/js/files.js';
import { buildChunks } from '../public/js/tokenize.js';

globalThis.DOMParser = class extends DOMParser {
  parseFromString(s, type) {
    const d = super.parseFromString(s, type);
    // linkedom has no namespace lookup; the files here use plain or dc: names
    d.getElementsByTagNameNS = (_, name) => [...d.querySelectorAll('*')]
      .filter((e) => e.tagName.toLowerCase().split(':').pop() === name);
    return d;
  }
};

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};
const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got));
const fails = async (name, file, re) => {
  try { await readFile(file); check(name, false, 'opened'); } catch (e) { check(name, re.test(e.message), e.message); }
};

const wrapped = 'The first line of a paragraph\nruns on to a second line\nand a third.\n\nThen another\nparagraph follows\nafter it.\n';
eq('hard-wrapped text is rejoined', unwrap(wrapped).split('\n'),
  ['The first line of a paragraph runs on to a second line and a third.', 'Then another paragraph follows after it.']);
const plain = 'One paragraph on one line.\nAnd another one.';
check('unwrapped text is left alone', unwrap(plain) === plain);

eq('markdown', blocksFromMarkdown('# Title\n\nSome *soft* and **hard** [link](http://x)\nwrapped.\n\n- one\n- two\n\n```\ncode *here*\n```\n> said'), [
  { type: 'h1', text: 'Title' }, { type: 'p', text: 'Some soft and hard link wrapped.' },
  { type: 'li', text: 'one' }, { type: 'li', text: 'two' },
  { type: 'code', text: 'code *here*' }, { type: 'quote', text: 'said' }]);
check('snake_case survives markdown', blocksFromMarkdown('call my_long_name now')[0].text === 'call my_long_name now');

eq('markup', blocksFromMarkup('<html><body><script>bad()</script><div>Loose <b>text</b><p>A para</p></div><h2>Head</h2><blockquote><p>Quoted</p></blockquote></body></html>').blocks, [
  { type: 'p', text: 'Loose text' }, { type: 'p', text: 'A para' }, { type: 'h2', text: 'Head' }, { type: 'quote', text: 'Quoted' }]);

function zip(files) {
  const enc = new TextEncoder(), parts = [], dir = [];
  let at = 0;
  for (const [name, body] of files) {
    const n = enc.encode(name), b = enc.encode(body);
    const l = new DataView(new ArrayBuffer(30));
    l.setUint32(0, 0x04034b50, true); l.setUint16(26, n.length, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint32(20, b.length, true); c.setUint32(24, b.length, true);
    c.setUint16(28, n.length, true); c.setUint32(42, at, true);
    parts.push(l.buffer, n, b); dir.push(c.buffer, n);
    at += 30 + n.length + b.length;
  }
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(10, files.length, true); e.setUint32(16, at, true);
  return new File([...parts, ...dir, e.buffer], 'book.epub');
}
const book = await readFile(zip([
  ['META-INF/container.xml', '<container><rootfiles><rootfile full-path="O/c.opf"/></rootfiles></container>'],
  ['O/c.opf', '<package><metadata><dc:title>The Book</dc:title><dc:creator>A. Writer</dc:creator></metadata><manifest>'
    + '<item id="n" href="nav.xhtml" properties="nav"/><item id="b" href="../O/two%202.xhtml"/><item id="a" href="one.xhtml"/></manifest>'
    + '<spine><itemref idref="n"/><itemref idref="a"/><itemref idref="b"/></spine></package>'],
  ['O/nav.xhtml', '<html><body><p>Skip me</p></body></html>'],
  ['O/one.xhtml', '<html><body><h1>One</h1><p>First.</p></body></html>'],
  ['O/two 2.xhtml', '<html><body><h1>Two</h1><p>Second.</p></body></html>'],
]));
eq('epub: title, author, spine order, no nav page', book, { title: 'The Book', byline: 'A. Writer', blocks: [
  { type: 'h1', text: 'One' }, { type: 'p', text: 'First.' }, { type: 'h1', text: 'Two' }, { type: 'p', text: 'Second.' }] });
await fails('a broken epub says so', new File(['nope, not a zip archive'], 'x.epub'), /damaged/);
await fails('a pdf points at the extension', new File(['x'], 'x.pdf'), /WordGlide/);
await fails('an empty file says so', new File(['  '], 'x.txt'), /empty/);
await fails('an unknown kind lists what works', new File(['x'], 'x.docx'), /EPUB/);

// "Back one sentence" went back a paragraph: the chunker numbered paragraphs.
const { chunks } = buildChunks([{ type: 'p', text: 'One two three. Four five six. Seven eight nine.' }], 2, 30);
check('sentences in one paragraph are numbered apart', new Set(chunks.map((c) => c.sent)).size === 3);

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
