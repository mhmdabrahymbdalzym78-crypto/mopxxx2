// فحص مشغل الفيديو: يجمع سبب التوقف في تقرير قصير
(() => {
  const player = document.getElementById('player');
  const button = el('button', { type: 'button', className: 'ghost', id: 'diag', textContent: '🩺 فحص المشكلة' });
  const report = el('pre', { id: 'report', hidden: true, dir: 'ltr' });
  button.style.marginTop = '10px';
  report.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;margin-top:8px;padding:10px;border:1px solid var(--line);border-radius:12px;text-align:left';
  document.getElementById('tabs').after(button, report);

  let stalls = 0;
  player.addEventListener('waiting', () => stalls++);
  player.addEventListener('emptied', () => stalls = 0);

  button.onclick = async () => {
    const item = post.videos[video];
    const file = item.variants[current] || item.variants[0];
    const size = file.url.match(/\/(\d+)x(\d+)\//);
    const width = player.videoWidth || Number(size?.[1]) || 0;
    const height = player.videoHeight || Number(size?.[2]) || 0;
    let device = 'unknown';
    if (width && navigator.mediaCapabilities) {
      try {
        const info = await navigator.mediaCapabilities.decodingInfo({
          type: 'file',
          video: { contentType: 'video/mp4; codecs="avc1.640033"', width, height, bitrate: file.bitrate || 8e6, framerate: 30 }
        });
        device = `supported=${info.supported} smooth=${info.smooth}`;
      } catch {}
    }
    const q = player.getVideoPlaybackQuality?.();
    const b = player.buffered;
    const ahead = b.length ? Math.max(0, b.end(b.length - 1) - player.currentTime) : 0;
    report.textContent = [
      `source: ${current < 0 ? 'stream' : player.dataset.proxied ? 'server' : 'file'}`,
      `video: ${width}x${height}`,
      `device: ${device}`,
      `error: ${player.error ? player.error.code + ' ' + player.error.message : 'none'}`,
      `state: ready=${player.readyState} network=${player.networkState}`,
      `time: ${player.currentTime.toFixed(1)}s buffered=${ahead.toFixed(1)}s stalls=${stalls}`,
      `frames: dropped=${q?.droppedVideoFrames ?? '?'} total=${q?.totalVideoFrames ?? '?'}`,
      `internet: ${navigator.connection?.downlink ?? '?'} Mbps`,
      navigator.userAgent
    ].join('\n');
    report.hidden = false;
  };
})();
