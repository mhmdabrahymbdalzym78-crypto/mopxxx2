// GET /api/pornhub?url=... => بيانات فيديو بورنهاب من flashvars
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const fail = (error, status) => Response.json({ error }, { status });

const keyOf = value => {
  try {
    const u = new URL(value);
    if (!/(^|\.)pornhub\.com$/.test(u.hostname)) return null;
    const key = u.searchParams.get('viewkey') || u.pathname.match(/\/(?:embed|view_video)\/?([a-z]+\d+)/i)?.[1];
    return key && /^[a-z0-9_-]{6,64}$/i.test(key) ? key : null;
  } catch { return null; }
};

function objectAt(text, from) {
  const start = text.indexOf('{', from);
  if (start < 0) return null;
  let depth = 0, quote = '';
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

async function page(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'en-US,en;q=0.9' },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.text();
}

const abs = u => u.startsWith('//') ? 'https:' + u : u.startsWith('/') ? 'https://www.pornhub.com' + u : u;

function read(html) {
  const at = html.search(/flashvars_\w+\s*=/);
  if (at < 0) throw new Error('لا توجد بيانات في الصفحة');
  const raw = objectAt(html, at);
  if (!raw) throw new Error('بيانات الفيديو غير مكتملة');
  const data = JSON.parse(raw);
  const seen = new Set();
  const variants = (data.mediaDefinitions || [])
    .filter(m => m.videoUrl && /mp4/i.test(m.format || 'mp4'))
    .map(m => ({ url: abs(m.videoUrl), quality: parseInt(m.quality, 10) || 0, bitrate: 0 }))
    .filter(v => !seen.has(v.url) && seen.add(v.url))
    .sort((a, b) => b.quality - a.quality);
  if (!variants.length) throw new Error('لا يوجد ملف MP4 (قد يكون الفيديو مدفوعاً)');
  return { title: data.video_title, thumbnail: data.image_url, duration: Number(data.video_duration) || 0, variants };
}

export async function GET(request) {
  const key = keyOf(new URL(request.url).searchParams.get('url') || '');
  if (!key) return fail('رابط بورنهاب غير صحيح.', 400);

  let data, error;
  for (const url of ['https://www.pornhub.com/view_video.php?viewkey=' + key, 'https://www.pornhub.com/embed/' + key]) {
    try { data = read(await page(url)); break; } catch (e) { error = e; }
  }
  if (!data) {
    console.error('pornhub:', error?.message);
    return fail('تعذر جلب الفيديو. قد يكون خاصاً أو محظوراً، حاول بعد قليل.', 502);
  }

  return Response.json({
    id: key.replace(/\D/g, '') || key,
    ref: 'https://www.pornhub.com/view_video.php?viewkey=' + key,
    author: 'Pornhub', handle: '', text: data.title || '',
    videos: [{ thumbnail: data.thumbnail, duration: data.duration, variants: data.variants }]
  }, { headers: { 'Cache-Control': 's-maxage=300' } });
}
