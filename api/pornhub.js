// GET /api/pornhub?url=...  => بيانات فيديو من بورنهاب
export const maxDuration = 60; // الافتراضي 10 ثوانٍ على Hobby وهو أقل من زمن الفحص

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const ORIGIN = 'https://www.pornhub.com';
const KEY = /^[a-z0-9_-]{5,64}$/i;
const HOST_OK = /(^|\.)pornhub\.(com|org)$/i;

const fail = (error, status, details) => Response.json(details ? { error, details } : { error }, { status });

function keyOf(value) {
  const raw = String(value || '').trim();
  if (KEY.test(raw)) return raw;
  try {
    const u = new URL(raw);
    if (!HOST_OK.test(u.hostname)) return null;
    const key = (u.searchParams.get('viewkey') || u.pathname.match(/\/(?:embed|view_video(?:\.php)?)\/?([a-z0-9_-]{5,64})/i)?.[1] || '').trim();
    return KEY.test(key) ? key : null;
  } catch { return null; }
}

/* ---------- كوكيز مشتركة بين الطلبات ---------- */
const jar = { value: '' };

function storeCookies(res) {
  const list = res.headers.getSetCookie?.() || [res.headers.get('set-cookie') || ''];
  const pairs = list.flatMap(c => c.split(/,(?=\s*[^;=]+=[^;=]+)/));
  if (!pairs.length) return;
  const merged = new Map();
  for (const pair of `${jar.value}; ${pairs.map(p => p.split(';')[0]).join('; ')}`.split('; ')) {
    const at = pair.indexOf('=');
    if (at > 0) merged.set(pair.slice(0, at), pair.slice(at + 1));
  }
  jar.value = [...merged].map(([k, v]) => `${k}=${v}`).join('; ');
}

async function get(url, accept = 'text/html,application/xhtml+xml') {
  const headers = {
    'User-Agent': UA,
    Accept: accept,
    'Accept-Language': 'en-US,en;q=0.9',
    Referer: ORIGIN + '/',
    Origin: ORIGIN
  };
  if (jar.value) headers.Cookie = jar.value;
  const res = await fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(9000) });
  storeCookies(res);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res;
}

/* ---------- أدوات قراءة ---------- */
const num = v => {
  const n = parseInt(Array.isArray(v) ? Math.max(...v.map(x => parseInt(x, 10) || 0)) : String(v ?? ''), 10);
  return Number.isFinite(n) ? n : 0;
};

const clean = u => {
  if (typeof u !== 'string' || !u) return '';
  let out = u.replace(/\\\//g, '/').replace(/\\u0026/g, '&').replace(/&amp;/g, '&');
  if (out.startsWith('//')) out = 'https:' + out;
  else if (out.startsWith('/')) out = ORIGIN + out;
  return out;
};

// يقتطع قوساً متوازناً من نص كبير مع تجاهل ما داخل النصوص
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

function parseObject(raw) {
  try { return JSON.parse(raw); } catch {}
  return JSON.parse(raw.replace(/,\s*([}\]])/g, '$1')); // فاصلة زائدة
}

const meta = (html, name) =>
  html.match(new RegExp(`<meta[^>]+(?:property|name)="${name}"[^>]+content="([^"]*)"`, 'i'))?.[1] || '';

const qualityOf = url => Number(url.match(/_(\d{3,4})P[_.]/i)?.[1]) || 0;

/* ---------- استخراج الجودات بثلاث طرق ---------- */
async function resolve(defs) {
  const out = [];
  const remote = [];

  for (const m of defs) {
    if (!m || typeof m !== 'object') continue;
    if (!/mp4/i.test(String(m.format || 'mp4'))) continue;
    if (m.videoUrl) out.push({ url: clean(m.videoUrl), quality: num(m.quality), bitrate: num(m.bitrate) });
    else if (m.remoteUrl || m.url) remote.push(clean(m.remoteUrl || m.url));
  }

  // ملفات الجودة العالية بتيجي عبر remoteUrl يرجّع JSON
  const lists = await Promise.all(remote.map(async link => {
    try {
      const res = await get(link, 'application/json, text/plain, */*');
      const items = await res.json();
      return Array.isArray(items) ? items : [];
    } catch { return []; }
  }));

  for (const items of lists) {
    for (const item of items) {
      if (item?.videoUrl) out.push({ url: clean(item.videoUrl), quality: num(item.quality), bitrate: num(item.bitrate) });
    }
  }
  return out;
}

function scrapeUrls(html) {
  return (html.match(/https?:\/\/[^"'\\\s]+?\.mp4[^"'\\\s]*/g) || [])
    .map(clean)
    .map(url => ({ url, quality: qualityOf(url), bitrate: 0 }));
}

async function read(html) {
  if (html.length < 2000) throw new Error('صفحة قصيرة');

  let found = [];

  // 1) flashvars (الطريقة الأصلية)
  const at = html.search(/flashvars_\w+\s*=\s*\{/);
  if (at >= 0) {
    const raw = balanced(html, at, '{', '}');
    if (raw) {
      try {
        const data = parseObject(raw);
        found = await resolve(Array.isArray(data.mediaDefinitions) ? data.mediaDefinitions : []);
        var info = { title: data.video_title, thumb: data.image_url, duration: data.video_duration };
      } catch {}
    }
  }

  // 2) مصفوفة mediaDefinitions مجردة في الصفحة
  if (!found.length) {
    const at2 = html.search(/mediaDefinitions"\s*:\s*\[/);
    const raw2 = at2 >= 0 ? balanced(html, at2, '[', ']') : null;
    if (raw2) {
      try { found = await resolve(JSON.parse(raw2.replace(/,\s*([}\]])/g, '$1'))); } catch {}
    }
  }

  // 3) لقط أي رابط mp4 مباشر من الـ HTML
  if (!found.length) found = scrapeUrls(html);

  // نفضّل سيرفرات phncdn لأن download.js مسموح لها فقط
  const seen = new Set();
  const unique = found.filter(v => v.url && !seen.has(v.url) && seen.add(v.url));
  const cdn = unique.filter(v => /(^|\.)phncdn\.com$/i.test(new URL(v.url).hostname));
  const variants = (cdn.length ? cdn : unique).sort((a, b) => b.quality - a.quality);

  if (!variants.length) {
    if (/is--premium|premium-video/i.test(html)) throw new Error('فيديو مدفوع');
    throw new Error('لا يوجد ملف MP4');
  }

  return {
    title: (info?.title || meta(html, 'og:title') || '').replace(/\s*-\s*Pornhub\.com$/i, ''),
    thumbnail: clean(info?.thumb || meta(html, 'og:image')),
    duration: Number(info?.duration || meta(html, 'video:duration')) || 0,
    variants
  };
}

export async function GET(request) {
  const key = keyOf(new URL(request.url).searchParams.get('url'));
  if (!key) return fail('رابط بورنهاب غير صحيح. الصق رابط الفيديو كامل من المتصفح.', 400);

  const errors = [];
  let data = null;

  for (const url of [`${ORIGIN}/view_video.php?viewkey=${encodeURIComponent(key)}`, `${ORIGIN}/embed/${encodeURIComponent(key)}`]) {
    try {
      data = await read(await (await get(url)).text());
      break;
    } catch (e) {
      errors.push(`${url.includes('/embed/') ? 'embed' : 'page'}: ${e.message}`);
    }
  }

  if (!data) {
    console.error('pornhub:', errors.join(' | '));
    const blocked = errors.some(e => e.includes('403'));
    return fail(
      blocked
        ? 'بورنهاب رافض طلب السيرفر (403). جرّب بعد دقيقة، ولو استمر فالموقع محتاج كوكيز جاهزة.'
        : 'تعذر جلب الفيديو. الفيديوهات المدفوعة والخاصة مش هتتحمّل.',
      502,
      errors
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
