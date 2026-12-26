// تأثيرات مستوحاة من Magic UI + ميزات: الصوت فقط، مشاركة، تثبيت كتطبيق
(() => {
  const q = s => document.querySelector(s);
  const make = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // شريط تقدم التمرير
  const line = make('<div id="progressLine" aria-hidden="true"></div>');
  document.body.append(line);
  addEventListener('scroll', () => line.style.scale = `${scrollY / Math.max(1, document.body.scrollHeight - innerHeight)} 1`, { passive: true });

  // Marquee
  const items = ['🌸 بدون تسجيل', '⚡ جودات متعددة', '🎧 استخراج الصوت', '🗜️ ضغط الحجم', '📱 يعمل كتطبيق', '🌙 وضع ليلي', '🎬 مشغل خاص']
    .map(t => `<span>${t}</span>`).join('');
  q('.hero').append(make(`<div class="marquee"><div>${items}${items}</div></div>`));

  // Bento Grid
  const bento = make(`<section id="features"><h2 class="title">كل ما تحتاجه</h2><div class="bento">
    <article class="wide"><i>🎬</i><h3>مشغل خاص بالموقع</h3><p>اختر الجودة والسرعة وشاهد بملء الشاشة.</p></article>
    <article><i>🎧</i><h3>الصوت فقط</h3><p>احفظ صوت الفيديو بملف صغير.</p></article>
    <article><i>🗜️</i><h3>ضغط الحجم</h3><p>صغّر الفيديو على جهازك.</p></article>
    <article class="wide"><i>📱</i><h3>ثبّته على موبايلك</h3><p>من قائمة المتصفح اختر «إضافة إلى الشاشة الرئيسية».</p></article>
  </div></section>`);
  q('#how').before(bento);

  // Magic Card + Border Beam
  document.querySelectorAll('#how article, #features article, details').forEach(n => n.classList.add('spot'));
  addEventListener('pointermove', e => {
    const card = e.target.closest?.('.spot');
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty('--x', `${e.clientX - r.left}px`);
    card.style.setProperty('--y', `${e.clientY - r.top}px`);
  });
  q('#result').classList.add('beam');

  // Typing Animation داخل خانة الرابط
  const input = q('#url');
  const hints = ['الصق رابط X هنا...', 'أو رابط TikTok...', 'https://x.com/user/status/...'];
  if (!calm) {
    let h = 0, n = 0, step = 1;
    (function type() {
      input.placeholder = hints[h].slice(0, n);
      let wait = step > 0 ? 70 : 30;
      if (n === hints[h].length && step > 0) { step = -1; wait = 1600; }
      else if (n === 0 && step < 0) { step = 1; h = (h + 1) % hints.length; }
      n += step;
      setTimeout(type, wait);
    })();
  }

  // Dock
  const dock = make('<nav class="dock" aria-label="أدوات"></nav>');
  const tool = (icon, name, action) => {
    const b = make(`<button type="button" title="${name}" aria-label="${name}">${icon}</button>`);
    b.onclick = action;
    dock.append(b);
  };
  tool('🏠', 'أعلى الصفحة', () => scrollTo({ top: 0, behavior: 'smooth' }));
  tool('📋', 'لصق رابط', () => { scrollTo({ top: 0, behavior: 'smooth' }); q('#paste').click(); });
  tool('✨', 'المميزات', () => bento.scrollIntoView({ behavior: 'smooth' }));
  tool('📤', 'مشاركة الموقع', async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'X-Stream', url: location.origin });
      else { await navigator.clipboard.writeText(location.origin); fail('تم نسخ رابط الموقع ✓'); }
    } catch {}
  });
  if (q('#night')) dock.append(q('#night'));
  document.body.append(dock);
  // تكبير الأيقونات القريبة من المؤشر
  dock.onpointermove = e => dock.querySelectorAll('button').forEach(b => {
    if (e.pointerType !== 'mouse') return;
    const r = b.getBoundingClientRect();
    const size = 44 + Math.max(0, 1 - Math.abs(e.clientX - r.left - r.width / 2) / 110) * 20;
    b.style.width = b.style.height = `${size}px`;
  });
  dock.onpointerleave = () => dock.querySelectorAll('button').forEach(b => b.style.width = b.style.height = '');

  // تنزيل الصوت فقط (بدون إعادة ضغط)
  const audio = make('<button type="button" class="dl" id="audio" style="margin-top:12px">🎧 تنزيل الصوت فقط</button>');
  q('#list').after(audio);
  audio.onclick = async () => {
    if (job) return fail('انتظر انتهاء العملية الحالية أو ألغها.');
    const controller = job = new AbortController();
    const source = post.videos[video].variants.at(-1); // أصغر ملف = تحميل أسرع
    const name = `x-${post.id}-${video + 1}.m4a`;
    q('#msg').hidden = true;
    panel.hidden = false;
    bar.value = 0;
    status.textContent = 'جاري استخراج الصوت...';
    try {
      const M = await import('https://cdn.jsdelivr.net/npm/mediabunny@1.66.4/+esm');
      const media = new M.Input({ source: new M.UrlSource(new URL(proxy(source), location.href).href), formats: M.ALL_FORMATS });
      const output = new M.Output({ format: new M.Mp4OutputFormat(), target: new M.BufferTarget() });
      const conversion = await M.Conversion.init({ input: media, output, video: { discard: true } });
      if (!conversion.isValid) throw new Error('لا يوجد صوت في هذا الفيديو');
      if (controller.signal.aborted) return;
      controller.signal.addEventListener('abort', () => conversion.cancel());
      conversion.onProgress = p => bar.value = p * 100;
      await conversion.execute();
      const href = URL.createObjectURL(new Blob([output.target.buffer], { type: 'audio/mp4' }));
      el('a', { href, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(href), 600000);
      status.textContent = 'تم تنزيل الصوت ✓';
      setTimeout(() => { if (!job) panel.hidden = true; }, 4000);
    } catch (e) {
      panel.hidden = true;
      if (!controller.signal.aborted) fail('تعذر استخراج الصوت: ' + e.message);
    } finally {
      job = null;
    }
  };
})();
