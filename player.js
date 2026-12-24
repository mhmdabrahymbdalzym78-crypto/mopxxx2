// مشغل X-Stream الخاص
{
  const v = $('player'), box = $('box');
  const clock = s => {
    s = Math.floor(s || 0);
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  };
  const toggle = () => v.paused ? v.play().catch(() => {}) : v.pause();
  const update = () => {
    $('time').textContent = `${clock(v.currentTime)} / ${clock(v.duration)}`;
    $('seek').value = v.duration ? v.currentTime / v.duration * 1000 : 0;
    $('playBtn').textContent = v.paused ? '▶' : '❚❚';
    $('mute').textContent = v.muted ? '🔇' : '🔊';
  };
  ['timeupdate', 'play', 'pause', 'durationchange', 'volumechange', 'emptied'].forEach(e => v.addEventListener(e, update));
  v.addEventListener('loadedmetadata', () => v.playbackRate = Number($('speed').value));
  v.onclick = $('playBtn').onclick = toggle;
  $('back').onclick = () => v.currentTime -= 10;
  $('fwd').onclick = () => v.currentTime += 10;
  $('mute').onclick = () => v.muted = !v.muted;
  $('seek').oninput = () => { if (v.duration) v.currentTime = $('seek').value / 1000 * v.duration; };
  $('speed').onchange = () => v.playbackRate = Number($('speed').value);
  $('quality').onchange = () => play(Number($('quality').value), true);
  $('full').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (box.requestFullscreen) box.requestFullscreen();
    else v.webkitEnterFullscreen?.(); // آيفون
  };
}
