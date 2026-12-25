// GET /api/pornhub?url=... => محاولة استخراج بيانات الفيديو مع كوكيز وحلّ غير مباشر محدود
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const fail = (error, status, details) =>
  Response.json(details ? { error, details } : { error }, { status });

const keyOf = value => {
  try {
    const u = new URL(value);
    if (!/(^|\.)pornhub\.com$/i.test(u.hostname)) return null;

    const fromQuery = u.searchParams.get('viewkey');
    const fromPath = u.pathname.match(/\/(?:embed|view_video(?:\.php)?)\/?([a-z0-9_-]{5,64})/i)?.[1];
    const key = (fromQuery || fromPath || '').trim();

    return /^[a-z0-9_-]{5,64}$/i.test(key) ? key : null;
  } catch {
    return null;
  }
};

function extractCookieHeader(res) {
  const getSetCookie = res.headers.getSetCookie?.();
  const rawList = Array.isArray(getSetCookie) && getSetCookie.length
    ? getSetCookie
    : (res.headers.get('set-cookie') || '').split(/,(?=\s*[^;=]+=[^;=]+)/);

  return rawList
    .map(part => part.split(';')[0]?.trim())
    .filter(Boolean)
    .join('; ');
}

async function fetchWithCookies(url, cookieJar, accept = 'text/html,application/xhtml+xml') {
  const headers = {
    'User-Agent': UA,
    Accept: accept,
    'Accept-Language': 'en-US,en;q=0.9',
    Referer: 'https://www.xnxx-arabic.com/',
  };
  if (cookieJar.value) headers.Cookie = cookieJar.value;

  const res = await fetch(url, {
    headers,
    redirect: 'follow',
    signal: AbortSignal.timeout(12000),
  });

  const incoming = extractCookieHeader(res);
  if (incoming) {
    const merged = new Map();
    for (const pair of `${cookieJar.value}; ${incoming}`.split('; ')) {
      const idx = pair.indexOf('=');
      if (idx > 0) merged.set(pair.slice(0, idx), pair.slice(idx + 1));
    }
    cookieJar.value = [...merged.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`);
  return res;
}

function objectAt(text, from) {
  const start = text.indexOf('{', from);
  if (start < 0) return null;

  let depth = 0;
  let quote = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (lineComment) {
      if (ch === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (ch === '*' && next === '/') {
        blockComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === quote) quote = '';
      continue;
    }

    if (ch === '/' && next === '/') {
      lineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      blockComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

function parseFlashvarsObject(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    const cleaned = raw
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/([{,]\s*)([A-Za-z0-9_$]+)\s*:/g, '$1"$2":')
      .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_, s) => `"${s.replace(/"/g, '\\"')}"`);
    return JSON.parse(cleaned);
  }
}

const abs = u => {
  if (!u || typeof u !== 'string') return '';
  if (u.startsWith('//')) return 'https:' + u;
  if (u.startsWith('/')) return 'https://www.pornhub.com' + u;
  return u;
};

function normalizeQuality(q) {
  if (Array.isArray(q)) {
    const nums = q.map(x => parseInt(String(x), 10)).filter(Number.isFinite);
    return nums.length ? Math.max(...nums) : 0;
  }
  const n = parseInt(String(q ?? ''), 10);
  return Number.isFinite(n) ? n : 0;
}

async function resolveMediaDefinitions(defs, cookieJar) {
  const results = [];

  for (const m of defs) {
    if (!m || typeof m !== 'object') continue;
    const format = String(m.format || '');
    const isMp4 = /mp4/i.test(format) || !format;
    if (!isMp4) continue;

    const quality = normalizeQuality(m.quality);
    const bitrate = Number(m.bitrate) || 0;

    if (typeof m.videoUrl === 'string' && m.videoUrl) {
      results.push({ url: abs(m.videoUrl), quality, bitrate });
      continue;
    }

    const endpoint = abs(m.remoteUrl || m.url || '');
    if (!endpoint) continue;

    try {
      const u = new URL(endpoint);
      if (!/(^|\.)pornhub\.com$/i.test(u.hostname)) continue;

      const res = await fetchWithCookies(endpoint, cookieJar, 'application/json,text/plain,*/*');
      const items = await res.json();
      if (Array.isArray(items)) {
        for (const item of items) {
          if (item?.videoUrl) {
            results.push({
              url: abs(item.videoUrl),
              quality: normalizeQuality(item.quality || quality),
              bitrate: Number(item.bitrate) || bitrate,
            });
          }
        }
      }
    } catch {
      // تجاهل المدخل غير القابل للحلّ والاستمرار مع البقية
    }
  }

  const seen = new Set();
  return results
    .filter(v => v.url && !seen.has(v.url) && seen.add(v.url))
    .sort((a, b) => b.quality - a.quality || b.bitrate - a.bitrate);
}

async function read(html, cookieJar) {
  const match = html.match(/flashvars_\w+\s*=\s*\{/);
  if (!match || match.index === undefined) {
    throw new Error('PARSE_NO_FLASHVARS: لا توجد بيانات flashvars في الصفحة');
  }

  const raw = objectAt(html, match.index);
  if (!raw) {
    throw new Error('PARSE_INCOMPLETE: بيانات flashvars غير مكتملة');
  }

  const data = parseFlashvarsObject(raw);
  const defs = Array.isArray(data?.mediaDefinitions) ? data.mediaDefinitions : [];
  const variants = await resolveMediaDefinitions(defs, cookieJar);

  if (!variants.length) {
    throw new Error('NO_MP4_VARIANTS: تعذر العثور على رابط MP4 قابل للاستخدام');
  }

  return {
    title: typeof data?.video_title === 'string' ? data.video_title : '',
    thumbnail: abs(data?.image_url || ''),
    duration: Number(data?.video_duration) || 0,
    variants,
  };
}

export async function GET(request) {
  const rawUrl = new URL(request.url).searchParams.get('url') || '';
  const key = keyOf(rawUrl);
  if (!key) return fail('رابط غير صحيح.', 400);

  const candidates = [
    `https://www.pornhub.com/view_video.php?viewkey=${encodeURIComponent(key)}`,
    `https://www.pornhub.com/embed/${encodeURIComponent(key)}`,
  ];

  const cookieJar = { value: '' };
  const errors = [];
  let data;

  for (const url of candidates) {
    try {
      const res = await fetchWithCookies(url, cookieJar);
      const html = await res.text();
      data = await read(html, cookieJar);
      break;
    } catch (e) {
      errors.push(e?.message || String(e));
    }
  }

  if (!data) {
    console.error('pornhub route error:', errors);
    return fail(
      'تعذر جلب الفيديو.',
      502,
      process.env.NODE_ENV === 'development' ? errors : undefined
    );
  }

  return Response.json(
    {
      id: key.replace(/\D/g, '') || key,
      ref: `https://www.pornhub.com/view_video.php?viewkey=${encodeURIComponent(key)}`,
      author: 'Pornhub',
      handle: '',
      text: data.title,
      videos: [{ thumbnail: data.thumbnail, duration: data.duration, variants: data.variants }],
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
