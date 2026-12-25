// تشغيل رمز التضمين أو الرابط من مواقع محددة بمشغلها الرسمي (مشاهدة فقط)
(() => {
  const players = [
    [/(?:youtube(?:-nocookie)?\.com\/(?:embed\/|shorts\/|watch\?(?:[^"'\s]*&)?v=)|youtu\.be\/)([\w-]{11})/i, id => 'https://www.youtube-nocookie.com/embed/' + id],
    [/(?:player\.vimeo\.com\/video|vimeo\.com)\/(\d+)(?:\?h=(\w+))?/i, (id, h) => `https://player.vimeo.com/video/${id}${h ? '?h=' + h : ''}`],
    [/(?:dailymotion\.com\/(?:embed\/)?video\/|dai\.ly\/|geo\.dailymotion\.com\/player(?:\/\w+)?\.html\?video=)([a-z0-9]+)/i, id => 'https://geo.dailymotion.com/player.html?video=' + id],
    [/streamable\.com\/(?:[eo]\/)?([a-z0-9]+)/i, id => 'https://streamable.com/e/' + id]
  ];
  const box = document.createElement('section');
  box.className = 'card';
  box.hidden = true;
  document.getElementById('result').before(box);

  // نلتقط الإرسال قبل app.js، وغير المواقع أعلاه يكمل طريقه العادي
  document.addEventListener('submit', e => {
    if (e.target.id !== 'form') return;
    const text = document.getElementById('url').value;
    let src = null;
    for (const [pattern, build] of players) {
      const m = text.match(pattern);
      if (m) { src = build(m[1], m[2]); break; }
    }
    box.replaceChildren();
    box.hidden = !src;
    if (!src) return;

    e.preventDefault();
    e.stopPropagation();
    document.getElementById('player').pause();
    document.getElementById('result').hidden = true;
    document.getElementById('msg').hidden = true;

    const frame = document.createElement('iframe');
    frame.referrerPolicy = 'strict-origin-when-cross-origin'; // يوتيوب يرفض التشغيل بدونها
    frame.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
    frame.allowFullscreen = true;
    frame.style.cssText = 'width:100%;aspect-ratio:16/9;border:0;border-radius:16px';
    frame.src = src;
    box.append(frame);
  }, true);
})();
