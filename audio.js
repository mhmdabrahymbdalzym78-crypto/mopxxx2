// تنزيل الصوت فقط
(() => {
  const q = s => document.querySelector(s);
  const make = html => { const t = document.createElement('template'); t.innerHTML = html; return t.content.firstElementChild; };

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
