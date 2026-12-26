// GET /api/pornhub?url=... => بيانات فيديو متاح لك الوصول إليه
export const maxDuration = 60;

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const ORIGIN = 'https://www.pornhub.com';
const KEY = /^[a-z0-9_-]{5,64}$/i;
const PH_HOST = /(^|\.)pornhub\.(com|org)$/i;
const CDN_HOST = /(^|\.)phncdn\.com$/i;

const fail = (error, status, details) =>
  Response.json(details ? { error, details } : { error }, { status });

function keyOf(value) {
  const raw = String(value || '').trim();

  if (KEY.test(raw)) return raw;

  try {
    const url = new URL(raw);

    if (!PH_HOST.test(url.hostname)) return null;

    const key =
      url.searchParams.get('viewkey') ||
      url.pathname.match(
        /\/(?:embed|view_video(?:\.php)?)\/?([a-z0-9_-]{5,64})/i
      )?.[1] ||
      '';

    return KEY.test(key.trim()) ? key.trim() : null;
  } catch {
    return null;
  }
}

/* ---------- كوكيز مشتركة بين الطلبات ---------- */
const jar = { value: '' };

function storeCookies(res) {
  const list =
    res.headers.getSetCookie?.() ||
    [res.headers.get('set-cookie') || ''];

  const pairs = list.flatMap(cookie =>
    cookie.split(/,(?=\s*[^;=]+=[^;=]+)/)
  );

  if (!pairs.length) return;

  const merged = new Map();

  for (const pair of `${jar.value}; ${pairs
    .map(item => item.split(';')[0])
    .join('; ')}`.split('; ')) {
    const at = pair.indexOf('=');
    if (at > 0) merged.set(pair.slice(0, at), pair.slice(at + 1));
  }

  jar.value = [...merged]
    .map(([key, value]) => `${key}=${value}`)
    .join('; ');
}

function isAllowedHost(hostname) {
  return (
    hostname === 'pornhub.com' ||
    hostname === 'www.pornhub.com' ||
    PH_HOST.test(hostname) ||
    CDN_HOST.test(hostname)
  );
}

async function get(url, accept = 'text/html,application/xhtml+xml', depth = 0) {
  if (depth > 5) throw new Error('تجاوز عدد إعادة التوجيه المسموح');

  let parsed;

  try {
    parsed = new URL(url);
  } catch {
    throw new Error('رابط غير صالح');
  }

  if (parsed.protocol !== 'https:' || !isAllowedHost(parsed.hostname)) {
    throw new Error('نطاق غير مسموح');
  }

  const headers = {
    'User-Agent': UA,
    Accept: accept,
    'Accept-Language': 'en-US,en;q=0.9',
    Referer: ORIGIN + '/',
    Origin: ORIGIN
  };

  if (jar.value) headers.Cookie = jar.value;

  const res = await fetch(parsed.href, {
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(9000)
  });

  storeCookies(res);

  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get('location');
    if (!location) throw new Error('إعادة توجيه بلا وجهة');

    const target = new URL(location, parsed);

    if (
      target.protocol !== 'https:' ||
      !isAllowedHost(target.hostname)
    ) {
      throw new Error('إعادة توجيه إلى نطاق غير مسموح');
    }

    return get(target.href, accept, depth + 1);
  }

  if (!res.ok) throw new Error('HTTP ' + res.status);

  return res;
}

/* ---------- أدوات قراءة ---------- */
const num = value => {
  if (Array.isArray(value)) {
    const numbers = value.map(item => parseInt(item, 10) || 0);
    return Math.max(0, ...numbers);
  }

  const number = parseInt(String(value ?? ''), 10);
  return Number.isFinite(number) ? number : 0;
};

const clean = value => {
  if (typeof value !== 'string' || !value) return '';

  let output = value
    .replace(/\\\//g, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/&amp;/g, '&')
    .trim();

  if (output.startsWith('//')) output = 'https:' + output;
  else if (output.startsWith('/')) output = ORIGIN + output;

  return output;
};

function safeMediaUrl(value) {
  const raw = clean(value);
  if (!raw) return '';

  try {
    const url = new URL(raw);

    if (url.protocol !== 'https:') return '';
    if (!CDN_HOST.test(url.hostname)) return '';

    return url.href;
  } catch {
    return '';
  }
}

// يقتطع قوساً متوازناً من نص كبير مع تجاهل ما داخل النصوص
function balanced(text, from, open, close) {
  const start = text.indexOf(open, from);
  if (start < 0) return null;

  let depth = 0;
  let quote = '';
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const char = text[i];

    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }

    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      continue;
    }

    if (char === open) depth++;
    else if (char === close) {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }

  return null;
}

function parseObject(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return JSON.parse(raw.replace(/,\s*([}\]])/g, '$1'));
  }
}

const meta = (html, name) => {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];

  for (const tag of tags) {
    const key =
      tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1];
    const value =
      tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1];

    if (key?.toLowerCase() === name.toLowerCase() && value != null) {
      return value
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, '&');
    }
  }

  return '';
};

const qualityOf = url =>
  Number(url.match(/_(\d{3,4})P[_.]/i)?.[1]) || 0;

/* ---------- استخراج الجودات ---------- */
async function resolve(definitions) {
  const output = [];
  const remoteLinks = [];

  for (const item of definitions) {
    if (!item || typeof item !== 'object') continue;
    if (!/mp4/i.test(String(item.format || 'mp4'))) continue;

    const directUrl = safeMediaUrl(item.videoUrl);
    const remoteUrl = safeMediaUrl(item.remoteUrl || item.url);

    if (directUrl) {
      output.push({
        url: directUrl,
        quality: num(item.quality),
        bitrate: num(item.bitrate)
      });
    } else if (remoteUrl) {
      remoteLinks.push(remoteUrl);
    }
  }

  const lists = await Promise.all(
    remoteLinks.map(async link => {
      try {
        const response = await get(
          link,
          'application/json, text/plain, */*'
        );
        const items = await response.json();
        return Array.isArray(items) ? items : [];
      } catch {
        return [];
      }
    })
  );

  for (const items of lists) {
    for (const item of items) {
      const url = safeMediaUrl(item?.videoUrl);

      if (url) {
        output.push({
          url,
          quality: num(item.quality),
          bitrate: num(item.bitrate)
        });
      }
    }
  }

  return output;
}

function scrapeUrls(html) {
  const matches =
    html.match(/https?:\/\/[^"'\\\s]+?\.mp4[^"'\\\s]*/gi) || [];

  return matches
    .map(raw => {
      const url = safeMediaUrl(raw);
      return url
        ? { url, quality: qualityOf(url), bitrate: 0 }
        : null;
    })
    .filter(Boolean);
}

async function read(html) {
  if (html.length < 2000) throw new Error('صفحة قصيرة');

  let found = [];
  let info = {};

  // 1) flashvars
  const flashvarsAt = html.search(/flashvars_\w+\s*=\s*\{/);

  if (flashvarsAt >= 0) {
    const raw = balanced(html, flashvarsAt, '{', '}');

    if (raw) {
      try {
        const data = parseObject(raw);
        found = await resolve(
          Array.isArray(data.mediaDefinitions)
            ? data.mediaDefinitions
            : []
        );

        info = {
          title: data.video_title,
          thumb: data.image_url,
          duration: data.video_duration
        };
      } catch {
        // جرّب طرق الاستخراج الأخرى إذا فشل تحليل flashvars.
      }
    }
  }

  // 2) mediaDefinitions داخل الصفحة
  if (!found.length) {
    const definitionsAt = html.search(/mediaDefinitions"\s*:\s*\[/);
    const raw =
      definitionsAt >= 0
        ? balanced(html, definitionsAt, '[', ']')
        : null;

    if (raw) {
      try {
        found = await resolve(parseObject(raw));
      } catch {
        // جرّب البحث عن روابط مباشرة بعد فشل التحليل.
      }
    }
  }

  // 3) روابط MP4 الظاهرة مباشرة
  if (!found.length) found = scrapeUrls(html);

  const seen = new Set();
  const unique = found.filter(item => {
    if (!item?.url || seen.has(item.url)) return false;
    seen.add(item.url);
    return true;
  });

  const cdn = unique.filter(item => {
    try {
      return CDN_HOST.test(new URL(item.url).hostname);
    } catch {
      return false;
    }
  });

  const variants = (cdn.length ? cdn : unique).sort(
    (a, b) => b.quality - a.quality
  );

  if (!variants.length) {
    if (/is--premium|premium-video/i.test(html)) {
      throw new Error('فيديو مدفوع');
    }

    throw new Error('لا يوجد ملف MP4');
  }

  const durationValue = info.duration || meta(html, 'video:duration');

  return {
    title: (info.title || meta(html, 'og:title') || '')
      .replace(/\s*-\s*Pornhub\.com$/i, ''),
    thumbnail: clean(info.thumb || meta(html, 'og:image')),
    duration: Number(durationValue) || 0,
    variants
  };
}

export async function GET(request) {
  const requestUrl = new URL(request.url);
  const key = keyOf(requestUrl.searchParams.get('url'));

  if (!key) {
    return fail(
      'رابط بورنهاب غير صحيح. الصق رابط الفيديو كاملًا من المتصفح.',
      400
    );
  }

  const errors = [];
  let data = null;

  const urls = [
    `${ORIGIN}/view_video.php?viewkey=${encodeURIComponent(key)}`,
    `${ORIGIN}/embed/${encodeURIComponent(key)}`
  ];

  for (const url of urls) {
    try {
      const response = await get(url);
      data = await read(await response.text());
      break;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : String(error);

      errors.push(
        `${url.includes('/embed/') ? 'embed' : 'page'}: ${message}`
      );
    }
  }

  if (!data) {
    console.error('pornhub:', errors.join(' | '));

    const blocked = errors.some(error => error.includes('403'));

    return fail(
      blocked
        ? 'الموقع رفض طلب السيرفر (403).'
        : 'تعذر جلب بيانات الفيديو. قد يكون خاصًا أو مدفوعًا أو غير متاح.',
      502,
      errors
    );
  }

  return Response.json(
    {
      id: key.replace(/\D/g, '') || key,
      ref: `${ORIGIN}/view_video.php?viewkey=${encodeURIComponent(key)}`,
      author: 'Pornhub',
      handle: '',
      text: data.title,
      videos: [
        {
          thumbnail: data.thumbnail,
          duration: data.duration,
          variants: data.variants
        }
      ]
    },
    {
      headers: {
        'Cache-Control': 'no-store'
      }
    }
  );
}
