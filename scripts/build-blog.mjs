/**
 * AJ Growth Labs blog builder.
 * Reads your Google Sheet and Google Docs (through the Apps Script web app)
 * and writes real, search-friendly pages into the /blog folder.
 * It runs on GitHub when you press "Run workflow" or use Blog > Publish site in your Sheet.
 * You do not need to edit this file.
 */
import fs from 'node:fs';
import path from 'node:path';

const cfg = JSON.parse(fs.readFileSync('blog.config.json', 'utf8'));
const SITE = cfg.siteUrl.replace(/\/$/, '');
const API = String(cfg.apiUrl || '').trim();
const OUT = 'blog';

if (!/^https:\/\/script\.google\.com\//.test(API)) {
  console.error('blog.config.json: apiUrl is not set. Paste your Apps Script web app address there.');
  process.exit(1);
}

/* ---------- helpers ---------- */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const strip = (h) => String(h).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const ld = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const slugify = (t) => strip(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'section';
const fmt = (d) => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? '' : x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }); };
const clip = (s, n) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…');
const write = (f, c) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); };

async function api(params, tries = 3) {
  const url = API + (API.includes('?') ? '&' : '?') + new URLSearchParams(params).toString();
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(90000) });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || 'The Google script returned an error');
      return j;
    } catch (e) {
      if (i === tries) throw new Error(`${params.action} ${params.slug || ''}: ${e.message}`);
      await new Promise((res) => setTimeout(res, 3000 * i));
    }
  }
}

async function download(url, base) {
  try {
    if (!/^https:\/\//.test(url || '')) return null;
    const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30000) });
    const type = (r.headers.get('content-type') || '').split(';')[0];
    if (!r.ok || !/^image\/(jpeg|png|webp|gif)$/.test(type)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 4_000_000) return null;
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[type];
    write(`${base}.${ext}`, buf);
    return path.basename(`${base}.${ext}`);
  } catch { return null; }
}

/* an article counts as Hindi when its title is mostly in Devanagari script */
const isHindi = (t) => (String(t).match(/[\u0900-\u097F]/g) || []).length > (String(t).match(/[A-Za-z]/g) || []).length;

/* ---------- shared page parts ---------- */
const FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Space+Grotesk:wght@500;700&display=swap" rel="stylesheet">';
const ICON = `<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect width='40' height='40' rx='10' fill='%235cc7d0'/%3E%3Ctext x='20' y='27' text-anchor='middle' font-family='Arial' font-weight='700' font-size='18' fill='%23101a2e'%3EAJ%3C/text%3E%3C/svg%3E">`;
const LOGO = '<svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="10" fill="#5cc7d0"/><path d="M20 7a13 13 0 1 1-12.4 9" fill="none" stroke="#101a2e" stroke-width="3" stroke-linecap="round"/><circle cx="7.6" cy="16" r="2.6" fill="#101a2e"/><text x="20" y="25" text-anchor="middle" font-family="Space Grotesk,Arial" font-weight="700" font-size="12.5" fill="#101a2e">AJ</text></svg>';
const GA = `<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}(function(){var s=document.createElement("script");s.async=true;s.src="https://www.googletagmanager.com/gtag/js?id=${cfg.gaId}";document.head.appendChild(s);gtag("js",new Date());gtag("config","${cfg.gaId}",{anonymize_ip:true});})();</script>`;

function head(o) {
  const img = o.image || `${SITE}/images/og-main.png`;
  return `<!doctype html>
<html lang="${o.lang || 'en'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.desc)}">
<link rel="canonical" href="${o.url}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="theme-color" content="#101a2e">
<meta property="og:type" content="${o.type || 'website'}">
<meta property="og:site_name" content="${esc(cfg.brandName)}">
<meta property="og:title" content="${esc(o.title)}">
<meta property="og:description" content="${esc(o.desc)}">
<meta property="og:url" content="${o.url}">
<meta property="og:image" content="${img}">
<meta property="og:locale" content="${o.lang === 'hi' ? 'hi_IN' : 'en_IN'}">
${o.published ? `<meta property="article:published_time" content="${o.published}">\n<meta property="article:modified_time" content="${o.modified || o.published}">\n` : ''}<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(o.title)}">
<meta name="twitter:description" content="${esc(o.desc)}">
<meta name="twitter:image" content="${img}">
<link rel="alternate" type="application/rss+xml" title="${esc(cfg.brandName)} blog" href="${SITE}/blog/feed.xml">
${ICON}
${FONTS}
<link rel="stylesheet" href="/blog/blog.css?v=${BUILD}">
${(o.ld || []).map((j) => `<script type="application/ld+json">${ld(j)}</script>`).join('\n')}
</head>
<body>`;
}
const header = (cur) => `<header class="top" id="top"><div class="wrap"><nav class="nav" aria-label="Main"><a class="logo" href="/" aria-label="${esc(cfg.brandName)}, home">${LOGO}<span>${esc(cfg.brandName)}</span></a><div class="l"><a href="/blog/">Home</a><a href="${cur === 'blog' ? '#contact' : '/#contact'}">Contact</a></div></nav>`;
const footer = `<footer><div class="wrap"><details class="xl"><summary>Explore all pages</summary><nav class="fl" aria-label="Footer"><a href="/blog/">Blog</a><a href="/shops/">Websites for local shops</a><a href="/shops/hi/" hreflang="hi" lang="hi">दुकानों के लिए वेबसाइट (हिन्दी)</a><a href="${cfg.linkedin}">LinkedIn</a><a href="/students/">Student mentoring</a></nav></details><div>© ${new Date().getFullYear()} ${esc(cfg.brandName)}. Based in Delhi, India.</div></div></footer>`;

const CSS = `:root{--bg:#f6f9fa;--surface:#ffffff;--text:#14213d;--muted:#4a5568;--accent:#0e7c86;--on-accent:#ffffff;--border:#d6e1e6;--soft:#e6f2f4;color-scheme:light;box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0b1222;--surface:#141f38;--text:#e8ecf4;--muted:#aab4c6;--accent:#5cc7d0;--on-accent:#0b1222;--border:#27385c;--soft:#1a2a4a;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#0b1222;--surface:#141f38;--text:#e8ecf4;--muted:#aab4c6;--accent:#5cc7d0;--on-accent:#0b1222;--border:#27385c;--soft:#1a2a4a;color-scheme:dark}
html{scroll-padding-top:env(safe-area-inset-top,0px);scroll-behavior:smooth}
*,*::before,*::after{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.6 Inter,system-ui,Arial,sans-serif}
h1,h2,h3{font-family:"Space Grotesk",Inter,Arial,sans-serif;line-height:1.15;margin:0}
a{color:inherit}
.wrap{max-width:1040px;margin:0 auto;padding:0 22px}
.top{background:#101a2e;color:#f1f5fa}
.nav{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:18px 0}
.logo{display:inline-flex;align-items:center;gap:10px;font-family:"Space Grotesk",Arial,sans-serif;font-weight:700;font-size:20px;text-decoration:none;color:#fff}
.nav .l a{color:#c9d3e3;text-decoration:none;margin-left:22px;font-size:15px}
.nav .l a:hover,.nav .l a[aria-current]{color:#fff}
.band{padding:30px 0 44px}
.band h1{font-size:clamp(32px,5vw,48px);letter-spacing:-1px;color:#fff}
.band p{color:#c9d3e3;max-width:620px;margin:12px 0 0;font-size:17px}
a:focus-visible,button:focus-visible{outline:3px solid #f2b84b;outline-offset:3px}
main{padding:34px 0 60px;min-height:50vh}
.bc{font-size:14px;color:var(--muted);margin:0 0 18px}
.bc a{color:var(--muted)}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:24px}
.chips button{border:1px solid var(--border);background:var(--surface);color:var(--text);border-radius:20px;padding:6px 15px;font:600 14px Inter,Arial,sans-serif;cursor:pointer}
.chips button[aria-pressed="true"]{background:var(--accent);color:var(--on-accent);border-color:var(--accent)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:20px}
.card{display:flex;flex-direction:column;background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;text-decoration:none;color:var(--text)}
.card:hover{border-color:var(--accent)}
.card .im{aspect-ratio:16/9;background:linear-gradient(135deg,#0e7c86,#101a2e);display:flex;align-items:center;justify-content:center;color:#fff;font:700 28px "Space Grotesk",Arial,sans-serif}
.card .im img{width:100%;height:100%;object-fit:cover;display:block}
.card .bd{padding:18px 20px 20px;display:flex;flex-direction:column;gap:8px;flex:1}
.cat{display:inline-block;font-size:13px;font-weight:700;color:var(--text);background:var(--soft);align-self:flex-start;border-radius:12px;padding:2px 10px}
.card h2,.card h3{font-size:20px}
.card p{margin:0;color:var(--muted);font-size:15px}
.card .meta{margin-top:auto;padding-top:8px;font-size:13.5px;color:var(--muted)}
.empty{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:26px;max-width:640px}
.art{max-width:740px;margin:0 auto}
.art h1{font-size:clamp(30px,5vw,44px);letter-spacing:-.8px;margin-top:10px}
.art .meta{color:var(--muted);font-size:14.5px;margin:12px 0 22px}
.art .hero{width:100%;height:auto;aspect-ratio:16/9;object-fit:cover;border-radius:12px;margin-bottom:24px;background:var(--soft)}
.toc{background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:14px 20px;margin-bottom:26px}
.toc b{display:block;margin-bottom:6px}
.toc ol{margin:0;padding-left:20px}
.toc a{color:var(--text)}
.body{font-size:18px;line-height:1.75}
.body h2{font-size:28px;margin:36px 0 12px}
.body h3{font-size:22px;margin:28px 0 10px}
.body p{margin:0 0 18px}
.body ul,.body ol{margin:0 0 18px;padding-left:24px}
.body li{margin-bottom:6px}
.body a{color:var(--text);text-decoration:underline;text-decoration-color:var(--accent);text-underline-offset:3px}
.body img{max-width:100%;height:auto;border-radius:8px;margin:8px 0}
.body blockquote{margin:0 0 18px;padding:4px 18px;border-left:4px solid var(--accent);color:var(--muted)}
.body table{border-collapse:collapse;display:block;overflow-x:auto;max-width:100%;margin-bottom:18px;font-size:16px}
.body td,.body th{border:1px solid var(--border);padding:8px 12px;text-align:left}
.author{display:flex;gap:16px;align-items:center;background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px 18px;margin:30px 0}
.author img{width:64px;height:64px;border-radius:50%;object-fit:cover;flex:none}
.author p{margin:0;font-size:15px;color:var(--muted)}
.author b{color:var(--text)}
.fb{margin:0 0 30px;padding:20px;background:var(--surface);border:1px solid var(--border);border-radius:12px}
.fb p{margin:0 0 12px;font-weight:600}
.fb .row{display:flex;gap:12px;flex-wrap:wrap}
.vb{display:inline-flex;align-items:center;gap:8px;border:1.5px solid var(--border);background:var(--bg);color:var(--text);border-radius:30px;padding:10px 18px;font:600 15px Inter,Arial,sans-serif;cursor:pointer}
.vb svg{width:20px;height:20px}
.vb[aria-pressed="true"]{background:var(--text);color:var(--bg);border-color:var(--text)}
.fb .st{min-height:22px;margin-top:10px;font-size:14px;color:var(--muted)}
.share{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:0 0 30px}
.share a,.share button{border:1px solid var(--border);background:var(--surface);color:var(--text);border-radius:20px;padding:6px 14px;font:600 14px Inter,Arial,sans-serif;text-decoration:none;cursor:pointer}
.cta{background:#101a2e;color:#f1f5fa;border-radius:14px;padding:26px;margin:10px 0 34px}
.cta h3{color:#fff;font-size:22px;margin-bottom:6px}
.cta p{margin:0 0 16px;color:#c9d3e3}
.cta a{display:inline-block;background:#5cc7d0;color:#0b1222;font-weight:600;text-decoration:none;padding:12px 20px;border-radius:10px}
.more h2{font-size:24px;margin-bottom:16px}
.xl{margin-bottom:12px}.xl summary{cursor:pointer;font-weight:600;padding:10px}footer{padding:26px 0;color:var(--muted);font-size:14px;text-align:center;border-top:1px solid var(--border)}
.fl{display:flex;flex-wrap:wrap;gap:8px 22px;justify-content:center;margin-bottom:10px}
.fl a{color:var(--muted)}
@media (max-width:640px){.nav{flex-wrap:wrap}.nav .l{width:100%;display:flex;gap:18px;overflow-x:auto;white-space:nowrap;padding-bottom:6px}.nav .l a{margin-left:0}.band{padding:14px 0 30px}.body{font-size:17px}.body h2{font-size:24px}main{padding-top:24px}.author{flex-direction:column;align-items:flex-start}}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
`;

/* ---------- main ---------- */
const BUILD = Date.now().toString(36);
const TH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';

console.log('Reading the article list...');
const list = (await api({ action: 'list' })).articles;
console.log(`${list.length} published article(s).`);

const posts = [];
for (const a of list) {
  console.log(`Reading "${a.title}"...`);
  const r = await api({ action: 'post', slug: a.slug });
  const dir = `${OUT}/${a.slug}`;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  /* Google Docs sends Hindi as codes like &#2349; so turn them back into letters */
  let html = (r.html || '').replace(/&#(x[0-9a-f]+|\d+);/gi, (m, n) => { const c = n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n); return c > 127 && c <= 0x10ffff ? String.fromCodePoint(c) : m; });
  let n = 0;
  html = html.replace(/<img src="data:(image\/(?:png|jpeg|gif|webp));base64,([^"]+)"([^>]*)>/g, (m, type, b64, rest) => {
    n++;
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }[type];
    write(`${dir}/image-${n}.${ext}`, Buffer.from(b64, 'base64'));
    return `<img src="/blog/${a.slug}/image-${n}.${ext}"${rest} loading="lazy">`;
  });
  for (const m of [...html.matchAll(/<img src="(https?:\/\/[^"]+)"([^>]*)>/g)]) {
    n++;
    const name = await download(m[1].replace(/&amp;/g, '&'), `${dir}/image-${n}`);
    html = html.replace(m[0], name ? `<img src="/blog/${a.slug}/${name}"${m[2]} loading="lazy">` : '');
    if (!name) console.warn(`  A picture in "${a.title}" could not be loaded, so it was left out: ${m[1].slice(0, 70)}`);
  }
  html = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+="[^"]*"/gi, '');
  const used = new Set();
  html = html.replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (m, lvl, inner) => {
    let id = slugify(inner), k = 2; const base = id;
    while (used.has(id)) id = `${base}-${k++}`;
    used.add(id);
    return `<h${lvl} id="${id}">${inner}</h${lvl}>`;
  });
  const h2s = [...html.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)].map((x) => ({ id: x[1], text: strip(x[2]) }));
  const toc = h2s.length >= 3 ? `<nav class="toc" aria-label="In this article"><b>In this article</b><ol>${h2s.map((h) => `<li><a href="#${h.id}">${esc(h.text)}</a></li>`).join('')}</ol></nav>` : '';
  // FAQ block: H2 named FAQ, then H3 questions with answers
  const faq = [];
  const hs = [...html.matchAll(/<h2 id="[^"]*">([\s\S]*?)<\/h2>/g)];
  const fh = hs.find((x) => /faq|frequently asked/i.test(strip(x[1])));
  if (fh) {
    const rest = html.slice(fh.index + fh[0].length);
    const block = rest.split(/<h2 /)[0];
    for (const q of block.matchAll(/<h3 id="[^"]*">([\s\S]*?)<\/h3>([\s\S]*?)(?=<h3 |$)/g)) {
      const ans = strip(q[2]);
      if (ans) faq.push({ q: strip(q[1]), a: clip(ans, 600) });
    }
  }
  const text = strip(html);
  const words = text.split(' ').filter(Boolean).length;
  const mins = a.read_mins || Math.max(1, Math.round(words / 200));
  const coverName = await download(a.thumbnail, `${dir}/cover`);
  const cover = coverName ? `/blog/${a.slug}/${coverName}` : '';
  const published = (a.date || r.article.updated || '').slice(0, 10);
  const modified = (r.article.updated || published).slice(0, 10);
  const desc = clip(a.meta_description || a.summary || text, 155);
  posts.push({ ...a, html, toc, faq, mins, cover, published, modified, desc, words });
}

// related articles and pages
const isKnown = (c) => c !== 'default' && Object.hasOwn(cfg.categories, c);
for (const p of posts) {
  if (!isKnown(p.category)) console.warn(`  Check the Category of "${p.title}" in your Sheet: "${p.category || ''}" is not one of the known names, so it shows only on the blog page.`);
  const url = `${SITE}/blog/${p.slug}/`;
  const cat = isKnown(p.category) ? cfg.categories[p.category] : cfg.categories.default;
  const more = isKnown(p.category) ? posts.filter((x) => x.slug !== p.slug && x.category === p.category).slice(0, 3) : [];
  const title = p.seo_title || p.title;
  const image = p.cover ? SITE + p.cover : '';
  const ldArticle = {
    '@context': 'https://schema.org', '@type': 'Article', headline: p.title, description: p.desc,
    image: [image || `${SITE}/images/og-main.png`], datePublished: p.published || undefined, dateModified: p.modified || undefined,
    author: { '@type': 'Person', name: cfg.authorName, url: SITE + '/' },
    publisher: { '@type': 'Organization', name: cfg.brandName, logo: { '@type': 'ImageObject', url: SITE + '/images/logo.png' } },
    mainEntityOfPage: url, wordCount: p.words, keywords: p.target_keyword || undefined
  };
  const ldCrumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' }, { '@type': 'ListItem', position: 2, name: 'Blog', item: SITE + '/blog/' }, { '@type': 'ListItem', position: 3, name: p.title, item: url }] };
  const lds = [ldArticle, ldCrumbs];
  if (p.faq.length) lds.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: p.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
  const page = `${head({ title: title.includes(cfg.brandName) ? title : `${title} | ${cfg.brandName}`, desc: p.desc, url, image, type: 'article', lang: isHindi(p.title) ? 'hi' : 'en', published: p.published, modified: p.modified, ld: lds })}
${header('blog')}</div></header>
<main><div class="wrap"><article class="art">
<nav class="bc" aria-label="Breadcrumb"><a href="/">Home</a> › <a href="/blog/">Blog</a> › <span>${esc(p.title)}</span></nav>
${p.category ? `<span class="cat">${esc(p.category)}</span>` : ''}
<h1>${esc(p.title)}</h1>
<div class="meta">By ${esc(cfg.authorName)}${p.published ? ` | ${fmt(p.published)}` : ''}${p.modified && p.modified !== p.published ? ` | Updated ${fmt(p.modified)}` : ''} | ${p.mins} min read</div>
${p.cover ? `<img class="hero" src="${p.cover}" alt="" width="1200" height="675">` : ''}
${p.toc}
<div class="body">${p.html}</div>
<aside class="author"><img src="${cfg.authorImage}" alt="${esc(cfg.authorName)}" width="64" height="64" loading="lazy"><p><b>${esc(cfg.authorName)}</b><br>${esc(cfg.authorBio)}</p></aside>
<div class="fb" role="group" aria-label="Rate this article"><p>Was this article useful?</p><div class="row"><button class="vb" id="vl" type="button" aria-pressed="false">${TH}<path d="M7 10v11H3V10zM7 10l4-8a2 2 0 0 1 2 2v4h6a2 2 0 0 1 2 2.3l-1.3 7A2 2 0 0 1 17.7 21H7"/></svg><span>Useful</span> <b id="lc">0</b></button><button class="vb" id="vd" type="button" aria-pressed="false">${TH}<path d="M17 14V3h4v11zM17 14l-4 8a2 2 0 0 1-2-2v-4H5a2 2 0 0 1-2-2.3l1.3-7A2 2 0 0 1 6.3 3H17"/></svg><span>Not useful</span> <b id="dc">0</b></button></div><div class="st" id="st" role="status"></div></div>
<div class="share"><span>Share:</span><a href="https://wa.me/?text=${encodeURIComponent(p.title + ' ' + url)}" target="_blank" rel="noopener" data-s="whatsapp">WhatsApp</a><a href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}" target="_blank" rel="noopener" data-s="linkedin">LinkedIn</a><button type="button" id="cp">Copy link</button></div>
<div class="cta"><h3>${esc(cat.title)}</h3><p>${esc(cat.text)}</p><a href="${cat.url}" data-t="blog_cta">${esc(cat.label)}</a></div>
${more.length ? `<section class="more"><h2>More articles</h2><div class="grid">${more.map(card).join('')}</div></section>` : ''}
</article></div></main>
${footer}
<script>
var API=${JSON.stringify(API)},SLUG=${JSON.stringify(p.slug)},URL_=${JSON.stringify(url)};
function track(n,q){try{gtag("event",n,q||{});}catch(e){}}
function vid(){try{var v=localStorage.getItem("ajl_vid");if(!v){v=(window.crypto&&crypto.randomUUID)?crypto.randomUUID():(Date.now().toString(16)+Math.random().toString(16).slice(2)+Math.random().toString(16).slice(2));localStorage.setItem("ajl_vid",v);}return v;}catch(e){return "tmp-"+Date.now().toString(16)+Math.random().toString(16).slice(2);}}
function mine(){try{return (JSON.parse(localStorage.getItem("ajl_votes")||"{}"))[SLUG]||"none";}catch(e){return "none";}}
function save(v){try{var m=JSON.parse(localStorage.getItem("ajl_votes")||"{}");m[SLUG]=v;localStorage.setItem("ajl_votes",JSON.stringify(m));}catch(e){}}
function call(q){return fetch(API+"?"+new URLSearchParams(q).toString()).then(function(r){return r.json();}).then(function(j){if(!j.ok){throw new Error(j.error||"Request failed");}return j;});}
var L=document.getElementById("vl"),D=document.getElementById("vd"),lc=document.getElementById("lc"),dc=document.getElementById("dc"),st=document.getElementById("st"),busy=false;
function paint(v){L.setAttribute("aria-pressed",String(v==="like"));D.setAttribute("aria-pressed",String(v==="dislike"));}
paint(mine());
call({action:"counts"}).then(function(j){var c=j.counts[SLUG]||{like:0,dislike:0};lc.textContent=c.like;dc.textContent=c.dislike;}).catch(function(){});
function click(type){if(busy){return;}var prev=mine(),next=(prev===type)?"none":type;busy=true;paint(next);st.textContent="Saving...";
  call({action:"vote",slug:SLUG,vid:vid(),v:next}).then(function(r){save(next);lc.textContent=r.likes;dc.textContent=r.dislikes;st.textContent=next==="none"?"Your response was removed.":"Thank you for your feedback.";track("article_vote",{slug:SLUG,vote:next});}).catch(function(e){paint(prev);st.textContent=e.message||"Could not save your response. Please try again.";}).then(function(){busy=false;});}
L.addEventListener("click",function(){click("like");});D.addEventListener("click",function(){click("dislike");});
document.querySelectorAll("[data-s]").forEach(function(l){l.addEventListener("click",function(){track("share",{method:l.getAttribute("data-s"),slug:SLUG});});});
document.querySelectorAll("[data-t]").forEach(function(l){l.addEventListener("click",function(){track(l.getAttribute("data-t"),{slug:SLUG});});});
document.getElementById("cp").addEventListener("click",function(){var b=this;function ok(){b.textContent="Link copied";setTimeout(function(){b.textContent="Copy link";},2000);}if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(URL_).then(ok,function(){prompt("Copy this link",URL_);});}else{prompt("Copy this link",URL_);}track("share",{method:"copy",slug:SLUG});});
track("article_view",{slug:SLUG,title:${JSON.stringify(p.title)}});
</script>
${GA}
</body>
</html>
`;
  write(`${OUT}/${p.slug}/index.html`, page);
}

function card(a) {
  return `<a class="card" href="/blog/${a.slug}/" data-cat="${esc(a.category)}" data-lang="${isHindi(a.title) ? 'hi' : 'en'}"${isHindi(a.title) ? ' style="display:none"' : ''}><div class="im">${a.cover ? `<img src="${a.cover}" alt="" width="1200" height="675" loading="lazy">` : 'AJ'}</div><div class="bd">${a.category ? `<span class="cat">${esc(a.category)}</span>` : ''}<h3>${esc(a.title)}</h3>${a.summary ? `<p>${esc(a.summary)}</p>` : ''}<div class="meta">${[fmt(a.published), a.mins + ' min read'].filter(Boolean).join(' | ')}</div></div></a>`;
}

/* contact section on the blog page */
const TALK = `<section class="talk" id="contact"><div class="wrap">
<h2>Let’s talk</h2>
<p>Whether you run a startup, own a local shop or are a student looking for guidance, send a short note. I reply to every message personally.</p>
<div class="em">aman@ajgrowthlabs.in</div>
<div class="acts"><a class="p" href="https://calendly.com/aman-ajgrowthlabs/30min" target="_blank" rel="noopener" data-evt="cta_book_contact">Book a free intro call</a><a class="dk" href="https://mail.google.com/mail/?view=cm&fs=1&to=aman%40ajgrowthlabs.in&su=Enquiry%20from%20AJ%20Growth%20Labs%20blog" target="_blank" rel="noopener" data-evt="gmail_click">Write in Gmail</a><a class="mo" href="mailto:aman@ajgrowthlabs.in?subject=Enquiry%20from%20AJ%20Growth%20Labs%20blog" data-evt="email_send">Send email</a><button type="button" id="copyBtn" data-evt="email_copy">Copy email</button><a href="https://www.linkedin.com/in/aman-jain-a8b91046/" data-evt="linkedin_click">Connect on LinkedIn</a></div>
<div class="alt2">Email app not opening? <span class="dk"><a href="https://outlook.live.com/mail/0/deeplink/compose?to=aman%40ajgrowthlabs.in&subject=Enquiry%20from%20AJ%20Growth%20Labs%20blog" target="_blank" rel="noopener">Write in Outlook</a> or copy</span><span class="mo">Copy</span> the address above.</div>
<div id="copyMsg" role="status"></div>
</div></section>
<style>html{scroll-behavior:smooth}.talk{background:#101a2e;color:#f1f5fa;text-align:center;padding:56px 0}.talk h2{color:#fff;font-size:clamp(26px,3.6vw,36px);margin:0 0 12px}.talk p{color:#c9d3e3;max-width:640px;margin:0 auto 24px}.talk .em{font-size:clamp(20px,3vw,28px);font-weight:700;margin-bottom:22px;overflow-wrap:anywhere}.talk .acts{display:flex;flex-wrap:wrap;gap:12px;justify-content:center}.talk .acts a,.talk .acts button{font:600 16px/1.6 Inter,system-ui,Arial,sans-serif;padding:12px 22px;border-radius:8px;border:1.5px solid #5cc7d0;background:none;color:#e8f9fb;text-decoration:none;cursor:pointer}.talk .acts a.p{background:#5cc7d0;color:#0b1222}.talk .alt2{margin-top:18px;font-size:14px;color:#c9d3e3}.talk .alt2 a{color:#fff}.talk #copyMsg{min-height:24px;margin-top:8px;font-size:14px;color:#c9d3e3}@media (min-width:781px){.talk .mo,.talk .acts .mo{display:none}}@media (max-width:780px){.talk .dk,.talk .acts .dk{display:none}.talk .acts a,.talk .acts button{flex:1 1 40%}.talk .acts .p,.talk .acts .mo{flex-basis:100%}}</style>
<script>(function(){var m=document.getElementById("copyMsg"),e="aman@ajgrowthlabs.in";document.getElementById("copyBtn").addEventListener("click",function(){function no(){m.textContent="Please copy this address: "+e;}if(navigator.clipboard){navigator.clipboard.writeText(e).then(function(){m.textContent="Email address copied.";},no);}else{no();}});document.querySelectorAll("#contact [data-evt]").forEach(function(a){a.addEventListener("click",function(){if(window.gtag){gtag("event",a.getAttribute("data-evt"));}});});})();</script>`;

/* blog home */
{
  const url = `${SITE}/blog/`;
  const cats = [...new Set(posts.map((p) => p.category).filter(Boolean))];
  const lds = [
    { '@context': 'https://schema.org', '@type': 'CollectionPage', name: `${cfg.brandName} blog`, url, description: cfg.blogDescription,
      mainEntity: { '@type': 'ItemList', itemListElement: posts.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/blog/${p.slug}/`, name: p.title })) } },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' }, { '@type': 'ListItem', position: 2, name: 'Blog', item: url }] }];
  const page = `${head({ title: `Blog | ${cfg.brandName}`, desc: cfg.blogDescription, url, ld: lds })}
${header('blog')}<div class="band"><h1>Blog</h1><p>${esc(cfg.blogIntro)}</p></div></div></header>
<main><div class="wrap">
<div class="chips lang" role="group" aria-label="Filter by language"><button type="button" data-l="en" aria-pressed="true">English</button><button type="button" data-l="hi" lang="hi" aria-pressed="false">हिन्दी</button></div>
${cats.length > 1 ? `<div class="chips topics" role="group" aria-label="Filter by topic"><button type="button" data-c="" aria-pressed="true">All</button>${cats.map((c) => `<button type="button" data-c="${esc(c)}" aria-pressed="false">${esc(c)}</button>`).join('')}</div>` : ''}
${posts.length ? `<div class="grid" id="g">${posts.map(card).join('')}</div>` : '<div class="empty"><h2>No articles yet</h2><p>The first articles are on their way. Please check back soon.</p></div>'}
<p id="none" hidden>No articles for this language and topic yet.</p>
</div></main>
${TALK}
${footer}
<script>(function(){var lang=location.hash==="#hi"?"hi":"en",topic="";
function all(q){return Array.prototype.slice.call(document.querySelectorAll(q));}
function show(){var n=0;all("#g .card").forEach(function(k){var ok=k.getAttribute("data-lang")===lang&&(!topic||k.getAttribute("data-cat")===topic);k.style.display=ok?"":"none";if(ok){n++;}});
all(".lang button").forEach(function(b){b.setAttribute("aria-pressed",String(b.getAttribute("data-l")===lang));});
all(".topics button").forEach(function(b){b.setAttribute("aria-pressed",String(b.getAttribute("data-c")===topic));});
var e=document.getElementById("none");if(e){e.hidden=n>0||!document.getElementById("g");}}
all(".lang button").forEach(function(b){b.addEventListener("click",function(){lang=b.getAttribute("data-l");show();});});
all(".topics button").forEach(function(b){b.addEventListener("click",function(){topic=b.getAttribute("data-c");show();});});
show();})();</script>
${GA}
</body>
</html>
`;
  write(`${OUT}/index.html`, page);
}

/* styles, feed, sitemap */
write(`${OUT}/blog.css`, CSS + '\n.chips.lang{margin-bottom:12px}\n');
const rssDate = (d) => new Date(d || Date.now()).toUTCString();
write(`${OUT}/feed.xml`, `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>${esc(cfg.brandName)} blog</title><link>${SITE}/blog/</link><description>${esc(cfg.blogDescription)}</description><language>en-in</language>
${posts.map((p) => `<item><title>${esc(p.title)}</title><link>${SITE}/blog/${p.slug}/</link><guid>${SITE}/blog/${p.slug}/</guid><pubDate>${rssDate(p.published)}</pubDate><description>${esc(p.desc)}</description></item>`).join('\n')}
</channel></rss>
`);
const today = new Date().toISOString().slice(0, 10);
const urlEntry = (loc, last, prio, alts) => `  <url>\n    <loc>${SITE}${loc}</loc>\n    <lastmod>${last}</lastmod>\n    <priority>${prio}</priority>\n${alts ? Object.entries(alts).map(([l, h]) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${SITE}${h}"/>\n`).join('') : ''}  </url>`;
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${cfg.staticPages.map((s) => urlEntry(s.path, s.path === '/blog/' ? today : (s.lastmod || today), s.priority, s.alternates)).join('\n')}
${posts.map((p) => urlEntry(`/blog/${p.slug}/`, p.modified || p.published || today, '0.7')).join('\n')}
</urlset>
`);

/* latest articles block on the main page */
if (fs.existsSync('index.html')) {
  let idx = fs.readFileSync('index.html', 'utf8');
  const re = /<!-- BLOG-LATEST-START -->[\s\S]*?<!-- BLOG-LATEST-END -->/;
  if (re.test(idx)) {
    const latest = posts.filter((x) => x.category === 'Startups and growth').slice(0, 3);
    const block = latest.length ? `<!-- BLOG-LATEST-START -->
<section id="blog"><div class="wrap">
<h2>From the blog</h2>
<p class="lead">Practical notes on product, growth, support automation and dashboards.</p>
<div class="grid">${latest.map((a) => `<a class="bpost" href="/blog/${a.slug}/"><div class="im">${a.cover ? `<img src="${a.cover}" alt="" width="1200" height="675" loading="lazy">` : 'AJ'}</div><div class="bd"><h3>${esc(a.title)}</h3>${a.summary ? `<p>${esc(a.summary)}</p>` : ''}</div></a>`).join('')}</div>
<p style="margin-top:22px"><a class="btn p" href="/blog/" data-evt="blog_open">Read all articles</a></p>
</div></section>
<!-- BLOG-LATEST-END -->` : '<!-- BLOG-LATEST-START --><!-- BLOG-LATEST-END -->';
    idx = idx.replace(re, () => block);
    fs.writeFileSync('index.html', idx);
  } else console.warn('index.html has no BLOG-LATEST markers, so the latest articles block was not updated.');
}

/* latest articles on the shops and students pages: each shows only its own category */
const sections = [
  { file: 'shops/index.html', category: 'Local business', hindi: false, wrap: 'wrap', heading: 'Articles for shop owners' },
  { file: 'shops/hi/index.html', category: 'Local business', hindi: true, wrap: 'wrap', heading: 'दुकानदारों के लिए लेख', more: 'सभी लेख पढ़ें' },
  { file: 'students/index.html', category: 'Student mentoring', wrap: 'w', heading: 'Articles for students' }
];
const sectionCss = '<style>.rp{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px}.rp a{display:flex;flex-direction:column;background:#fff;color:#14213d;border:1px solid #d6e1e6;border-radius:10px;overflow:hidden;text-decoration:none}.rp img{width:100%;height:auto;aspect-ratio:16/9;object-fit:cover}.rp b{display:block;padding:12px 14px;line-height:1.4}@media(max-width:600px){.rp{grid-template-columns:1fr;gap:8px}.rp a{flex-direction:row;align-items:center}.rp img{width:96px;height:72px;aspect-ratio:auto;flex:none}.rp b{font-size:14px;padding:8px 12px}}</style>';
for (const sec of sections) {
  if (!fs.existsSync(sec.file)) continue;
  const page = fs.readFileSync(sec.file, 'utf8');
  const re = /<!-- BLOG-LATEST-START -->[\s\S]*?<!-- BLOG-LATEST-END -->/;
  if (!re.test(page)) { console.warn(`${sec.file} has no BLOG-LATEST markers, so its articles were not updated.`); continue; }
  const latest = posts.filter((x) => x.category === sec.category && (sec.hindi === undefined || isHindi(x.title) === sec.hindi)).slice(0, 3);
  const block = latest.length ? `<!-- BLOG-LATEST-START -->
${sectionCss}
<section id="articles"><div class="${sec.wrap}">
<h2>${sec.heading}</h2>
<div class="rp">${latest.map((a) => `<a href="/blog/${a.slug}/">${a.cover ? `<img src="${a.cover}" alt="" width="1200" height="675" loading="lazy">` : ''}<b>${esc(a.title)}</b></a>`).join('')}</div>
<p style="margin:14px 0 0"><a href="/blog/${sec.hindi ? '#hi' : ''}">${sec.more || 'Read all articles'}</a></p>
</div></section>
<!-- BLOG-LATEST-END -->` : '<!-- BLOG-LATEST-START --><!-- BLOG-LATEST-END -->';
  fs.writeFileSync(sec.file, page.replace(re, () => block));
}

/* remove pages of articles that are no longer published */
const manifestFile = `${OUT}/.manifest.json`;
let old = [];
try { old = JSON.parse(fs.readFileSync(manifestFile, 'utf8')); } catch { /* first run */ }
for (const slug of old) if (!posts.some((p) => p.slug === slug)) { fs.rmSync(`${OUT}/${slug}`, { recursive: true, force: true }); console.log(`Removed unpublished article: ${slug}`); }
write(manifestFile, JSON.stringify(posts.map((p) => p.slug)));
console.log(`Done. ${posts.length} article page(s) built.`);
