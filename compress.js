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

  // أصغر جودة حجمها أكبر من المطلوب: تحميل أقل وضغط أسرع
  function pickSource(target) {
    const { variants, duration } = post.videos[video];
    const bigger = variants.filter(v => v.bitrate && v.bitrate * duration / 8 > target * MB);
    return bigger.at(-1) || variants[0];
  }

  start.onclick = async () => {
    if (job) return fail('انتظر انتهاء العملية الحالية أو ألغها.');
    if (!('VideoEncoder' in window)) return fail('متصفحك لا يدعم الضغط. استخدم أحدث إصدار من Chrome.');
    const target = Number(size.value);
    const controller = job = new AbortController();
    const source = pickSource(target);
    const name = `x-${post.id}-${video + 1}-${target}MB.mp4`;
    const portrait = $('player').videoHeight > $('player').videoWidth;
    let wake = null;
    $('msg').hidden = true;
    panel.hidden = false;
    bar.value = 0;
    status.textContent = 'جاري تجهيز أداة الضغط...';
    try {
      const M = await import(LIB);
      const input = new M.Input({ source: new M.UrlSource(new URL(proxy(source), location.href).href), formats: M.ALL_FORMATS });
      const duration = await input.computeDuration();
      // نترك هامش 7% حتى لا يتجاوز الملف الحجم المطلوب
      const bitrate = Math.floor(target * MB * 8 * 0.93 / duration - AUDIO);
      if (bitrate < 100000) {
        const min = Math.ceil((100000 + AUDIO) * duration / 8 / 0.93 / MB);
        throw new Error(`الفيديو طويل جداً على هذا الحجم، أقل حجم مناسب حوالي ${min} MB`);
      }
      if (source.bitrate && bitrate >= source.bitrate) throw new Error('الفيديو أصغر من هذا الحجم بالفعل، حمّله مباشرة');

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
