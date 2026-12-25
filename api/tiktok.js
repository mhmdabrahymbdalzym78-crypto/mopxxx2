// GET /api/tiktok?url=...  => بيانات فيديو تيك توك (عبر خدمة tikwm)
const isTikTok = value => {
  try { const u = new URL(value); return u.protocol === 'https:' && /(^|\.)tiktok\.com$/.test(u.hostname); } catch { return false; }
};
const absolute = u => u ? new URL(u, 'https://www.tikwm.com').href : '';
const fail = (error, status) => Response.json({ error }, { status });

export async function GET(request) {
  const url = new URL(request.url).searchParams.get('url') || '';
  if (!isTikTok(url)) return fail('رابط تيك توك غير صحيح.', 400);
  try {
    const res = await fetch('https://www.tikwm.com/api/?hd=1&url=' + encodeURIComponent(url), { signal: AbortSignal.timeout(12000) });
    const json = await res.json();
    const d = json.data;
    if (json.code !== 0 || !d) return fail('تعذر جلب الفيديو. تأكد أنه عام وحاول بعد قليل.', 502);
    const duration = d.duration || 0;
    const make = (link, size, name) => link && { url: absolute(link), name, quality: 0, bitrate: size && duration ? Math.round(size * 8 / duration) : 0 };
    const variants = [make(d.hdplay, d.hd_size, 'HD'), make(d.play, d.size, 'SD')]
      .filter((v, i, all) => v && all.findIndex(o => o && o.url === v.url) === i);
    if (!variants.length || d.images) return fail('هذا المنشور لا يحتوي على فيديو.', 404);
    return Response.json({
      id: String(d.id).replace(/\D/g, ''), ref: url,
      author: d.author?.nickname, handle: d.author?.unique_id, text: d.title,
      videos: [{ thumbnail: absolute(d.cover), duration, variants }]
    });
  } catch (e) {
    console.error('tiktok:', e.message);
    return fail('خدمة تيك توك لا ترد حالياً، حاول بعد قليل.', 502);
  }
}
