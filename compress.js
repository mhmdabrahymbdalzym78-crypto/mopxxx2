// ضغط الفيديو على جهاز المستخدم (WebCodecs + مكتبة Mediabunny)
{
  const LIB = 'https://cdn.jsdelivr.net/npm/mediabunny@1.66.4/+esm';
  const AUDIO = 128000, MB = 1048576;

  const size = el('select', { id: 'target', ariaLabel: 'الحجم المطلوب' },
    ...[25, 50, 100, 200, 500].map(n => el('option', { value: n, textContent: n + ' MB', selected: n === 100 })));
  const start = el('button', { className: 'dl', id: 'compress', textContent: 'ضغط وتحميل' });
  const box = el('div', { className: 'compress' },
    el('h3', { textContent: 'ضغط الفيديو لحجم أصغر' }),
    el('div', { className: 'chips' }, size, start),
    el('small', { className: 'muted', textContent: 'يتم الضغط على جهازك وقد يستغرق وقتاً في الفيديوهات الطويلة. اترك الصفحة مفتوحة.' }));
  $('list').after(box);

  // ترتيب المصادر: 720p و1080p أولاً، ثم الأقل، و4K آخر خيار لأنه ثقيل
  function sources(target) {
    const { variants, duration } = post.videos[video];
    const small = v => v.bitrate && duration && v.bitrate * duration / 8 < target * MB ? 1 : 0;
    const rank = v => !v.quality ? 5000 : v.quality > 1080 ? 20000 + v.quality : v.quality >= 720 ? v.quality : 10000 - v.quality;
    return [...variants].sort((a, b) => small(a) - small(b) || rank(a) - rank(b));
  }

  // إعادة المحاولة لو رد السيرفر بخطأ مؤقت
  async function retryFetch(url, options) {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(url, options);
      if (res.status < 500 || attempt === 4) return res;
      await new Promise(r => setTimeout(r, attempt * 1500));
    }
  }

  start.onclick = async () => {
    if (job) return fail('انتظر انتهاء العملية الحالية أو ألغها.');
    if (!('VideoEncoder' in window)) return fail('متصفحك لا يدعم الضغط. استخدم أحدث إصدار من Chrome.');
    const target = Number(size.value);
    const controller = job = new AbortController();
    const name = `x-${post.id}-${video + 1}-${target}MB.mp4`;
    const portrait = $('player').videoHeight > $('player').videoWidth;
    let wake = null;
    $('msg').hidden = true;
    panel.hidden = false;
    bar.value = 0;
    status.textContent = 'جاري تجهيز أداة الضغط...';
    try {
      const M = await import(LIB);
      let input, source, duration, lastError;
      for (const candidate of sources(target)) {
        try {
          const url = new URL(proxy(candidate), location.href).href;
          input = new M.Input({ source: new M.UrlSource(url, { fetchFn: retryFetch }), formats: M.ALL_FORMATS });
          duration = await input.computeDuration();
          source = candidate;
          break;
        } catch (e) { lastError = e; }
        if (controller.signal.aborted) return;
      }
      if (!source) throw new Error('تعذر جلب ملف الفيديو من X (' + lastError?.message.split(': ').pop() + ')');
      // نترك هامش 7% حتى لا يتجاوز الملف الحجم المطلوب
      const bitrate = Math.floor(target * MB * 8 * 0.93 / duration - AUDIO);
      if (bitrate < 100000) {
        const min = Math.ceil((100000 + AUDIO) * duration / 8 / 0.93 / MB);
        throw new Error(`الفيديو طويل جداً على هذا الحجم، أقل حجم مناسب حوالي ${min} MB`);
      }
      const top = Math.max(...post.videos[video].variants.map(v => v.bitrate));
      if (top && bitrate >= top) throw new Error('الفيديو أصغر من هذا الحجم بالفعل، حمّله مباشرة');

      let side = bitrate > 2500000 ? 1080 : bitrate > 1200000 ? 720 : bitrate > 600000 ? 480 : bitrate > 250000 ? 360 : 240;
      if (source.quality) side = Math.min(side, source.quality - source.quality % 2);

      const output = new M.Output({ format: new M.Mp4OutputFormat(), target: new M.BufferTarget() });
      const conversion = await M.Conversion.init({
        input, output,
        video: { [portrait ? 'width' : 'height']: side, quality: new M.Quality({ bitrate }), forceTranscode: true }
      });
      // لا نقبل ملفاً ينقصه الصوت أو الصورة
      if (!conversion.isValid || conversion.discardedTracks.length) throw new Error('جهازك لا يدعم ضغط هذا الفيديو');
      if (controller.signal.aborted) return;
      controller.signal.addEventListener('abort', () => conversion.cancel());
      conversion.onProgress = p => {
        bar.value = p * 100;
        status.textContent = `جاري الضغط ${Math.floor(p * 100)}% (لا تغلق الصفحة)`;
      };
      wake = await navigator.wakeLock?.request('screen').catch(() => null); // يمنع انطفاء الشاشة
      await conversion.execute();

      const blob = new Blob([output.target.buffer], { type: 'video/mp4' });
      const href = URL.createObjectURL(blob);
      el('a', { href, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(href), 600000);
      status.textContent = `اكتمل الضغط ✓ الحجم ${(blob.size / MB).toFixed(1)} MB`;
      setTimeout(() => { if (!job) panel.hidden = true; }, 6000);
    } catch (e) {
      panel.hidden = true;
      if (!controller.signal.aborted) fail('تعذر الضغط: ' + e.message);
    } finally {
      wake?.release().catch(() => {});
      job = null;
    }
  };
}
