// GET /api/video?id=123  => بيانات المنشور وجودات الفيديو (3 مصادر احتياطية)
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; XStream/2.0)', Accept: 'application/json' };

async function getJson(url) {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

function variants(list) {
  const seen = new Set();
  return list
    .map(v => ({ url: v.url || v.src, bitrate: v.bitrate || 0, width: v.width, height: v.height }))
    .filter(v => v.url?.startsWith('https://video.twimg.com/') && /\.mp4(\?|$)/i.test(v.url) && !seen.has(v.url) && seen.add(v.url))
    .map(v => {
      const m = v.url.match(/\/(\d+)x(\d+)\//);
      const side = m ? Math.min(+m[1], +m[2]) : Math.min(v.width || 0, v.height || 0);
      return { url: v.url, bitrate: v.bitrate, quality: side || 0 };
    })
    .sort((a, b) => b.quality - a.quality || b.bitrate - a.bitrate);
}

// رابط البث المقسّم (HLS) إن وجد
const hlsOf = list => list.map(v => v?.url || v?.src).find(u => u?.startsWith('https://video.twimg.com/') && /\.m3u8(\?|$)/.test(u));

const clean = videos => videos.filter(v => v.variants.length);

const sources = [
  async id => {
    const d = await getJson(`https://api.fxtwitter.com/i/status/${id}`);
    const t = d.tweet || d.status;
    return {
      author: t.author?.name, handle: t.author?.screen_name, text: t.text,
      videos: clean((t.media?.videos || []).map(m => ({
        thumbnail: m.thumbnail_url, duration: m.duration,
        hls: hlsOf([...(m.variants || []), ...(m.formats || []), m]),
        variants: variants([...(m.variants || []), ...(m.formats || []), m])
      })))
    };
  },
  async id => {
    const d = await getJson(`https://api.vxtwitter.com/i/status/${id}`);
    return {
      author: d.user_name, handle: d.user_screen_name, text: d.text,
      videos: clean((d.media_extended || []).filter(m => m.type !== 'image').map(m => ({
        thumbnail: m.thumbnail_url, duration: (m.duration_millis || 0) / 1000,
        variants: variants([{ url: m.url, width: m.size?.width, height: m.size?.height }])
      })))
    };
  },
  async id => {
    const token = ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
    const d = await getJson(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&token=${token}&lang=en`);
    return {
      author: d.user?.name, handle: d.user?.screen_name, text: d.text,
      videos: clean((d.mediaDetails || []).filter(m => m.video_info).map(m => ({
        thumbnail: m.media_url_https, duration: (m.video_info.duration_millis || 0) / 1000,
        hls: hlsOf(m.video_info.variants || []),
        variants: variants(m.video_info.variants || [])
      })))
    };
  }
];

export async function GET(request) {
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!/^\d{1,25}$/.test(id)) return Response.json({ error: 'رابط غير صحيح.' }, { status: 400 });

  // نسأل كل المصادر معاً وندمج الجودات، فقد يعرض مصدر جودات لا يعرضها غيره
  const results = await Promise.allSettled(sources.map(source => source(id)));
  const posts = results.filter(r => r.status === 'fulfilled').map(r => r.value);
  results.filter(r => r.status === 'rejected').forEach(r => console.error('source failed:', r.reason.message));

  const found = posts.filter(p => p.videos.length).sort((a, b) => b.videos.length - a.videos.length);
  if (!found.length) {
    return posts.length
      ? Response.json({ error: 'لا يوجد فيديو في هذا المنشور.' }, { status: 404 })
      : Response.json({ error: 'تعذر جلب المنشور. تأكد أن الحساب عام ثم حاول مجدداً.' }, { status: 502 });
  }

  // معرّف الملف داخل رابط X لمطابقة نفس الفيديو بين المصادر
  const mediaKey = url => url.match(/video\.twimg\.com\/[^/]+\/(\d+)\//)?.[1];
  const post = found[0];
  post.videos = post.videos.map((video, index) => {
    const key = mediaKey(video.variants[0].url);
    const same = found.slice(1).map(p => key
      ? p.videos.find(v => mediaKey(v.variants[0].url) === key)
      : p.videos.length === post.videos.length ? p.videos[index] : null).filter(Boolean);
    const all = [video, ...same].flatMap(v => v.variants);
    const seen = new Set();
    return {
      ...video,
      hls: [video, ...same].find(v => v.hls)?.hls,
      duration: video.duration || same.find(v => v.duration)?.duration || 0,
      variants: all
        .sort((a, b) => b.quality - a.quality || b.bitrate - a.bitrate)
        .filter(v => { const k = v.quality || v.url; return !seen.has(k) && seen.add(k); })
    };
  });
  return Response.json({ id, ...post }, { headers: { 'Cache-Control': 's-maxage=300' } });
}
