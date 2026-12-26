// زينة ثيم الربيع: بتلات، أغصان، مرج، فراشات، ووضع ليلي
(() => {
  if (window.LITE) return;
  const root = document.documentElement, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const add = (parent, html, where = 'beforeend') => parent.insertAdjacentHTML(where, html);

  add(document.head, '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Aref+Ruqaa:wght@400;700&display=swap">');

  // زهرة بخمس بتلات
  const flower = (x, y, r, color) => `<g transform="translate(${x} ${y}) rotate(${rnd(0, 72)})">${
    [0, 72, 144, 216, 288].map(a => `<ellipse rx="${r * .55}" ry="${r}" cy="${-r * .8}" fill="${color}" transform="rotate(${a})"/>`).join('')
  }<circle r="${r * .38}" fill="#ffd34d"/></g>`;
  const pinks = ['#ff8fbb', '#ffb3d1', '#ffd1e3', '#ff6fa5'];
  const pick = list => list[Math.floor(Math.random() * list.length)];

  // غصن مزهر يتفرع عشوائياً
  let wood = '', bloom = '';
  (function grow(x, y, angle, len, width) {
    const x2 = x + Math.cos(angle) * len, y2 = y + Math.sin(angle) * len;
    wood += `<path d="M${x} ${y}Q${(x + x2) / 2 + rnd(-14, 14)} ${(y + y2) / 2 + rnd(-14, 14)} ${x2} ${y2}" stroke-width="${width}"/>`;
    for (let i = 0; i < 3; i++) bloom += flower(x2 + rnd(-20, 20), y2 + rnd(-20, 20), rnd(5, 11), pick(pinks));
    if (len > 34) {
      grow(x2, y2, angle + rnd(.25, .6), len * rnd(.68, .8), width * .65);
      grow(x2, y2, angle - rnd(.2, .55), len * rnd(.65, .78), width * .6);
    }
  })(-10, 30, .35, 110, 15);
  const branch = side => `<svg class="branch ${side}" viewBox="0 0 400 320" aria-hidden="true"><g fill="none" stroke="#7a4560" stroke-linecap="round">${wood}</g>${bloom}</svg>`;
  add(document.body, branch('l') + branch('r'));

  // المرج أسفل الصفحة
  let meadow = '';
  for (let i = 0; i < 180; i++) {
    const x = rnd(0, 1200), h = rnd(30, 100);
    meadow += `<g style="animation-delay:-${rnd(0, 3)}s"><path d="M${x} 190q${rnd(-18, 18)} -${h / 2} ${rnd(-10, 10)} -${h}" stroke="${pick(['#3fae6d', '#67c587', '#2f9463'])}" stroke-width="${rnd(2, 5)}" fill="none" stroke-linecap="round"/>${
      i % 4 ? '' : flower(x, 190 - h - 8, rnd(6, 12), pick(['#ff6fa5', '#ffc857', '#c58bff', '#ff8a65', '#fff']))}</g>`;
  }
  const footer = document.querySelector('footer');
  add(footer, `<svg class="meadow" viewBox="0 0 1200 190" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${meadow}</svg>`, 'beforebegin');

  if (!calm) ['#ff7ab0', '#ffb13d', '#8f7bff'].forEach((color, i) =>
    add(document.body, `<div class="fly" style="--c:${color};animation-delay:-${i * 9}s;animation-duration:${24 + i * 7}s" aria-hidden="true"><i></i><i></i></div>`));

  // الوضع الليلي
  const button = document.createElement('button');
  button.id = 'night';
  button.setAttribute('aria-label', 'تبديل الوضع الليلي');
  const setNight = on => {
    root.toggleAttribute('data-night', on);
    button.textContent = on ? '☀️' : '🌙';
  };
  let saved = null;
  try { saved = localStorage.getItem('spring-night'); } catch {}
  setNight(saved === '1');
  button.onclick = () => {
    const on = !root.hasAttribute('data-night');
    setNight(on);
    try { localStorage.setItem('spring-night', on ? '1' : '0'); } catch {}
  };
  document.body.append(button);

  // ظهور تدريجي وإمالة ثلاثية الأبعاد
  const seen = new IntersectionObserver(list => list.forEach(e => e.isIntersecting && e.target.classList.add('seen')));
  document.querySelectorAll('#how article, #faq details').forEach(n => { n.classList.add('reveal'); seen.observe(n); });
  document.querySelectorAll('article').forEach(card => {
    card.onpointermove = e => {
      const r = card.getBoundingClientRect();
      card.style.transform = `perspective(600px) rotateY(${((e.clientX - r.left) / r.width - .5) * 14}deg) rotateX(${(.5 - (e.clientY - r.top) / r.height) * 14}deg)`;
    };
    card.onpointerleave = () => card.style.transform = '';
  });

  if (calm) return;

  // البتلات المتساقطة (ويراعات في الليل)
  const canvas = document.createElement('canvas');
  canvas.id = 'petals';
  document.body.append(canvas);
  const ctx = canvas.getContext('2d');
  let w, h, wind = 0, petals = [], burst = [];
  const petal = (top) => ({ x: rnd(0, w), y: top ? rnd(-h, 0) : rnd(0, h), s: rnd(5, 11), v: rnd(.5, 1.6), a: rnd(0, 6), spin: rnd(-.03, .03), c: pick(pinks) });
  const resize = () => {
    const d = Math.min(devicePixelRatio, 2);
    w = innerWidth; h = innerHeight;
    canvas.width = w * d; canvas.height = h * d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    petals = Array.from({ length: Math.min(70, Math.round(w / 18)) }, () => petal(false));
  };
  addEventListener('resize', resize);
  addEventListener('pointermove', e => wind = (e.clientX / w - .5) * 1.6);
  // انفجار بتلات عند الضغط على الأزرار الرئيسية
  addEventListener('click', e => {
    if (!e.target.closest('.primary,.dl,#night')) return;
    for (let i = 0; i < 30; i++) burst.push({ x: e.clientX, y: e.clientY, vx: rnd(-5, 5), vy: rnd(-7, 2), s: rnd(5, 10), a: rnd(0, 6), c: pick(pinks.concat('#ffc857', '#5ee0a8')), life: 1 });
  });
  const draw = (p, alpha) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.a);
    ctx.scale(1, Math.abs(Math.cos(p.a * 2)) * .8 + .2); // تقلّب البتلة
    ctx.fillStyle = p.c;
    ctx.beginPath();
    ctx.moveTo(0, -p.s);
    ctx.bezierCurveTo(p.s, -p.s, p.s, p.s * .6, 0, p.s);
    ctx.bezierCurveTo(-p.s, p.s * .6, -p.s, -p.s, 0, -p.s);
    ctx.fill();
    ctx.restore();
  };
  resize();
  (function frame(t = 0) {
    ctx.clearRect(0, 0, w, h);
    petals.forEach((p, i) => {
      p.y += p.v; p.x += wind + Math.sin(t / 900 + i) * .6; p.a += p.spin;
      if (p.y > h + 15) Object.assign(p, petal(false), { y: -15 });
      p.x = (p.x + w) % w;
      draw(p, .8);
    });
    burst = burst.filter(p => p.life > 0);
    burst.forEach(p => { p.x += p.vx; p.y += p.vy; p.vy += .2; p.a += .12; p.life -= .015; draw(p, Math.max(p.life, 0)); });
    if (root.hasAttribute('data-night')) for (let i = 0; i < 25; i++) {
      ctx.globalAlpha = .4 + .6 * Math.abs(Math.sin(t / 700 + i));
      ctx.shadowBlur = 14; ctx.shadowColor = ctx.fillStyle = '#ffe98a';
      ctx.beginPath();
      ctx.arc((i * 137 + Math.sin(t / 3000 + i) * 60 + w) % w, (i * 89 + Math.cos(t / 2500 + i) * 50 + h) % h, 2, 0, 7);
      ctx.fill();
      ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    }
    requestAnimationFrame(frame);
  })();
})();
