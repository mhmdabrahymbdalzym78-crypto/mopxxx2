const $ = id => document.getElementById(id);
const KEY = 'xstream_v3';
let post, video = 0, current = 0;

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const fail = text => { $('msg').textContent = text; $('msg').hidden = false; };

function parseId(value) {
  try {
    const u = new URL(/^https?:/i.test(value) ? value : 'https://' + value);
    if (!/^(www\.|mobile\.)?(x|twitter|fxtwitter|vxtwitter|fixupx)\.com$/i.test(u.hostname)) return null;
    return u.pathname.match(/\/status(?:es)?\/(\d+)/)?.[1] || null;
  } catch { return null; }
}

const proxy = (v, inline) => {
  const name = `x-${post.id}-${video + 1}-${v.quality || 'hd'}p`;
  return `/api/download?url=${encodeURIComponent(v.url)}&name=${name}${inline ? '&inline=1' : ''}`;
};
const label = v => v.quality ? v.quality + 'p' : 'الأصلية';

async function load(id) {
  $('msg').hidden = true;
  $('result').hidden = true;
  $('player').pause();
  $('skeleton').hidden = false;
  $('go').disabled = true;
  try {
    const res = await fetch('/api/video?id=' + id);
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

function showVideo(i) {
  video = i;
  const item = post.videos[i];
  $('tabs').replaceChildren(...(post.videos.length > 1 ? post.videos.map((_, n) =>
    el('button', { textContent: 'فيديو ' + (n + 1), className: n === i ? 'on' : '', onclick: () => showVideo(n) })) : []));
  $('player').poster = item.thumbnail || '';
  play(0, false);
}

function play(i, resume) {
  const player = $('player');
  const time = resume ? player.currentTime : 0;
  const wasPlaying = resume && !player.paused;
  current = i;
  player.dataset.proxied = '';
  player.src = post.videos[video].variants[i].url;
  player.onloadedmetadata = () => {
    player.currentTime = time;
    if (wasPlaying) player.play().catch(() => {});
  };
  renderList();
}

function renderList() {
  const { variants, duration } = post.videos[video];
  $('list').replaceChildren(...variants.map((v, i) => {
    const size = v.bitrate && duration ? `~${(v.bitrate * duration / 8388608).toFixed(1)} MB` : 'MP4';
    const pick = el('button', { className: 'pick', onclick: () => play(i, true) }, label(v), el('small', { textContent: size + ' • اضغط للمشاهدة' }));
    return el('li', { className: i === current ? 'on' : '' }, pick, el('a', { className: 'dl', href: proxy(v), textContent: 'تحميل', download: '' }));
  }));
}

// لو رفض سيرفر X التشغيل المباشر نشغّل الفيديو عبر سيرفرنا
$('player').onerror = () => {
  const player = $('player');
  if (!post || player.dataset.proxied) return fail('تعذر تشغيل الفيديو، جرّب جودة أخرى.');
  player.dataset.proxied = '1';
  player.src = proxy(post.videos[video].variants[current], true);
};

const history_ = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
function remember() {
  const item = { id: post.id, author: post.author, thumb: post.videos[0].thumbnail };
  try { localStorage.setItem(KEY, JSON.stringify([item, ...history_().filter(h => h.id !== item.id)].slice(0, 6))); } catch {}
  renderHistory();
}
function renderHistory() {
  const items = history_();
  $('historyBox').hidden = !items.length;
  $('history').replaceChildren(...items.map(h => el('button', { onclick: () => load(h.id) },
    el('img', { src: h.thumb || '', alt: '' }), el('span', { textContent: h.author || 'فيديو' }))));
}

$('form').onsubmit = e => {
  e.preventDefault();
  const id = parseId($('url').value.trim());
  id ? load(id) : fail('أدخل رابط منشور صحيح يحتوي على /status/');
};
$('paste').onclick = async () => {
  try { $('url').value = await navigator.clipboard.readText(); $('form').requestSubmit(); }
  catch { fail('الصق الرابط يدوياً في المربع.'); }
};
$('clear').onclick = () => { try { localStorage.removeItem(KEY); } catch {} renderHistory(); };
renderHistory();
