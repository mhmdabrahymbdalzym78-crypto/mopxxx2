// GET /api/download?url=...&name=...  => يمرر ملف الفيديو من سيرفر X (بث بدون حد 4.5MB)
export async function GET(request) {
  const params = new URL(request.url).searchParams;
  let target;
  try { target = new URL(params.get('url')); } catch { target = null; }
  // حماية: لا نسمح إلا بفيديوهات X حتى لا يُستغل السيرفر كبروكسي مفتوح
  if (!target || target.protocol !== 'https:' || target.host !== 'video.twimg.com' || !target.pathname.endsWith('.mp4')) {
    return new Response('رابط غير مسموح', { status: 400 });
  }

  const range = request.headers.get('range');
  let upstream;
  try {
    upstream = await fetch(target, { headers: range ? { Range: range } : {}, redirect: 'error' });
  } catch {
    return new Response('تعذر الاتصال بسيرفر الفيديو', { status: 502 });
  }
  if (!upstream.ok) return new Response('سيرفر X رفض الطلب: ' + upstream.status, { status: 502 });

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
