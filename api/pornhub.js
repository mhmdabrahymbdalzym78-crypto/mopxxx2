// GET /api/pornhub?url=... => بيانات فيديو من flashvars
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const fail = (error, status) => Response.json({ error }, { status });

const keyOf = value => {
  try {
    const u = new URL(value);
    if (!/(^|\.)pornhub\.com$/.test(u.hostname)) return null;

    const rawKey =
      u.searchParams.get('viewkey') ||
      u.pathname.match(/\/(?:embed|view_video(?:\.php)?)\/?([a-z0-9_-]{6,64})/i)?.[1];

    if (!rawKey) return null;
    const key = rawKey.trim();
    return /^(?:ph)?[a-z0-9_-]{5,63}$/i.test(key) ? key : null;
  } catch {
    return null;
  }
};

function objectAt(text, from) {
  const start = text.indexOf('{', from);
  if (start < 0) return null;

  let depth = 0;
  let quote = '';
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];

    if (quote) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === quote) {
        quote = '';
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}' && --depth === 0) {
      return text.slice(start, i + 1);
    }
  }

  return null;
}

function parseFlashvarsObject(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    // محاولة احتياطية محدودة إذا كان الكائن بصيغة JS بسيطة وليس JSON صارماً
    const normalized = raw
      .replace(/([{,]\s*)([A-Za-z0-9_$]+)\s*:/g, '$1"$2":')
      .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_, s) => `"${s.replace(/"/g, '\\"')}"`);
    return JSON.parse(normalized);
  }
}

async function page(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.9',
      Referer: 'https://www.pornhub.com/',
    },
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

const abs = u => {
  if (!u || typeof u !== 'string') return '';
  if (u.startsWith('//')) return 'https:' + u;
  if (u.startsWith('/')) return 'https://www.pornhub.com' + u;
  return u;
};

function normalizeQuality(q) {
  if (Array.isArray(q)) {
    const nums = q.map(x => parseInt(String(x), 10)).filter(n => Number.isFinite(n));
    return nums.length ? Math.max(...nums) : 0;
  }
  const n = parseInt(String(q ?? ''), 10);
  return Number.isFinite(n) ? n : 0;
}

function read(html) {
  const at = html.search(/flashvars_\w+\s*=/);
  if (at < 0) throw new Error('لا توجد بيانات في الصفحة');

  const raw = objectAt(html, at);
  if (!raw) throw new Error('بيانات الفيديو غير مكتملة');

  const data = parseFlashvarsObject(raw);
  const defs = Array.isArray(data?.mediaDefinitions) ? data.mediaDefinitions : [];

  const seen = new Set();
  const variants = defs
    .filter(m => m && typeof m === 'object' && m.videoUrl && /mp4/i.test(String(m.format || 'mp4')))
    .map(m => ({
      url: abs(m.videoUrl),
      quality: normalizeQuality(m.quality),
      bitrate: Number(m.bitrate) || 0,
    }))
    .filter(v => v.url && !seen.has(v.url) && seen.add(v.url))
    .sort((a, b) => b.quality - a.quality || b.bitrate - a.bitrate);

  if (!variants.length) {
    throw new Error('لا يوجد ملف MP4 مباشر (قد يكون الفيديو مدفوعاً أو يتطلب جلب mediaDefinitions)');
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

  let data;
  let lastError;

  for (const url of candidates) {
    try {
      const html = await page(url);
      data = read(html);
      break;
    } catch (e) {
      lastError = e;
    }
  }

  if (!data) {
    console.error('pornhub route error:', lastError?.message || lastError);
    return fail('تعذر جلب الفيديو. قد يكون خاصاً أو محظوراً أو تغيّر شكل الصفحة.', 502);
  }

  return Response.json(
    {
      id: key.replace(/\D/g, '') || key,
      ref: `https://www.pornhub.com/view_video.php?viewkey=${encodeURIComponent(key)}`,
      author: 'Pornhub',
      handle: '',
      text: data.title,
      videos: [
        {
          thumbnail: data.thumbnail,
          duration: data.duration,
          variants: data.variants,
        },
      ],
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
