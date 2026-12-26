export const maxDuration = 60;

const ORIGIN = 'https://www.pornhub.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const VIDEO_KEY = /^[a-z0-9_-]{5,64}$/i;
const PORNHUB_HOST = /(^|\.)pornhub\.(com|org)$/i;
const CDN_HOST = /(^|\.)phncdn\.com$/i;

const fail = (error, status, details) =>
  Response.json(
    details ? { error, details } : { error },
    { status }
  );

function extractInputUrl(value) {
  const input = String(value || '').trim();
  if (!input) return '';

  // يقبل رابطًا مباشرًا أو كود iframe يحتوي على src.
  const src = input.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
  return (src || input).trim();
}

function keyOf(value) {
  const input = extractInputUrl(value);

  // يقبل المفتاح مباشرة.
  if (VIDEO_KEY.test(input)) return input;

  try {
    const url = new URL(input);

    if (!PORNHUB_HOST.test(url.hostname)) return null;

    const key =
      url.searchParams.get('viewkey') ||
      url.pathname.match(
        /\/(?:embed|view_video(?:\.php)?)\/?([a-z0-9_-]{5,64})/i
      )?.[1] ||
      '';

    return VIDEO_KEY.test(key) ? key : null;
  } catch {
    return null;
  }
}

function isAllowedHost(hostname) {
  return (
    hostname === 'pornhub.com' ||
    hostname === 'www.pornhub.com' ||
    PORNHUB_HOST.test(hostname) ||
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

  const response = await fetch(parsed.href, {
    headers: {
      'User-Agent': UA,
      Accept: accept,
      'Accept-Language': 'en-US,en;q=0.9',
      Referer: ORIGIN + '/',
      Origin: ORIGIN
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(12000)
  });

  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get('location');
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

  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

function cleanUrl(value) {
  if (typeof value !== 'string' || !value) return '';

  let url = value
    .replace(/\\\//g, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/&amp;/g, '&')
    .trim();

  if (url.startsWith('//')) url = 'https:' + url;
  else if (url.startsWith('/')) url = ORIGIN + url;

  return url;
}

function safeVideoUrl(value) {
  const cleaned = cleanUrl(value);
  if (!cleaned) return '';

  try {
    const url = new URL(cleaned);
    if (url.protocol !== 'https:' || !CDN_HOST.test(url.hostname)) {
      return '';
    }
    return url.href;
  } catch {
    return '';
  }
}

function numberValue(value) {
  if (Array.isArray(value)) {
    return Math.max(0, ...value.map(item => parseInt(item, 10) || 0));
  }

  const number = parseInt(String(value ?? ''), 10);
  return Number.isFinite(number) ? number : 0;
}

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

function parseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return JSON.parse(raw.replace(/,\s*([}\]])/g, '$1'));
  }
}

function getMeta(html, name) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];

  for (const tag of tags) {
    const key =
      tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1];
    const content =
      tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1];

    if (key?.toLowerCase() === name.toLowerCase() && content != null) {
      return content
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, '&');
    }
  }

  return '';
}

function qualityOf(url) {
  return Number(url.match(/_(\d{3,4})P[_.]/i)?.[1]) || 0;
}

async function resolveMedia(definitions) {
  const results = [];
  const remoteUrls = [];

  for (const item of definitions) {
    if (!item || typeof item !== 'object') continue;
    if (!/mp4/i.test(String(item.format || 'mp4'))) continue;

    const directUrl = safeVideoUrl(item.videoUrl);
    const remoteUrl = safeVideoUrl(item.remoteUrl || item.url);

    if (directUrl) {
      results.push({
        url: directUrl,
        quality: numberValue(item.quality),
        bitrate: numberValue(item.bitrate)
      });
    } else if (remoteUrl) {
      remoteUrls.push(remoteUrl);
    }
  }

  const lists = await Promise.all(
    remoteUrls.map(async url => {
      try {
        const response = await get(url, 'application/json, text/plain, */*');
        const json = await response.json();
        return Array.isArray(json) ? json : [];
      } catch {
        return [];
      }
    })
  );

  for (const list of lists) {
    for (const item of list) {
      const url = safeVideoUrl(item?.videoUrl);
      if (!url) continue;

      results.push({
        url,
        quality: numberValue(item.quality),
        bitrate: numberValue(item.bitrate)
      });
    }
  }

  return results;
}

function scrapeMp4Urls(html) {
  const matches =
    html.match(/https?:\/\/[^"'\\\s]+?\.mp4[^"'\\\s]*/gi) || [];

  return matches
    .map(raw => {
      const url = safeVideoUrl(raw);
      if (!url) return null;

      return {
        url,
        quality: qualityOf(url),
        bitrate: 0
      };
    })
    .filter(Boolean);
}

async function parseVideoPage(html) {
  if (html.length < 1000) throw new Error('الصفحة المستلمة قصيرة');

  let variants = [];
  let info = {};

  const flashvarsAt = html.search(/flashvars_\w+\s*=\s*\{/);

  if (flashvarsAt >= 0) {
    const raw = balanced(html, flashvarsAt, '{', '}');

    if (raw) {
      try {
        const data = parseJson(raw);
        variants = await resolveMedia(
          Array.isArray(data.mediaDefinitions) ? data.mediaDefinitions : []
        );

        info = {
          title: data.video_title,
          thumbnail: data.image_url,
          duration: data.video_duration
        };
      } catch {
        // انتقل إلى طريقة الاستخراج التالية.
      }
    }
  }

  if (!variants.length) {
    const definitionsAt = html.search(/mediaDefinitions"\s*:\s*\[/);
    const raw =
      definitionsAt >= 0
        ? balanced(html, definitionsAt, '[', ']')
        : null;

    if (raw) {
      try {
        variants = await resolveMedia(parseJson(raw));
      } catch {
        // انتقل إلى البحث عن روابط MP4 مباشرة.
      }
    }
  }

  if (!variants.length) variants = scrapeMp4Urls(html);

  const seen = new Set();
  variants = variants.filter(item => {
    if (!item?.url || seen.has(item.url)) return false;
    seen.add(item.url);
    return true;
  });

  variants.sort((a, b) => b.quality - a.quality);

  if (!variants.length) {
    if (/is--premium|premium-video/i.test(html)) {
      throw new Error('الفيديو غير متاح للاستخراج');
    }
    throw new Error('لم يتم العثور على رابط فيديو مباشر');
  }

  return {
    title: (info.title || getMeta(html, 'og:title') || '')
      .replace(/\s*-\s*Pornhub\.com$/i, ''),
    thumbnail: cleanUrl(info.thumbnail || getMeta(html, 'og:image')),
    duration: Number(info.duration || getMeta(html, 'video:duration')) || 0,
    variants
  };
}

export async function GET(request) {
  const requestUrl = new URL(request.url);
  const key = keyOf(requestUrl.searchParams.get('url'));

  if (!key) {
    return fail(
      'الرابط غير صالح. أرسل رابط الفيديو أو رابط التضمين أو كود iframe.',
      400
    );
  }

  const urls = [
    `${ORIGIN}/view_video.php?viewkey=${encodeURIComponent(key)}`,
    `${ORIGIN}/embed/${encodeURIComponent(key)}`
  ];

  const errors = [];
  let data = null;

  for (const url of urls) {
    try {
      const response = await get(url);
      data = await parseVideoPage(await response.text());
      break;
    } catch (error) {
      errors.push(
        `${url.includes('/embed/') ? 'embed' : 'page'}: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }

  if (!data) {
    console.error('pornhub API:', errors.join(' | '));

    return fail(
      errors.some(error => error.includes('403'))
        ? 'الموقع رفض الطلب (403).'
        : 'تعذر جلب بيانات الفيديو. قد يكون الفيديو غير متاح أو أن الموقع غيّر طريقة عرض الصفحة.',
      502,
      errors
    );
  }

  return Response.json(
    {
      id: key,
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
