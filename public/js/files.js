/* =========================================================================
   Opening a file: EPUB, plain text, Markdown and HTML, all in the browser.

   Nothing is uploaded. An EPUB is a zip of XHTML, and browsers can inflate a
   zip entry themselves (DecompressionStream), so there is no library here.

   Everything that comes out is { type, text } blocks. Markup is parsed by
   DOMParser into an inert document, read for its text, and thrown away; it is
   never inserted into the page.
   ========================================================================= */

const MAX_FILE = 80 * 1024 * 1024;
const MAX_INFLATED = 60 * 1024 * 1024;

export const ACCEPT = '.epub,.txt,.md,.markdown,.html,.htm,.xhtml,text/plain,text/markdown,text/html,application/epub+zip';

/* ── plain text ──────────────────────────────────────────────────────── */

/* Text copied out of an email, a PDF or Project Gutenberg is hard-wrapped:
   every line ends at 60 to 80 characters and a blank line means a paragraph.
   Left alone, each of those lines would read as a paragraph of its own. */
export function unwrap(text) {
  const t = String(text || '').replace(/\r\n?/g, '\n');
  const lines = t.split('\n').filter((l) => l.trim());
  if (lines.length < 6 || !/\n\s*\n/.test(t)) return t;
  const paras = t.split(/\n\s*\n+/).filter((p) => p.trim());
  const longest = lines.reduce((n, l) => Math.max(n, l.length), 0);
  if (longest > 100 || lines.length < paras.length * 1.8) return t;
  return paras.map((p) => {
    const ls = p.split('\n').map((l) => l.trim()).filter(Boolean);
    return ls.some((l) => /^([-*•]|\d{1,2}[.)])\s+/.test(l)) ? ls.join('\n') : ls.join(' ');
  }).join('\n');
}

const inline = (s) => s
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/(\*\*|__)(.+?)\1/g, '$2')
  .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?!\w)/g, '$1$2')
  .replace(/`([^`]+)`/g, '$1')
  .trim();

export function blocksFromMarkdown(src) {
  const out = [];
  let para = [], code = null;
  const flush = () => {
    const text = inline(para.join(' '));
    if (text) out.push({ type: 'p', text });
    para = [];
  };
  for (const line of String(src).replace(/^---\n[\s\S]*?\n---\n/, '').replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      if (code) { out.push({ type: 'code', text: code.join('\n') || ' ' }); code = null; } else { flush(); code = []; }
      continue;
    }
    if (code) { code.push(line); continue; }
    let m;
    if ((m = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line))) {
      flush(); out.push({ type: 'h' + Math.min(3, m[1].length), text: inline(m[2]) });
    } else if ((m = /^\s*(?:[-*+]|\d{1,3}[.)])\s+(.*)/.exec(line))) {
      flush(); out.push({ type: 'li', text: inline(m[1]) });
    } else if ((m = /^\s*>\s?(.*)/.exec(line))) {
      flush(); if (m[1].trim()) out.push({ type: 'quote', text: inline(m[1]) });
    } else if (!line.trim() || /^\s*([-*_]\s*){3,}$/.test(line)) flush();
    else para.push(line.trim());
  }
  if (code) out.push({ type: 'code', text: code.join('\n') });
  flush();
  return out.filter((b) => b.text);
}

/* ── markup ──────────────────────────────────────────────────────────── */

const SKIP = new Set(['SCRIPT', 'STYLE', 'NAV', 'HEAD', 'SVG', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'RT', 'RP']);
const BLOCK = new Set(['P', 'LI', 'BLOCKQUOTE', 'PRE', 'TABLE', 'DD', 'DT', 'FIGCAPTION', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
const typeOf = (tag) => (/^H[1-6]$/.test(tag) ? 'h' + Math.min(3, +tag[1])
  : { LI: 'li', DD: 'li', BLOCKQUOTE: 'quote', PRE: 'code', TABLE: 'table' }[tag] || 'p');

export function blocksFromMarkup(html) {
  const dom = new DOMParser().parseFromString(html, 'text/html');
  const out = [];
  const push = (type, raw) => {
    const text = type === 'code' ? raw.replace(/\s+$/, '') : raw.replace(/\s+/g, ' ').trim();
    if (text.trim()) out.push({ type, text });
  };
  const walk = (node, asType) => {
    let loose = '';
    const flush = () => { push(asType || 'p', loose); loose = ''; };
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { loose += n.nodeValue; continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName.toUpperCase();
      if (SKIP.has(tag)) continue;
      if (tag === 'BR') { loose += ' '; continue; }
      const holdsBlocks = n.querySelector('p,li,blockquote,pre,table,h1,h2,h3,h4,h5,h6,div,section');
      if (tag === 'PRE' || tag === 'TABLE' || (BLOCK.has(tag) && !holdsBlocks)) {
        flush();
        n.querySelectorAll('script,style,rt,rp').forEach((x) => x.remove());
        n.querySelectorAll('br').forEach((x) => x.replaceWith(tag === 'PRE' ? '\n' : ' '));
        const type = typeOf(tag);
        push(type === 'p' && asType ? asType : type, tag === 'TABLE'
          ? [...n.querySelectorAll('tr')].map((r) => [...r.children].map((c) => c.textContent.trim()).join('  ')).join('\n')
          : n.textContent);
      } else if (holdsBlocks || tag === 'DIV' || tag === 'SECTION') {
        flush();
        walk(n, tag === 'BLOCKQUOTE' ? 'quote' : tag === 'LI' ? 'li' : asType);
      } else loose += n.textContent;
    }
    flush();
  };
  if (dom.body) walk(dom.body, '');
  return { title: (dom.title || '').trim(), blocks: out };
}

/* ── zip ─────────────────────────────────────────────────────────────── */

export function zipEntries(buf) {
  const v = new DataView(buf);
  let end = -1;
  for (let i = v.byteLength - 22; i >= 0 && i > v.byteLength - 65558; i--) {
    if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('That file is damaged or is not an EPUB.');
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (v.getUint32(at, true) !== 0x02014b50) break;
    const nameLen = v.getUint16(at + 28, true);
    entries.set(new TextDecoder().decode(new Uint8Array(buf, at + 46, nameLen)), {
      method: v.getUint16(at + 10, true),
      size: v.getUint32(at + 20, true),
      offset: v.getUint32(at + 42, true),
    });
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return entries;
}

function unzipper(buf) {
  const v = new DataView(buf);
  const entries = zipEntries(buf);
  let budget = MAX_INFLATED;
  return async (name) => {
    const e = entries.get(name);
    if (!e) return null;
    const start = e.offset + 30 + v.getUint16(e.offset + 26, true) + v.getUint16(e.offset + 28, true);
    const raw = new Uint8Array(buf, start, e.size);
    const spend = (n) => { budget -= n; if (budget < 0) throw new Error('That book is too large to open here.'); };
    if (e.method === 0) { spend(raw.length); return new TextDecoder().decode(raw); }
    const reader = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const dec = new TextDecoder();
    let text = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + dec.decode();
      spend(value.length);
      text += dec.decode(value, { stream: true });
    }
  };
}

const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
const tags = (doc, name) => [...doc.getElementsByTagNameNS('*', name)];

async function readEpub(buf) {
  const read = unzipper(buf);
  const container = await read('META-INF/container.xml');
  const opfPath = container && tags(xml(container), 'rootfile')[0]?.getAttribute('full-path');
  const opfText = opfPath && await read(opfPath);
  if (!opfText) throw new Error('That file is damaged or is not an EPUB.');
  const opf = xml(opfText);
  const dir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const items = new Map(tags(opf, 'item').map((i) => [i.getAttribute('id'), i]));
  const blocks = [];
  for (const ref of tags(opf, 'itemref')) {
    const item = items.get(ref.getAttribute('idref'));
    if (!item || /\bnav\b/.test(item.getAttribute('properties') || '') || ref.getAttribute('linear') === 'no') continue;
    // Resolve ../ and %20 the way a browser would, against a throwaway origin.
    const path = decodeURIComponent(new URL(item.getAttribute('href'), 'http://x/' + dir).pathname.slice(1));
    const page = await read(path);
    if (page) blocks.push(...blocksFromMarkup(page).blocks);
  }
  if (!blocks.length) throw new Error('No readable text in that book. It may be copy-protected.');
  return {
    title: tags(opf, 'title')[0]?.textContent.trim() || '',
    byline: tags(opf, 'creator').map((c) => c.textContent.trim()).join(', '),
    blocks,
  };
}

/* ── the door ────────────────────────────────────────────────────────── */

/** File -> { title, byline, blocks } or { title, text }. Throws with copy fit to show. */
export async function readFile(file) {
  const name = file.name || 'Untitled';
  const ext = (/\.([a-z0-9]+)$/i.exec(name) || [])[1]?.toLowerCase() || '';
  const title = name.replace(/\.[a-z0-9]+$/i, '');
  if (file.size > MAX_FILE) throw new Error('That file is over 80 MB, which is too large to open here.');
  if (ext === 'pdf' || file.type === 'application/pdf') {
    throw new Error('PDFs don’t open here. The WordGlide extension reads them in your browser.');
  }
  if (ext === 'epub' || file.type === 'application/epub+zip') {
    const book = await readEpub(await file.arrayBuffer());
    return { ...book, title: book.title || title };
  }
  if (ext && !/^(txt|text|md|markdown|html?|xhtml)$/.test(ext) && !/^text\//.test(file.type)) {
    throw new Error('That kind of file doesn’t open here. EPUB, text, Markdown and HTML files do.');
  }
  const text = await file.text();
  if (!text.trim()) throw new Error('That file is empty.');
  if (/^(html?|xhtml)$/.test(ext)) {
    const page = blocksFromMarkup(text);
    if (!page.blocks.length) throw new Error('No readable text in that file.');
    return { title: page.title || title, blocks: page.blocks };
  }
  if (/^(md|markdown)$/.test(ext)) return { title, blocks: blocksFromMarkdown(text) };
  return { title, text: unwrap(text) };
}
