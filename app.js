const $ = id => document.getElementById(id);
const KEY = 'xstream_v3';
let post, video = 0, current = 0, hls = null;
const stopHls = () => { hls?.destroy(); hls = null; };
const canStream = () => window.Hls?.isSupported() || $('player').canPlayType('application/vnd.apple.mpegurl');

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const fail = text => { $('msg').textContent = text; $('msg').hidden = false; };

function parseId(value) {
  try {
    const u = new URL(/^https?:/i.test(value) ? value : 'https://' + value);
    if (/(^|\.)tiktok\.com$/i.test(u.hostname)) { u.protocol = 'https:'; return u.href; }
    if (!/^(www\.|mobile\.)?(x|twitter|fxtwitter|vxtwitter|fixupx)\.com$/i.test(u.hostname)) return null;
    return u.pathname.match(/\/status(?:es)?\/(\d+)/)?.[1] || null;
  } catch { return null; }
}

// يقبل رابطاً عادياً أو رمز تضمين كاملاً من X أو تيك توك
function fromInput(text) {
  if (!text.includes('<')) return parseId(text);
  const links = (text.match(/https:\/\/[^\s"'<>]+/g) || []).filter(u => !u.endsWith('.js')).reverse();
  const cite = text.match(/cite="([^"]+)"/)?.[1]; // تيك توك يضع رابط الفيديو هنا
  return [cite, ...links].filter(Boolean).map(parseId).find(Boolean) || null;
}

const proxy = (v, inline) => {
  const name = `x-${post.id}-${video + 1}-${v.quality || 'hd'}p`;
  return `/api/download?url=${encodeURIComponent(v.url)}&name=${name}${inline ? '&inline=1' : ''}`;
};
const label = v => v.name || v.quality ? v.quality + 'p' : 'الأصلية';

async function load(id) {
  $('msg').hidden = true;
  $('result').hidden = true;
  $('player').pause();
  stopHls();
  $('skeleton').hidden = false;
  $('go').disabled = true;
  try {
    const res = await fetch(id.startsWith('https:') ? '/api/tiktok?url=' + encodeURIComponent(id) : '/api/video?id=' + id);
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw new Error(data?.error || `السيرفر لا يعمل (خطأ ${res.status}). تأكد من رفع مجلد api.`);
    post = data;
    $('author').textContent = post.author || 'مستخدم X';
    $('handle').textContent = post.handle ? '@' + post.handle : '';
    $('text').textContent = post.text || '';
    $('result').hidden = false;
    showVideo(0);
    remember();
    $('result').scrollIntoView({ behavior: 'smooth' });
  } catch (e) {
    fail(e instanceof TypeError ? 'تعذر الاتصال. تأكد من الإنترنت.' : e.message);
  } finally {
    $('skeleton').hidden = true;
    $('go').disabled = false;
  }
}

// جودة آمنة للتشغيل: أعلى جودة لا تتجاوز 720p
function safeIndex() {
  const list = post.videos[video].variants;
  const i = list.findIndex(v => v.quality <= 720);
  return i >= 0 ? i : list.length - 1;
}

function showVideo(i) {
  video = i;
  const item = post.videos[i];
  $('tabs').replaceChildren(...(post.videos.length > 1 ? post.videos.map((_, n) =>
    el('button', { textContent: 'فيديو ' + (n + 1), className: n === i ? 'on' : '', onclick: () => showVideo(n) })) : []));
  $('player').poster = item.thumbnail || '';
  play(item.hls && canStream() ? -1 : safeIndex(), false); // -1 = بث تلقائي
}

function play(i, resume) {
  const player = $('player');
  const time = resume ? player.currentTime : 0;
  const wasPlaying = resume && !player.paused;
  current = i;
  player.dataset.proxied = '';
  player.onloadedmetadata = () => {
    player.currentTime = time;
    if (wasPlaying) player.play().catch(() => {});
  };
  stopHls();
  const item = post.videos[video];
  if (i >= 0) player.src = item.variants[i].url;
  else if (window.Hls?.isSupported()) {
    // يحمّل حوالي 30 ثانية للأمام فقط، ويغير الجودة حسب سرعة النت
    let retried = false;
    hls = new Hls({ maxBufferSize: 30e6, maxBufferLength: 30, maxMaxBufferLength: 30, backBufferLength: 30, capLevelToPlayerSize: true });
    hls.on(Hls.Events.ERROR, (_, data) => {
      if (!data.fatal) return;
      // محاولة إصلاح واحدة قبل ترك البث
      if (!retried && (data.type === 'mediaError' || data.type === 'networkError')) {
        retried = true;
        return data.type === 'mediaError' ? hls.recoverMediaError() : hls.startLoad();
      }
      play(safeIndex(), true);
    });
    hls.loadSource(item.hls);
    hls.attachMedia(player);
  } else player.src = item.hls; // آيفون يدعم البث مباشرة
  renderList();
}

function renderList() {
  const { variants, duration } = post.videos[video];
  $('quality').replaceChildren(...variants.map((v, i) => el('option', { value: i, textContent: label(v), selected: i === current })));
  if (post.videos[video].hls && canStream()) $('quality').prepend(el('option', { value: -1, textContent: 'تلقائي', selected: current === -1 }));
  $('list').replaceChildren(...variants.map((v, i) => {
    const size = v.bitrate && duration ? `~${(v.bitrate * duration / 8388608).toFixed(1)} MB` : 'MP4';
    const pick = el('button', { className: 'pick', onclick: () => play(i, true) }, label(v), el('small', { textContent: size + ' • اضغط للمشاهدة' }));
    return el('li', { className: i === current ? 'on' : '' }, pick, el('button', { className: 'dl', textContent: 'تحميل', onclick: () => download(v) }));
  }));
}

// لو رفض سيرفر X التشغيل المباشر نشغّل الفيديو عبر سيرفرنا
$('player').onerror = () => {
  const player = $('player');
  if (post && current < 0) return play(safeIndex(), true); // فشل البث: نرجع للملف العادي
  if (!post) return;
  if (player.dataset.proxied) {
    if (current < post.videos[video].variants.length - 1) return play(current + 1, true);
    return fail('تعذر تشغيل الفيديو على هذا الجهاز.');
  }
  player.dataset.proxied = '1';
  player.src = proxy(post.videos[video].variants[current], true);
};

const history_ = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
function remember() {
  const item = { id: post.id, ref: post.ref, author: post.author, thumb: post.videos[0].thumbnail };
  try { localStorage.setItem(KEY, JSON.stringify([item, ...history_().filter(h => h.id !== item.id)].slice(0, 6))); } catch {}
  renderHistory();
}
function renderHistory() {
  const items = history_();
  $('historyBox').hidden = !items.length;
  $('history').replaceChildren(...items.map(h => el('button', { onclick: () => load(h.ref || h.id) },
    el('img', { src: h.thumb || '', alt: '' }), el('span', { textContent: h.author || 'فيديو' }))));
}

$('form').onsubmit = e => {
  e.preventDefault();
  const id = fromInput($('url').value.trim());
  id ? load(id) : fail('أدخل رابط فيديو صحيح من X أو تيك توك.');
};
$('paste').onclick = async () => {
  try { $('url').value = await navigator.clipboard.readText(); $('form').requestSubmit(); }
  catch { fail('الصق الرابط يدوياً في المربع.'); }
};
$('clear').onclick = () => { try { localStorage.removeItem(KEY); } catch {} renderHistory(); };
renderHistory();

/* ---------- تحميل الفيديوهات الكبيرة على أجزاء ---------- */
const CHUNK = 4 * 1024 * 1024; // كل طلب صغير فلا يصل إلى حد مدة السيرفر
let job = null;

const bar = el('progress', { max: 100, value: 0 });
const status = el('span');
const cancel = el('button', { className: 'ghost', textContent: 'إلغاء', onclick: () => job?.abort() });
const panel = el('div', { className: 'card', hidden: true }, status, bar, cancel);
panel.style.cssText = 'position:fixed;bottom:12px;inset-inline:12px;z-index:9;display:grid;gap:8px;background:#141426';
bar.style.width = '100%';
document.body.append(panel);

async function getPart(url, start, signal) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { Range: `bytes=${start}-${start + CHUNK - 1}` }, signal });
      if (res.status !== 206) throw new Error('HTTP ' + res.status);
      const total = Number(res.headers.get('content-range')?.split('/')[1]);
      const data = await res.arrayBuffer();
      if (!total || data.byteLength !== Math.min(CHUNK, total - start)) throw new Error('جزء ناقص');
      return { data, total };
    } catch (e) {
      if (signal.aborted || attempt === 4) throw e;
      await new Promise(r => setTimeout(r, attempt * 1500)); // إعادة المحاولة عند انقطاع النت
    }
  }
}

async function download(v) {
  if (job) return fail('انتظر انتهاء التحميل الحالي أو ألغه.');
  const controller = job = new AbortController();
  const url = proxy(v);
  const name = `x-${post.id}-${video + 1}-${label(v)}.mp4`;
  let file = null;
  $('msg').hidden = true;
  try {
    // على الكمبيوتر (Chrome/Edge) نكتب مباشرة على القرص بدون استهلاك الذاكرة
    if (window.showSaveFilePicker) {
      const handle = await showSaveFilePicker({ suggestedName: name });
      file = await handle.createWritable();
    }
    panel.hidden = false;
    bar.value = 0;
    status.textContent = 'جاري بدء التحميل...';
    const parts = [];
    let start = 0, total = 1;
    while (start < total) {
      const part = await getPart(url, start, controller.signal);
      total = part.total;
      if (file) await file.write(part.data);
      else parts.push(new Blob([part.data]));
      start += part.data.byteLength;
      bar.value = start / total * 100;
      status.textContent = `${Math.floor(bar.value)}% — ${(start / 1048576).toFixed(1)} من ${(total / 1048576).toFixed(1)} MB (لا تغلق الصفحة)`;
    }
    if (file) await file.close();
    else {
      const href = URL.createObjectURL(new Blob(parts, { type: 'video/mp4' }));
      el('a', { href, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(href), 600000);
    }
    status.textContent = 'اكتمل التحميل ✓';
    setTimeout(() => { if (!job) panel.hidden = true; }, 4000);
  } catch (e) {
    await file?.abort().catch(() => {});
    panel.hidden = true;
    if (e.name !== 'AbortError') fail('توقف التحميل: ' + e.message + '. حاول مرة أخرى أو اختر جودة أقل.');
  } finally {
    job = null;
  }
}

// لو توقف الفيديو طويلاً ننزل لجودة أقل
{
  let timer;
  const player = $('player');
  const stop = () => clearTimeout(timer);
  player.addEventListener('waiting', () => {
    stop();
    timer = setTimeout(() => {
      if (player.paused || current < 0 || current >= post.videos[video].variants.length - 1) return;
      play(current + 1, true);
      fail('الجودة ثقيلة على جهازك أو الإنترنت، فانتقلنا إلى جودة أقل. التحميل متاح بكل الجودات.');
    }, 12000);
  });
  ['playing', 'pause', 'emptied'].forEach(e => player.addEventListener(e, stop));
}
