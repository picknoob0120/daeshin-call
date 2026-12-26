// 캠퍼스 지도: 실제 건물 윤곽을 살짝 세워 그린 SVG. 좌표 단위는 미터.
window.createMap = function (el) {
  const C = window.CAMPUS, NS = 'http://www.w3.org/2000/svg';
  const line = p => p.map((a, i) => (i ? 'L' : 'M') + a[0] + ' ' + a[1]).join('');
  const area = p => line(p) + 'Z';
  const up = (p, h) => p.map(a => [a[0], +(a[1] - h).toFixed(1)]);
  // 남쪽을 보는 벽만 그린다
  function walls(p, h) {
    let s = 0; p.forEach((a, i) => { const b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; });
    const q = s < 0 ? [...p].reverse() : p;
    return q.map((a, i) => {
      const b = q[(i + 1) % q.length];
      return b[0] < a[0] ? area([a, b, [b[0], b[1] - h], [a[0], a[1] - h]]) : '';
    }).join('');
  }
  const ways = k => C.ways.filter(w => w.k === k).map(w => line(w.p)).join('');
  const areas = k => C.areas.filter(a => a.k === k).map(a => area(a.p)).join('');
  const other = C.buildings.filter(b => !b.s), school = C.buildings.filter(b => b.s).sort((a, b) => Math.max(...a.p.map(p => p[1])) - Math.max(...b.p.map(p => p[1])));
  const tall = b => Math.min(b.f * 1.6, b.s ? 11 : 15);

  el.innerHTML = `<svg xmlns="${NS}"><defs>
    <linearGradient id="roof" gradientUnits="userSpaceOnUse" x1="-140" y1="150" x2="130" y2="-20">
      <stop stop-color="#00a651"/><stop offset=".45" stop-color="#4fc314"/><stop offset="1" stop-color="#e6f200"/></linearGradient>
    <linearGradient id="fld" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#0a7a35"/><stop offset="1" stop-color="#064d27"/></linearGradient>
    </defs><g id="world">
    <path class="a-park" d="${areas('park')}"/><path class="a-school" d="${areas('school')}"/>
    <path class="w-road" d="${ways('road')}"/><path class="w-main" d="${ways('main')}"/>
    <path class="w-rail" d="${ways('rail')}"/><path class="w-rail2" d="${ways('rail')}"/>
    <path class="a-campus" d="${areas('campus')}"/><path class="w-foot" d="${ways('foot')}"/>
    <path class="a-track" d="${areas('track')}"/><path class="a-pitch" d="${areas('pitch')}"/>
    <path class="b-wall" d="${other.map(b => walls(b.p, tall(b))).join('')}"/>
    <path class="b-roof" d="${other.map(b => area(up(b.p, tall(b)))).join('')}"/>
    ${school.map(b => `<g><path class="s-wall" d="${walls(b.p, tall(b)) + (b.h || []).map(h => area(h)).join('')}"/><path class="s-roof" fill-rule="evenodd" d="${area(up(b.p, tall(b))) + (b.h || []).map(h => area(up(h, tall(b)))).join('')}"/></g>`).join('')}
    <path id="trip2" fill="none"/><path id="trip" fill="none"/>
    </g></svg><div id="pins"></div>`;
  const svg = el.firstChild, world = svg.querySelector('#world'), pins = el.lastChild;
  const trip = svg.querySelector('#trip'), trip2 = svg.querySelector('#trip2');
  const V = { x: 0, y: 0, k: 1 }, marks = new Map();
  let inset = { l: 0, r: 0, t: 0, b: 0 }, anim, ends = null, tap = null;

  const size = () => [el.clientWidth, el.clientHeight];
  function draw() {
    const [w, h] = size(), tx = w / 2 - V.x * V.k, ty = h / 2 - V.y * V.k;
    world.setAttribute('transform', `translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${V.k.toFixed(4)})`);
    for (const m of marks.values()) {
      m.el.style.transform = `translate(${(m.x * V.k + tx).toFixed(1)}px,${(m.y * V.k + ty).toFixed(1)}px)`;
      if (m.acc !== undefined) m.el.style.setProperty('--acc', Math.round(m.acc * V.k * 2) + 'px');
    }
    el.classList.toggle('far', V.k < 1.05);
    if (ends) {
      const a = marks.get(ends[0]), b = marks.get(ends[1]);
      const dx = b && a ? b.x - a.x : 0, dy = b && a ? b.y - a.y : 0;
      const d = a && b ? `M${a.x} ${a.y}Q${a.x + dx / 2 + dy * .18} ${a.y + dy / 2 - Math.abs(dx) * .18} ${b.x} ${b.y}` : '';
      trip.setAttribute('d', d); trip2.setAttribute('d', d);
    }
  }
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function clamp() { V.k = Math.min(Math.max(V.k, .45), 7); V.x = Math.min(Math.max(V.x, -400), 400); V.y = Math.min(Math.max(V.y, -400), 400); }
  function go(t, ms = 650) {
    cancelAnimationFrame(anim);
    if (calm || document.hidden) { Object.assign(V, t); return draw(); }
    const s = { ...V }, t0 = performance.now();
    (function f(n) {
      const p = Math.min(Math.max((n - t0) / ms, 0), 1), e = 1 - (1 - p) ** 3;
      for (const i in t) V[i] = s[i] + (t[i] - s[i]) * e;
      draw(); if (p < 1) anim = requestAnimationFrame(f);
    })(t0);
  }
  const at = (px, py) => { const [w, h] = size(); return { x: V.x + (px - w / 2) / V.k, y: V.y + (py - h / 2) / V.k }; };
  function zoom(px, py, f) {
    const a = at(px, py); V.k *= f; clamp(); const b = at(px, py); V.x += a.x - b.x; V.y += a.y - b.y; clamp(); draw();
  }

  const P = new Map(); let moved = 0;
  const pos = e => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  svg.addEventListener('pointerdown', e => { cancelAnimationFrame(anim); svg.setPointerCapture(e.pointerId); if (!P.size) moved = 0; P.set(e.pointerId, pos(e)); });
  svg.addEventListener('pointermove', e => {
    const o = P.get(e.pointerId); if (!o) return;
    const n = pos(e), two = P.size === 2 && [...P].find(([i]) => i !== e.pointerId)[1];
    moved += Math.hypot(n[0] - o[0], n[1] - o[1]);
    if (two) zoom((n[0] + two[0]) / 2, (n[1] + two[1]) / 2, Math.hypot(n[0] - two[0], n[1] - two[1]) / Math.max(1, Math.hypot(o[0] - two[0], o[1] - two[1])));
    if (moved > 6) { const d = V.k * P.size; V.x -= (n[0] - o[0]) / d; V.y -= (n[1] - o[1]) / d; clamp(); draw(); }
    P.set(e.pointerId, n);
  });
  svg.addEventListener('pointerup', e => { if (P.delete(e.pointerId) && !P.size && moved < 7 && tap) tap(at(...pos(e))); });
  svg.addEventListener('pointercancel', e => P.delete(e.pointerId));
  el.addEventListener('wheel', e => { e.preventDefault(); cancelAnimationFrame(anim); zoom(...pos(e), Math.exp(-e.deltaY * .0015)); }, { passive: false });
  const sizeWatch = new ResizeObserver(draw); sizeWatch.observe(el);

  const api = {
    // 지정한 점들이 패널에 가리지 않는 영역에 들어오게 맞춘다
    fit(points, max = 3.4) {
      const [w, h] = size(), xs = points.map(p => p.x), ys = points.map(p => p.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const W = Math.max(80, w - inset.l - inset.r - 150), H = Math.max(80, h - inset.t - inset.b - 140);
      const k = Math.min(max, W / Math.max(x1 - x0, 1), H / Math.max(y1 - y0, 1));
      go({ k, x: (x0 + x1) / 2 - (inset.l - inset.r) / 2 / k, y: (y0 + y1) / 2 - (inset.t - inset.b) / 2 / k });
    },
    campus() { api.fit([{ x: -175, y: -130 }, { x: 150, y: 150 }], 2.4); },
    inset(i) { inset = i; },
    onTap(f) { tap = f; },
    mark(id, m) {
      let o = marks.get(id);
      if (!m) { if (o) { cancelAnimationFrame(o.raf); o.el.remove(); marks.delete(id); draw(); } return; }
      if (!o) { o = { el: document.createElement('div'), x: m.x, y: m.y }; pins.append(o.el); marks.set(id, o); }
      const cls = 'pin ' + m.cls; if (o.el.className !== cls) o.el.className = cls;
      if (o.html !== m.html) { o.html = m.html; o.el.innerHTML = m.html || ''; }
      o.acc = m.acc;
      if (o.tx === m.x && o.ty === m.y) return draw();
      o.tx = m.x; o.ty = m.y; cancelAnimationFrame(o.raf);
      if (!m.glide || calm || document.hidden) { o.x = m.x; o.y = m.y; return draw(); }
      const sx = o.x, sy = o.y, t0 = performance.now();
      (function f(n) {
        const p = Math.min(Math.max((n - t0) / m.glide, 0), 1);
        o.x = sx + (m.x - sx) * p; o.y = sy + (m.y - sy) * p; draw();
        if (p < 1) o.raf = requestAnimationFrame(f);
      })(t0);
    },
    trip(a, b) { ends = a ? [a, b] : null; if (!ends) { trip.setAttribute('d', ''); trip2.setAttribute('d', ''); } draw(); },
    fromGps: (lat, lng) => ({ x: (lng - C.origin.lng) * C.kx, y: -(lat - C.origin.lat) * C.ky }),
  };
  V.k = 1.4; draw();
  return api;
};
