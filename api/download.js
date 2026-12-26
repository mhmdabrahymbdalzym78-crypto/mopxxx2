// GET /api/download?url=...&name=...  => يمرر ملف الفيديو من سيرفر X (بث بدون حد 4.5MB)
// السيرفرات المسموح بالتحميل منها فقط
const allowed = u => u.protocol === 'https:' && (
  (u.hostname === 'video.twimg.com' && u.pathname.endsWith('.mp4')) ||
  /(^|\.)(tikwm\.com|tiktokcdn\.com|tiktokcdn-us\.com|tiktokcdn-eu\.com|tiktokv\.com)$/.test(u.hostname));

export async function GET(request) {
  const params = new URL(request.url).searchParams;
  let target;
  try { target = new URL(params.get('url')); } catch { target = null; }
  // حماية: حتى لا يُستغل السيرفر كبروكسي مفتوح
  if (!target || !allowed(target)) {
    return new Response('رابط غير مسموح', { status: 400 });
  }

  let range = request.headers.get('range');
  // المشاهدة عبر السيرفر على أجزاء 4MB حتى لا تنقطع الملفات الكبيرة
  const open = params.has('inline') && /^bytes=(\d+)-$/.exec(range || '');
  if (open) range = `bytes=${open[1]}-${Number(open[1]) + 4 * 1024 * 1024 - 1}`;
  let upstream;
  try {
    // نتابع التحويلات يدوياً ونفحص كل رابط
    for (let hop = 0; hop < 4; hop++) {
      upstream = await fetch(target, { headers: range ? { Range: range } : {}, redirect: 'manual' });
      const next = upstream.headers.get('location');
      if (upstream.status < 300 || upstream.status > 399 || !next) break;
      target = new URL(next, target);
      if (!allowed(target)) return new Response('تحويل غير مسموح', { status: 502 });
    }
  } catch {
    return new Response('تعذر الاتصال بسيرفر الفيديو', { status: 502 });
  }
  if (!upstream.ok) return new Response('سيرفر الفيديو رفض الطلب: ' + upstream.status, { status: 502 });

  const name = (params.get('name') || 'video').replace(/[^\w-]/g, '').slice(0, 60) || 'video';
  const headers = new Headers({
    'Content-Type': 'video/mp4',
    'Content-Disposition': `${params.has('inline') ? 'inline' : 'attachment'}; filename="${name}.mp4"`,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff'
  });
  for (const h of ['content-length', 'content-range']) {
    const value = upstream.headers.get(h);
    if (value) headers.set(h, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
