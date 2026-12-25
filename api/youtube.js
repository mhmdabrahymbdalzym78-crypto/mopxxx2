// GET /api/youtube?id=VIDEOID => بيانات فيديو يوتيوب
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const ID = /^[A-Za-z0-9_-]{11}$/;
const fail = (error, status) => Response.json({ error }, { status });

async function getJson(url, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { 'User-Agent': UA, Accept: 'application/json', ...init.headers },
    signal: AbortSignal.timeout(9000)
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

const dedupe = list => {
  const seen = new Set();
  return list
    .filter(v => v.url && !seen.has(v.url) && seen.add(v.url))
    .sort((a, b) => b.quality - a.quality || b.bitrate - a.bitrate);
};

const PIPED = ['https://pipedapi.kavin.rocks', 'https://pipedapi.adminforge.de'];
async function piped(id) {
  let last;
  for (const base of PIPED) {
    try {
      const d = await getJson(`${base}/streams/${id}`);
      if (d.error) throw new Error(d.error.message || d.error);
      const variants = dedupe((d.videoStreams || [])
        .filter(s => s.url && !s.videoOnly && /^video\/mp4/.test(s.mimeType || ''))
        .map(s => ({ url: s.url, quality: parseInt(s.quality, 10) || 0, bitrate: s.bitrate || 0 })));
      if (!variants.length) throw new Error('لا توجد جودة مدموجة');
      return {
        author: d.uploader, text: d.title, duration: d.duration || 0,
        thumbnail: d.thumbnailUrl, variants
      };
    } catch (e) { last = e; }
  }
  throw last;
}

const CLIENTS = [
  { name: 'ANDROID_VR', version: '1.60.19', sdk: 32, ua: 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12; en_US; Quest 3)' },
  { name: 'ANDROID', version: '19.29.37', sdk: 30, ua: UA }
];

async function innertube(id) {
  let last;
  for (const c of CLIENTS) {
    try {
      const d = await getJson('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': c.ua },
        body: JSON.stringify({
          videoId: id,
          context: { client: { clientName: c.name, clientVersion: c.version, androidSdkVersion: c.sdk, hl: 'en', gl: 'US' } }
        })
      });
      const status = d.playabilityStatus?.status;
      if (status && status !== 'OK') throw new Error(status);
      const pick = list => list.filter(f => f.url).map(f => ({
        url: f.url, quality: f.height || 0, bitrate: f.bitrate || 0
      }));
      let variants = dedupe(pick(d.streamingData?.formats || []));
      if (!variants.length) {
        variants = dedupe(pick((d.streamingData?.adaptiveFormats || []).filter(f => /^video\/mp4/.test(f.mimeType || ''))))
          .map(v => ({ ...v, name: (v.quality || '?') + 'p بدون صوت' }));
      }
      if (!variants.length) throw new Error('لا توجد روابط');
      const vd = d.videoDetails || {};
      return {
        author: vd.author, text: vd.title, duration: Number(vd.lengthSeconds) || 0,
        thumbnail: vd.thumbnail?.thumbnails?.at(-1)?.url, variants
      };
    } catch (e) { last = e; }
  }
  throw last;
}

export async function GET(request) {
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!ID.test(id)) return fail('رابط يوتيوب غير صحيح.', 400);

  let video, error;
  for (const source of [piped, innertube]) {
    try { video = await source(id); break; } catch (e) { error = e; }
  }
  if (!video) {
    console.error('youtube:', error?.message);
    return fail('تعذر جلب الفيديو. قد يكون مقيّداً أو محمياً، جرّب فيديو آخر.', 502);
  }

  return Response.json({
    id, ref: 'https://www.youtube.com/watch?v=' + id,
    author: video.author, handle: '', text: video.text,
    videos: [{
      thumbnail: video.thumbnail || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      duration: video.duration, variants: video.variants
    }]
  }, { headers: { 'Cache-Control': 's-maxage=300' } });
}
