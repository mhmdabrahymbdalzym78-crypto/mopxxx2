// GET /api/pornhub?url=...  => بيانات فيديو من بورنهاب
export const maxDuration = 60;

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const ORIGIN = 'https://www.pornhub.com';
const KEY_RE = /^[a-z0-9_-]{5,64}$/i;
const ALLOWED = /(^|\.)(pornhub\.(com|org)|phncdn\.com)$/i;
const BUDGET = 15000; // ميزانية الطلب كله، أقل بكثير من maxDuration
const FANOUT = 3;     // أقصى عدد طلبات remoteUrl متوازية

const fail = (error, status, details) => Response.json(details ? { error, details } : { error }, { status });

function keyOf(value) {
  const raw = String(value || '').trim();
  if (KEY_RE.test(raw)) return raw;
  try {
    const u = new URL(raw);
    if (!/(^|\.)pornhub\.(com|org)$/i.test(u.hostname)) return null;
    const key = (u.searchParams.get('viewkey') || u.pathname.match(/\/(?:embed|view_video(?:\.php)?)\/?([a-z0-9_-]{5,64})/i)?.[1] || '').trim();
    return KEY_RE.test(key) ? key : null;
  } catch { return null; }
}

/* ---------- حماية SSRF: https + نطاق مسموح فقط ---------- */
function safeUrl(raw, base) {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const u = new URL(raw.replace(/\\\//g, '/').replace(/\\u0026/g, '&').replace(/&amp;/g, '&'), base || ORIGIN);
    return u.protocol === 'https:' && ALLOWED.test(u.hostname) ? u.href : null;
  } catch { return null; }
}

/* ---------- سياق الطلب: كوكيز خاصة + مهلة مشتركة ---------- */
const left = ctx => Math.max(1200, ctx.deadline - Date.now());

function storeCookies(res, jar) {
  const lines = res.headers.getSetCookie?.() || [res.headers.get('set-cookie') || ''];
  for (const m of lines.join('\n').matchAll(/(?:^|[\n,])\s*([^=;,\s]+)=([^;,\n]*)/g)) {
    if (m[1]) jar.set(m[1].trim(), m[2].trim());
  }
}

async function get(url, ctx, accept = 'text/html,application/xhtml+xml', referer) {
  const headers = { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'en-US,en;q=0.9' };
  if (referer) headers.Referer = referer;
  const cookie = [...ctx.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  if (cookie) headers.Cookie = cookie;

  const res = await fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(left(ctx)) });
  storeCookies(res, ctx.jar);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res;
}

/* ---------- أدوات ---------- */
const num = v => {
  const n = parseInt(Array.isArray(v) ? Math.max(...v.map(x => parseInt(x, 10) || 0)) : String(v ?? ''), 10);
  return Number.isFinite(n) ? n : 0;
};

const expired = url => {
  const hex = url.match(/[?&]validto=([0-9a-f]+)/i)?.[1];
  return hex ? parseInt(hex, 16) * 1000 < Date.now() : false;
};

// يقتطع قوساً متوازناً (يتجاهل ما داخل النصوص)
function balanced(text, from, open, close) {
  const start = text.indexOf(open, from);
  if (start < 0) return null;
  let depth = 0, quote = '', escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === open) depth++;
    else if (ch === close && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      out[i] = await fn(items[i]);
    }
  }));
  return out;
}

const meta = (html, name) =>
  html.match(new RegExp(`<meta[^>]+(?:property|name)="${name}"[^>]+content="([^"]*)"`, 'i'))?.[1] || '';

const field = (slice, name) => slice.match(new RegExp(`"${name}":"((?:[^"\\\\]|\\\\.)*)"`))?.[1] || '';

const qualityOf = url => Number(url.match(/_(\d{3,4})P[_.]/i)?.[1]) || 0;

/* ---------- حلّ mediaDefinitions ---------- */
async function resolve(defs, ctx, referer) {
  const out = [];
  const remote = [];

  for (const m of defs) {
    if (!m || typeof m !== 'object' || !/mp4/i.test(String(m.format || 'mp4'))) continue;
    const direct = safeUrl(m.videoUrl);
    if (direct) out.push({ url: direct, quality: num(m.quality), bitrate: num(m.bitrate) });
    else {
      const link = safeUrl(m.remoteUrl || m.url);
      if (link) remote.push(link);
    }
  }

  const lists = await pool(remote, FANOUT, async link => {
    try {
      const res = await get(link, ctx, 'application/json, text/plain, */*', referer);
      const items = await res.json();
      return Array.isArray(items) ? items : [];
    } catch (e) {
      ctx.notes.push('remote: ' + e.message);
      return [];
    }
  });

  for (const items of lists) {
    for (const item of items) {
      const url = safeUrl(item?.videoUrl);
      if (url) out.push({ url, quality: num(item.quality), bitrate: num(item.bitrate) });
    }
  }
  return out;
}

/* ---------- قراءة الصفحة بثلاث طرق ---------- */
async function read(html, ctx, pageUrl) {
  if (html.length < 2000) throw new Error('صفحة قصيرة (تحقّق أو حظر)');

  let info = null;
  let found = [];

  // 1) flashvars: نتعامل معه كنص JS ونقتطع المصفوفة منه فقط
  const at = html.search(/flashvars_\w+\s*=\s*\{/);
  if (at >= 0) {
    const slice = balanced(html, at, '{', '}');
    if (slice) {
      info = { title: field(slice, 'video_title'), thumb: field(slice, 'image_url'), duration: slice.match(/"video_duration":"?(\d+)/)?.[1] };
      const defsAt = slice.search(/mediaDefinitions"\s*:\s*\[/);
      const arr = defsAt >= 0 ? balanced(slice, defsAt, '[', ']') : null;
      if (arr) {
        try { found = await resolve(JSON.parse(arr.replace(/,\s*([}\]])/g, '$1')), ctx, pageUrl); }
        catch (e) { ctx.notes.push('parse flashvars: ' + e.message); }
      } else ctx.notes.push('flashvars بلا mediaDefinitions');
    }
  } else ctx.notes.push('لا يوجد flashvars');

  // 2) مصفوفة مجردة في الصفحة
  if (!found.length) {
    const defsAt = html.search(/mediaDefinitions"\s*:\s*\[/);
    const arr = defsAt >= 0 ? balanced(html, defsAt, '[', ']') : null;
    if (arr) {
      try { found = await resolve(JSON.parse(arr.replace(/,\s*([}\]])/g, '$1')), ctx, pageUrl); }
      catch (e) { ctx.notes.push('parse raw: ' + e.message); }
    }
  }

  // 3) لقط روابط mp4 مباشرة
  if (!found.length) {
    found = (html.match(/https?:\/\/[^"'\\\s]+?\.mp4[^"'\\\s]*/g) || [])
      .map(u => ({ url: safeUrl(u), quality: qualityOf(u), bitrate: 0 }))
      .filter(v => v.url);
    if (found.length) ctx.notes.push('استُخرج باللقط المباشر');
  }

  const seen = new Set();
  const unique = found.filter(v => v.url && !expired(v.url) && !seen.has(v.url) && seen.add(v.url));
  const cdn = unique.filter(v => /(^|\.)phncdn\.com$/i.test(new URL(v.url).hostname));
  const variants = (cdn.length ? cdn : unique).sort((a, b) => b.quality - a.quality);

  if (!variants.length) {
    if (/is--premium|premium-video|Premium/i.test(html)) throw new Error('فيديو مدفوع');
    throw new Error('لا يوجد ملف MP4 صالح');
  }

  return {
    title: (info?.title || meta(html, 'og:title')).replace(/\s*-\s*Pornhub\.com$/i, ''),
    thumbnail: safeUrl(info?.thumb || meta(html, 'og:image')) || '',
    duration: Number(info?.duration || meta(html, 'video:duration')) || 0,
    variants
  };
}

export async function GET(request) {
  const key = keyOf(new URL(request.url).searchParams.get('url'));
  if (!key) return fail('رابط بورنهاب غير صحيح. الصق رابط الفيديو كامل من المتصفح.', 400);

  // كل طلب له جرة كوكيز خاصة، مع إمكانية حقن كوكيز من متغير بيئة
  const ctx = { jar: new Map(), deadline: Date.now() + BUDGET, notes: [] };
  for (const pair of (process.env.PH_COOKIES || '').split(';')) {
    const at = pair.indexOf('=');
    if (at > 0) ctx.jar.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
  }

  const pages = [`${ORIGIN}/view_video.php?viewkey=${encodeURIComponent(key)}`, `${ORIGIN}/embed/${encodeURIComponent(key)}`];
  let data = null;

  for (const page of pages) {
    try {
      data = await read(await (await get(page, ctx)).text(), ctx, page);
      break;
    } catch (e) {
      ctx.notes.push(`${page.includes('/embed/') ? 'embed' : 'page'}: ${e.message}`);
    }
  }

  if (!data) {
    console.error('pornhub:', ctx.notes.join(' | '));
    const blocked = ctx.notes.some(n => n.includes('403') || n.includes('صفحة قصيرة'));
    return fail(
      blocked
        ? 'بورنهاب بيحظر طلبات السيرفر (403/تحقّق). لو ده متكرر حط كوكيز المتصفح في متغير PH_COOKIES.'
        : 'تعذر جلب الفيديو. الفيديوهات المدفوعة والخاصة مش هتتحمّل.',
      502,
      ctx.notes
    );
  }

  return Response.json({
    id: key.replace(/\D/g, '') || key,
    ref: `${ORIGIN}/view_video.php?viewkey=${encodeURIComponent(key)}`,
    author: 'Pornhub',
    handle: '',
    text: data.title,
    videos: [{ thumbnail: data.thumbnail, duration: data.duration, variants: data.variants }]
  }, { headers: { 'Cache-Control': 'no-store' } });
}
