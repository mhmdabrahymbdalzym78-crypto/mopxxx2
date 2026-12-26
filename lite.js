// الوضع الخفيف: يوقف كل الثيمات والحركات ويرجع للشكل الأصلي البسيط
(() => {
  let lite = false;
  try { lite = localStorage.getItem('xstream_lite') === '1'; } catch {}
  window.LITE = lite;

  if (lite) {
    document.querySelectorAll('link[href="spring.css"], link[href="magic.css"]').forEach(l => l.disabled = true);
    const style = document.createElement('style');
    style.textContent = '.bg{display:none}*,*::before,*::after{animation:none!important;transition:none!important;backdrop-filter:none!important;scroll-behavior:auto!important}' +
      '#lite{position:fixed;left:12px;bottom:12px;z-index:21;background:#2a2a40;border:1px solid #ffffff33}';
    document.head.append(style);
  }

  const button = document.createElement('button');
  button.id = 'lite';
  button.type = 'button';
  button.textContent = lite ? '🎨 تشغيل التأثيرات' : '⚡';
  button.title = lite ? 'تشغيل التأثيرات' : 'الوضع الخفيف';
  button.setAttribute('aria-label', button.title);
  button.onclick = () => {
    try { localStorage.setItem('xstream_lite', lite ? '0' : '1'); } catch { return; }
    location.reload();
  };
  document.body.append(button);
})();
