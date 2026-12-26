{
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const SUBJECTS = ['국어', '수학', '영어', '과학', '사회', '한국사', '정보', '수행평가', '진로·입시', '기타'];
const PLACES = [
  { n: '고등학교 본관', x: 52, y: 47, f: 4 }, { n: '백암관', x: -120, y: 52, f: 4 }, { n: '중학교', x: -21, y: 78, f: 5 },
  { n: '우뜰리에', x: 43, y: 89, f: 1 }, { n: '드림아일랜드', x: 52, y: 133, f: 6 },
  { n: '운동장', x: 29, y: -21, f: 0 }, { n: '제2운동장', x: -119, y: -85, f: 0 }, { n: '아고라 음악당', x: -113, y: -128, f: 0 },
];
const I = {
  call: '<svg viewBox="0 0 24 24"><path d="M12 3c-4 0-7 3-7 6.800C5 15 12 21 12 21s7-6 7-11.200C19 6 16 3 12 3z"/><circle cx="12" cy="10" r="2.500"/></svg>',
  log: '<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6zM9 11h7M9 15h7"/></svg>',
  rank: '<svg viewBox="0 0 24 24"><path d="M4 21v-8h5v8M9.500 21V5h5v16M15 21v-6h5v6"/></svg>',
  me: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  star: '<svg class="star" viewBox="0 0 24 24"><path d="M12 2.500l2.900 6.200 6.800.8-5 4.700 1.300 6.700-6-3.300-6 3.300 1.300-6.700-5-4.700 6.800-.8z"/></svg>',
};
const demo = window.DEMO;
// 초대 링크(#code=...)로 들어오면 가입 화면에 코드를 채워 준다
const invite = decodeURIComponent((/^#code=(.+)$/.exec(location.hash) || [])[1] || '');
let firstUser = false;
let S = null, map = null, es = null, watch = null, wake = null;
let tab = 'home', mode = invite ? 'join' : 'login', pick = null, filter = '', find = '', pin = null, reporting = false, sheet = 'mid';
let gps = null, gpsMsg = '내 위치 켜기', manual = null, lastSent = 0, prev = '';

// ---------- 통신 ----------
async function api(name, body = {}) {
  if (demo) return apply(await demo.call(name, body));
  let r;
  try { r = await fetch('api/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw new Error('인터넷 연결을 확인해 주세요.'); }
  const v = await r.json().catch(() => ({ error: '서버 응답을 읽지 못했어요.' }));
  if (r.status === 401 && S) leave();
  if (!r.ok) throw new Error(v.error);
  if (v.me) apply(v);
  return v;
}
function listen() {
  if (demo) return demo.on((e, d) => e === 'loc' ? onLoc(d) : e === 'gps' ? setGps(d, 8) : apply(d));
  es?.close(); es = new EventSource('api/events');
  es.addEventListener('state', e => apply(JSON.parse(e.data)));
  es.addEventListener('loc', e => onLoc(JSON.parse(e.data)));
  es.onerror = () => { if (es.readyState === 2) setTimeout(() => S && boot(), 4000); };
}
function onLoc(l) { if (S?.call?.id === l.id && S.call.status === 'accepted') { S.call.loc = l; drawMap(); live(); } }

function apply(v) {
  if (!v?.me) return;
  const first = !S; S = v;
  if (first) enter();
  const c = S.call, key = c ? c.id + c.status : '';
  if (key !== prev) {
    const old = prev; prev = key; reporting = false;
    if (c) { pick = null; tab = 'home'; if (sheet === 'low') sheet = 'mid'; }
    if (!first) announce(c, old);
    if (!(c?.role === 'mentor' && c.status === 'accepted')) manual = null;
    keepAwake(c?.role === 'mentor' && c.status === 'accepted');
    render(); frame(); sendLoc(true);
  } else { render(); if (first) frame(); }
}
function announce(c, old) {
  const n = c && c.other.name;
  if (!c) { if (/requested|accepted|arrived/.test(old)) toast(ownAction ? '콜이 끝났어요.' : '상대가 콜을 끝냈거나 응답 시간이 지났어요.'); }
  else if (c.role === 'mentor' && c.status === 'requested') alertUser(`${n} 님이 ${c.place}에서 불러요`);
  else if (c.role === 'mentee' && c.status === 'accepted') alertUser(`${n} 멘토가 출발했어요`);
  else if (c.role === 'mentee' && c.status === 'arrived') alertUser(`${n} 멘토가 도착했어요`);
  else if (c.role === 'mentee' && c.status === 'reported') alertUser('도움 기록이 왔어요. 점수를 남겨 주세요');
  ownAction = false;
}
let ownAction = false, toastT, ac;
function toast(t, bad) { const e = $('#toast'); e.textContent = t; e.className = 'on' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => e.className = '', 3800); }
function alertUser(t) {
  toast(t); try { navigator.vibrate?.([180, 90, 180]); } catch {}
  try {
    ac ||= new AudioContext();
    [660, 880].forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(), s = ac.currentTime + i * .16; o.frequency.value = f; g.gain.setValueAtTime(.12, s); g.gain.exponentialRampToValueAtTime(.001, s + .3); o.connect(g).connect(ac.destination); o.start(s); o.stop(s + .3); });
  } catch {}
  try { if (document.hidden && Notification.permission === 'granted') new Notification('대신콜', { body: t, icon: 'icon.svg' }); } catch {}
}
async function keepAwake(on) {
  try { if (on && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => wake = null); } else if (!on && wake) { wake.release(); wake = null; } } catch {}
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && S?.call?.role === 'mentor' && S.call.status === 'accepted') keepAwake(true); });

// ---------- 위치 ----------
function setGps(p, acc) {
  gps = Math.hypot(p.x, p.y) > 420 ? null : { ...p, acc };
  gpsMsg = gps ? '내 위치' : '지금은 학교 밖이에요';
  $('#gpsText').textContent = gpsMsg; drawMap(); live(); sendLoc();
}
function startGps(focus) {
  if (demo) { setGps(demo.gps, 8); if (focus) map.fit([gps], 3); return; }
  if (!navigator.geolocation || !isSecureContext) return toast('위치를 쓰려면 https 주소로 접속해야 해요.', true);
  if (watch !== null) { if (gps && focus) map.fit([gps], 3); else if (focus) toast(gpsMsg); return; }
  gpsMsg = '위치 찾는 중'; $('#gpsText').textContent = gpsMsg;
  let once = focus;
  watch = navigator.geolocation.watchPosition(p => {
    setGps(map.fromGps(p.coords.latitude, p.coords.longitude), p.coords.accuracy);
    if (once && gps) { map.fit([gps], 3); once = false; }
  }, e => {
    if (e.code === 1) { navigator.geolocation.clearWatch(watch); watch = null; gps = null; gpsMsg = '위치 권한이 꺼져 있어요'; toast('브라우저 설정에서 위치 권한을 허용해 주세요. 지도를 눌러 직접 표시할 수도 있어요.', true); }
    else gpsMsg = '위치 신호가 약해요';
    $('#gpsText').textContent = gpsMsg; drawMap();
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
}
function sendLoc(force) {
  const c = S?.call, p = manual || gps;
  if (demo || !p || c?.role !== 'mentor' || c.status !== 'accepted' || (!force && Date.now() - lastSent < 1500)) return;
  lastSent = Date.now(); api('loc', { x: p.x, y: p.y, acc: p.acc || 0 }).catch(() => {});
}
setInterval(() => { if (Date.now() - lastSent > 9000) sendLoc(); live(); }, 5000);

const metres = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) * 1.35; // 직선거리에 돌아가는 길을 조금 더함
function eta(c) {
  const p = c.role === 'mentee' ? c.loc : manual || gps;
  if (!p) return { big: '위치 기다리는 중', sub: c.role === 'mentee' ? '멘토의 위치가 잡히면 지도에 나타나요' : '내 위치를 켜거나 지도를 눌러 표시해 주세요' };
  const d = metres(p, c), old = c.role === 'mentee' && !demo && Date.now() - c.loc.t > 40000;
  return { big: d < 25 ? '곧 도착' : `약 ${Math.max(1, Math.round(d / 72))}분`, sub: old ? '위치 신호가 잠시 끊겼어요' : `${Math.round(d / 5) * 5}m 남음` };
}
function live() {
  const c = S?.call; if (!c || c.status !== 'accepted' || !$('#eta')) return;
  const e = eta(c); $('#eta').textContent = e.big; $('#etaSub').textContent = e.sub;
}

// ---------- 지도 ----------
// 보내 준 물결 이미지에서 색이 좋은 부분만 골라 프로필 배경으로 쓴다
const CROP = ['60% 22%', '76% 50%', '2% 30%', '58% 66%', '36% 92%', '97% 22%', '92% 46%', '44% 8%'];
const face = (u, cls = '') => `<i class="face ${cls}" style="background-position:${CROP[u.id % 8]}"><b>${esc(u.name.slice(-2))}</b></i>`;
const short = t => { const b = PLACES.find(p => t.startsWith(p.n + ' ')); return b ? t.slice(b.n.length + 1) : t; };
function drawMap() {
  if (!map || !S) return;
  const c = S.call, mine = manual || gps, moving = c?.status === 'accepted';
  map.mark('me', mine && { ...mine, cls: 'me', html: '<i></i><b></b><span>나</span>', glide: 900 });
  const dest = c && c.status !== 'reported' ? c : pin;
  map.mark('dest', dest && { x: dest.x, y: dest.y, cls: 'dest', html: `<i></i><span>${esc(c ? short(c.place) : pin.label)}</span>` });
  PLACES.forEach((p, i) => map.mark('p' + i, { x: p.x, y: p.y - p.f * 1.2, cls: dest && Math.hypot(p.x - dest.x, p.y - dest.y) < 22 ? 'label off' : 'label', html: `<span>${p.n}</span>` }));
  const l = moving && c.role === 'mentee' && c.loc;
  map.mark('mentor', l && { x: l.x, y: l.y, acc: l.acc, cls: 'mentor', html: `<em></em>${face(c.other)}<span>${esc(c.other.name)} 멘토</span>`, glide: 1400 });
  map.trip(moving ? (c.role === 'mentee' ? 'mentor' : 'me') : null, 'dest');
}
function insets() {
  const wide = innerWidth >= 900, p = $('#panel');
  const h = { low: 168, mid: Math.round(innerHeight * .56), high: innerHeight - 84 }[sheet];
  p.style.height = wide ? '' : h + 'px';
  $('#app').style.setProperty('--sheet', (wide ? 0 : h) + 'px');
  map.inset(wide ? { l: p.offsetWidth, r: 0, t: 40, b: 0 } : { l: 0, r: 0, t: 50, b: Math.min(h, innerHeight * .56) });
}
function frame() {
  if (!map) return; insets(); drawMap();
  const c = S?.call;
  if (c && c.status !== 'reported') {
    const p = c.status === 'accepted' && (c.role === 'mentee' ? c.loc : manual || gps);
    map.fit(p ? [p, c] : [c], 2.8);
  } else if (pin) map.fit([pin], 2.6); else map.campus();
}
function onTap(p) {
  if (Math.hypot(p.x, p.y) > 420) return;
  const c = S.call;
  if (c?.role === 'mentor' && c.status === 'accepted') { manual = { ...p, acc: 0 }; drawMap(); render(); live(); sendLoc(true); toast('이 위치를 멘티에게 보냈어요.'); }
  else if (pick) { pin = { ...pin, ...p, moved: true }; drawMap(); $('#pinHint').textContent = '지도에 찍은 자리로 불러요.'; }
}

// ---------- 화면 조각 ----------
const chips = (name, list, sel, type = 'radio') => `<div class="chips">${list.map(([v, t], i) => `<label><input type="${type}" name="${name}" id="${name}-${i}" value="${esc(v)}" ${sel.includes(v) ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div>`;
const pair = l => l.map(v => [v, v]);
const stars = n => `<span class="stars" aria-label="별점 ${n}점">${[1, 2, 3, 4, 5].map(i => i <= n ? I.star : I.star.replace('star', 'star no')).join('')}</span>`;
const when = t => new Date(t).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
const score = u => u.helps ? `${I.star}${u.avg.toFixed(1)}<small>도움 ${u.helps}번</small>` : '<small>첫 도움을 기다려요</small>';
const STAT = { on: '부를 수 있어요', busy: '도움 중', off: '쉬는 중' };

function mentorRows() {
  const rank = { on: 0, busy: 1, off: 2 };
  const l = S.people.filter(u => u.id !== S.me.id && (!filter || u.subjects.includes(filter)) && (!find || (u.name + u.klass + u.subjects).includes(find)))
    .sort((a, b) => rank[a.status] - rank[b.status] || b.points - a.points);
  if (!l.length) return `<div class="empty"><p>${S.people.length < 2 ? '아직 가입한 멘토가 없어요.' : '조건에 맞는 멘토가 없어요.'}</p><small>${S.people.length < 2 ? '친구들에게 이 주소와 가입 코드를 알려 주세요.' : '과목이나 검색어를 바꿔 보세요.'}</small></div>`;
  return l.map(u => `<button class="row ${u.status}" data-act="pick" data-id="${u.id}" ${u.status === 'on' ? '' : 'disabled'}>
    ${face(u)}<span class="who"><b>${esc(u.name)}</b> <small>${esc(u.klass)}</small><em>${esc(u.subjects.join(', ') || '과목 미정')}</em>${u.intro ? `<q>${esc(u.intro)}</q>` : ''}</span>
    <span class="side"><i>${STAT[u.status]}</i><span class="score">${score(u)}</span></span></button>`).join('');
}
const home = () => `<div class="pad"><h1>누구를 부를까요?</h1>
  <input id="find" type="search" placeholder="이름, 반, 과목으로 찾기" value="${esc(find)}" aria-label="멘토 찾기" autocomplete="off">
  ${chips('filter', [['', '전체'], ...pair(SUBJECTS)], [filter])}</div><div id="rows"></div>`;

function lastPlace() { try { return JSON.parse(localStorage.getItem('dsc-place')) || {}; } catch { return {}; } }
function form() {
  const u = S.people.find(p => p.id === pick), old = lastPlace();
  const pl = PLACES.find(p => p.n === old.b) || PLACES[0];
  return `<form class="pad" data-form="request"><button type="button" class="back" data-act="back">${I.back}멘토 목록</button>
  <div class="hero">${face(u, 'big')}<div><h1>${esc(u.name)}</h1><p>${esc(u.klass)}, ${esc(u.subjects.join(', ') || '과목 미정')}</p><span class="score">${score(u)}</span></div></div>
  <fieldset><legend>어디로 부를까요?</legend>${chips('b', PLACES.map(p => [p.n, p.n]), [pl.n])}
  <div id="floors">${floors(pl, old.f)}</div>
  <label class="f">교실 이름<input id="room" name="room" maxlength="20" required value="${esc(old.room || S.me.klass + ' 교실')}"></label>
  <small id="pinHint">지도를 누르면 자리를 더 정확히 찍을 수 있어요.</small></fieldset>
  <fieldset><legend>어떤 과목인가요?</legend>${chips('subject', pair(SUBJECTS), [filter || u.subjects[0] || '기타'])}</fieldset>
  <label class="f">무엇이 어려운가요?<textarea id="note" name="note" rows="3" minlength="2" maxlength="200" required placeholder="예: 수학Ⅱ 접선의 방정식 문제가 안 풀려요"></textarea></label>
  <button class="go" type="submit">${esc(u.name)} 멘토 부르기</button></form>`;
}
const floors = (p, f) => p.f > 1 ? chips('f', Array.from({ length: p.f }, (_, i) => [String(i + 1), i + 1 + '층']), [f && +f <= p.f ? String(f) : '1']) : '';

const steps = n => `<ol class="steps">${['호출', '이동', '도움', '기록과 점수'].map((t, i) => `<li class="${i < n ? 'ok' : i === n ? 'now' : ''}">${t}</li>`).join('')}</ol>`;
const about = c => `<dl class="about"><dt>장소</dt><dd>${esc(c.place)}</dd><dt>과목</dt><dd>${esc(c.subject)}</dd><dt>내용</dt><dd>${esc(c.note)}</dd></dl>`;
const card = (img, t, s, c) => `<div class="card ${img}"><div>${t}${s}</div>${face(c.other, 'big')}</div>`;
const quit = (c, t) => `<button class="quiet" data-act="cancel" data-id="${c.id}">${t}</button>`;
function callView(c) {
  const n = esc(c.other.name), tor = c.role === 'mentor', who = `${n}, ${esc(c.other.klass)}`;
  if (c.status === 'requested') return tor
    ? `<div class="pad">${steps(0)}${card('waves', `<h1>${n} 님이<br>부르고 있어요</h1>`, `<p class="ask">${esc(c.subject)}: ${esc(c.note)}</p>`, c)}${about(c)}
       <div class="two"><button class="line" data-act="decline" data-id="${c.id}">이번엔 어려워요</button><button class="go" data-act="accept" data-id="${c.id}">갈게요</button></div><small class="mid">수락하면 도착할 때까지만 내 위치가 ${n} 님에게 보여요.</small></div>`
    : `<div class="pad">${steps(0)}${card('glow', `<h1>응답을<br>기다리는 중</h1>`, `<p>${who}</p>`, c)}${about(c)}${quit(c, '콜 취소하기')}<small class="mid">5분 안에 답이 없으면 자동으로 끝나요.</small></div>`;
  if (c.status === 'accepted') {
    const e = eta(c);
    return `<div class="pad">${steps(1)}${card('waves', `<p>${tor ? `${n} 님에게 가는 중` : `${n} 멘토가 오는 중`}</p><h1 id="eta">${e.big}</h1>`, `<p id="etaSub">${e.sub}</p>`, c)}${about(c)}
    ${tor ? `<button class="go" data-act="arrive" data-id="${c.id}">도착했어요</button>${manual ? '<button class="line" data-act="auto">GPS 위치로 되돌리기</button>' : '<small class="mid">건물 안에서 위치가 어긋나면 지도에서 지금 있는 곳을 눌러 주세요.</small>'}` : '<small class="mid">건물 안에서는 위치가 조금 어긋날 수 있어요.</small>'}${quit(c, '콜 취소하기')}</div>`;
  }
  if (c.status === 'arrived') {
    if (tor && reporting) return `<form class="pad" data-form="report"><button type="button" class="back" data-act="unreport">${I.back}돌아가기</button><h1>어떤 도움을 줬나요?</h1>
      <p class="lead">${n} 님이 읽고 점수를 남겨요.</p>
      <label class="f">무엇을 도왔나요?<textarea id="what" name="what" rows="3" minlength="5" maxlength="300" required placeholder="예: 접선의 방정식을 세우는 순서"></textarea></label>
      <label class="f">어떻게 도왔나요?<textarea id="how" name="how" rows="5" minlength="5" maxlength="600" required placeholder="예: 그래프를 같이 그려 보고, 비슷한 문제 두 개를 직접 풀게 했어요"></textarea></label>
      <button class="go" type="submit">기록 보내기</button></form>`;
    return `<div class="pad">${steps(2)}${card('beam', `<h1>${tor ? '도움을<br>주는 중' : `${n} 멘토와<br>함께하는 중`}</h1>`, `<p>${who}</p>`, c)}${about(c)}
    ${tor ? '<button class="go" data-act="report">도움이 끝났어요</button>' : '<small class="mid">끝나면 멘토가 기록을 보내요. 그때 점수를 줄 수 있어요.</small>'}${quit(c, '콜 취소하기')}</div>`;
  }
  return `<form class="pad" data-form="rate">${steps(3)}${card('beam', '<h1>도움은<br>어땠나요?</h1>', `<p>${n} 멘토의 기록</p>`, c)}
    <dl class="about"><dt>무엇을</dt><dd>${esc(c.what)}</dd><dt>어떻게</dt><dd>${esc(c.how)}</dd></dl>
    <fieldset><legend>점수 주기</legend><div class="rate">${[5, 4, 3, 2, 1].map(i => `<input type="radio" name="stars" id="s${i}" value="${i}"><label for="s${i}" aria-label="별 ${i}개">${I.star}</label>`).join('')}</div><small class="mid" id="pts">별 하나에 20점이 멘토에게 쌓여요.</small></fieldset>
    <label class="f">고마운 점 한마디<input id="thanks" name="thanks" maxlength="100" placeholder="안 써도 괜찮아요"></label><button class="go" type="submit">점수 보내기</button></form>`;
}
const logs = () => `<div class="pad"><h1>도움 기록</h1></div>${S.history.map(h => `<article>${face(h.other)}<div><h2>${h.role === 'mentor' ? `${esc(h.other.name)} 님을 도왔어요` : `${esc(h.other.name)} 멘토에게 배웠어요`}</h2>
  <small>${when(h.updated)}, ${esc(h.subject)}, ${esc(h.place)}</small><dl><dt>무엇을</dt><dd>${esc(h.what)}</dd><dt>어떻게</dt><dd>${esc(h.how)}</dd></dl>
  ${h.stars ? `<p class="got">${stars(h.stars)}<b>${h.stars * 20}점</b></p>${h.thanks ? `<q>${esc(h.thanks)}</q>` : ''}` : '<small>점수를 기다리는 중</small>'}</div></article>`).join('') || '<div class="empty"><p>아직 기록이 없어요.</p><small>첫 콜이 끝나면 무엇을 어떻게 도왔는지 여기에 남아요.</small></div>'}`;
function ranks() {
  const l = S.people.filter(u => u.points).sort((a, b) => b.points - a.points || b.avg - a.avg), top = l[0];
  if (!top) return '<div class="pad"><h1>멘토 랭킹</h1></div><div class="empty"><p>아직 점수를 받은 멘토가 없어요.</p><small>멘티가 별을 주면 하나에 20점씩 쌓여요.</small></div>';
  let at = 0;
  return `<div class="pad"><h1>멘토 랭킹</h1></div>${l.map((u, i) => { if (!i || u.points < l[i - 1].points) at = i + 1; return `<div class="rank ${u.id === S.me.id ? 'mine' : ''}"><b class="no">${at}</b>${face(u)}<span class="who"><b>${esc(u.name)}</b> <small>${esc(u.klass)}</small><span class="bar"><i style="width:${u.points / top.points * 100}%"></i></span></span><b class="pt">${u.points}<small>점</small></b></div>`; }).join('')}`;
}
const mine = () => `<form class="pad" data-form="profile"><div class="card waves"><div><p>${esc(S.me.klass)} ${+S.me.sid.slice(3)}번</p><h1>${esc(S.me.name)}</h1><p>${S.me.points}점, 도움 ${S.me.helps}번</p></div></div>
  <fieldset><legend>도와줄 수 있는 과목</legend>${chips('subjects', pair(SUBJECTS), S.me.subjects, 'checkbox')}</fieldset>
  <label class="f">한 줄 소개<input id="intro" name="intro" maxlength="60" value="${esc(S.me.intro)}" placeholder="예: 개념부터 천천히 설명해요"></label>
  <button class="go" type="submit">저장하기</button></form>
  ${S.me.code ? `<div class="pad"><h2>친구 초대하기</h2><p class="lead2">이 링크로 들어오면 가입 코드가 자동으로 채워져요. 우리 학교 학생에게만 보내 주세요.</p>
  <input id="link" readonly aria-label="초대 링크" value="${esc(inviteLink())}"><button class="line" data-act="copy">초대 링크 복사</button></div>
  <form class="pad" data-form="reset"><label class="f">비밀번호를 잊은 학생의 학번<input id="rsid" name="sid" inputmode="numeric" maxlength="5" required></label><button class="line" type="submit">임시 비밀번호 만들기</button><p id="temp" role="status"></p></form>` : ''}
  <form class="pad" data-form="password"><label class="f">새 비밀번호<input id="npw" name="pw" type="password" minlength="8" required autocomplete="new-password" placeholder="8자 이상"></label><button class="line" type="submit">비밀번호 바꾸기</button>
  <button type="button" class="quiet" data-act="logout">로그아웃</button></form>`;
const inviteLink = () => `${location.origin}/#code=${encodeURIComponent(S.me.code)}`;

const auth = () => `<div class="art"><p class="brand"><img src="icon.svg" alt="">대신콜</p><div><h1>교실에서 부르면<br>멘토가 와요</h1><p>대전대신고등학교 학생이 서로 돕는 멘토 콜</p></div></div>
  <form data-form="${mode}"><h2>${mode === 'login' ? '로그인' : '가입하기'}</h2>
  <label class="f">학번<input id="sid" name="sid" inputmode="numeric" maxlength="5" required autocomplete="username" placeholder="2학년 3반 15번이면 20315"></label>
  ${mode === 'join' ? '<label class="f">이름<input id="name" name="name" maxlength="12" required autocomplete="name"></label>' : ''}
  <label class="f">비밀번호<input id="pw" name="pw" type="password" required minlength="${mode === 'join' ? 8 : 1}" autocomplete="${mode === 'join' ? 'new' : 'current'}-password" ${mode === 'join' ? 'placeholder="8자 이상"' : ''}></label>
  ${mode === 'join' ? `<label class="f">가입 코드<input id="code" name="code" required autocomplete="off" minlength="${firstUser ? 6 : 1}" value="${esc(invite)}" placeholder="${firstUser ? '새로 정할 코드, 6자 이상' : '운영자에게 받은 코드'}"></label>${firstUser ? '<small>첫 가입자예요. 여기서 정한 코드로 친구들이 가입하고, 내가 운영자가 돼요.</small>' : ''}
  <fieldset><legend>도와줄 수 있는 과목</legend>${chips('subjects', pair(SUBJECTS), [], 'checkbox')}</fieldset>
  <label class="agree"><input type="checkbox" id="agree" name="agree" required><span>콜을 수락해 이동하는 동안에만 내 위치가 상대 한 명에게 보이고, 도착하면 지워지는 것에 동의해요.</span></label>` : ''}
  <button class="go" type="submit">${mode === 'login' ? '로그인' : '가입하고 시작하기'}</button>
  <button type="button" class="quiet" data-act="mode">${mode === 'login' ? '처음이라면 가입하기' : '이미 계정이 있어요'}</button></form>`;

function set(e, h) { if (e._h !== h) { e._h = h; e.innerHTML = h; return true; } }
function render() {
  $('#auth').hidden = !!S; $('#app').hidden = !S;
  if (!S) return set($('#auth'), auth());
  const inHome = tab === 'home';
  set($('#top'), `<p class="brand"><img src="icon.svg" alt="">대신콜</p><label class="switch"><span>콜 받기</span><input type="checkbox" id="avail" ${S.me.available ? 'checked' : ''}><i></i></label>`);
  set($('#nav'), [['home', '콜', I.call], ['log', '기록', I.log], ['rank', '랭킹', I.rank], ['me', '나', I.me]].map(([k, t, i]) => `<button data-act="tab" data-id="${k}" ${k === tab ? 'aria-current="page"' : ''}>${i}${t}${k === 'home' && S.call && tab !== 'home' ? '<u></u>' : ''}</button>`).join(''));
  if (pick && S.people.find(p => p.id === pick)?.status !== 'on') { pick = null; pin = null; toast('이 멘토는 방금 다른 콜을 받았거나 쉬고 있어요.'); }
  // 폼은 입력 중에 다시 그리지 않도록 화면이 바뀔 때만 새로 만든다
  const kind = !inHome ? tab : S.call ? 'c' + S.call.id + S.call.status + reporting + !!manual : pick ? 'p' + pick : 'home';
  const v = $('#view'), fresh = v.dataset.kind !== kind;
  if (fresh || !/^(p|home|me|c)/.test(kind)) {
    set(v, tab === 'log' ? logs() : tab === 'rank' ? ranks() : tab === 'me' ? mine() : S.call ? callView(S.call) : pick ? form() : home());
    v.dataset.kind = kind; if (fresh) v.scrollTop = 0;
  }
  if (kind === 'home') set($('#rows'), mentorRows());
  if (!pick) pin = null;
  drawMap();
}

// ---------- 동작 ----------
function placePin() {
  const f = $('[data-form=request]'); if (!f) return;
  const p = PLACES.find(x => x.n === f.b.value);
  pin = { x: p.x, y: p.y, label: p.n };
}
const acts = {
  mode() { mode = mode === 'login' ? 'join' : 'login'; render(); scrollTo(0, 0); },
  tab(id) { tab = id; pick = null; if (sheet === 'low') sheet = 'mid'; render(); insets(); },
  pick(id) { pick = +id; render(); placePin(); sheet = 'mid'; frame(); },
  back() { pick = null; pin = null; render(); frame(); },
  report() { reporting = true; sheet = 'high'; render(); insets(); },
  unreport() { reporting = false; sheet = 'mid'; render(); insets(); },
  auto() { manual = null; render(); live(); sendLoc(true); },
  async copy() {
    try { await navigator.clipboard.writeText(inviteLink()); toast('초대 링크를 복사했어요.'); } catch { $('#link').select(); toast('링크를 길게 눌러 복사해 주세요.'); }
  },
  gps() { startGps(true); },
  campus() { map.campus(); },
  grab() { sheet = { low: 'mid', mid: 'high', high: 'low' }[sheet]; insets(); },
  accept(id) { startGps(); return api('accept', { id: +id }); },
  decline: id => api('decline', { id: +id }), cancel: id => api('cancel', { id: +id }), arrive: id => api('arrive', { id: +id }),
  async logout() { await api('logout').catch(() => {}); leave(); },
};
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  if (b.id === 'grab' && dragged) { dragged = false; return; }
  const wait = /accept|decline|cancel|arrive|logout/.test(b.dataset.act);
  if (wait) { b.disabled = true; ownAction = true; }
  try { await acts[b.dataset.act](b.dataset.id); } catch (x) { ownAction = false; toast(x.message, true); }
  if (wait) b.disabled = false;
});
let dragged = false, dy = 0;
$('#grab').addEventListener('pointerdown', e => { dy = e.clientY; $('#grab').setPointerCapture(e.pointerId); });
$('#grab').addEventListener('pointerup', e => {
  const d = e.clientY - dy; dragged = Math.abs(d) > 12; if (!dragged) return;
  const o = ['low', 'mid', 'high']; sheet = o[Math.min(2, Math.max(0, o.indexOf(sheet) + (d < 0 ? 1 : -1)))]; insets();
});
document.addEventListener('input', e => { if (e.target.id === 'find') { find = e.target.value.trim(); set($('#rows'), mentorRows()); } });
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.name === 'filter') { filter = t.value; set($('#rows'), mentorRows()); }
  if (t.name === 'b') { placePin(); $('#floors').innerHTML = floors(PLACES.find(p => p.n === t.value)); $('#pinHint').textContent = '지도를 누르면 자리를 더 정확히 찍을 수 있어요.'; frame(); }
  if (t.name === 'stars') $('#pts').textContent = `멘토에게 ${t.value * 20}점이 쌓여요.`;
  if (t.id === 'avail') {
    const on = t.checked;
    try { if (on && !demo && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch {}
    try { await api('available', { on }); toast(on ? '이제 멘토로 콜을 받아요. 이 화면을 켜 두세요.' : '콜 받기를 껐어요.'); } catch (x) { t.checked = !on; toast(x.message, true); }
  }
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, k = f.dataset.form, d = new FormData(f), b = f.querySelector('[type=submit]');
  const v = Object.fromEntries(d); b.disabled = true;
  try {
    if (k === 'login') await api('login', { sid: v.sid.trim(), pw: v.pw });
    if (k === 'join') { await api('signup', { ...v, subjects: d.getAll('subjects'), agree: true }); firstUser = false; if (invite) history.replaceState(null, '', location.pathname); }
    if (k === 'profile') { await api('profile', { intro: v.intro, subjects: d.getAll('subjects') }); toast('저장했어요.'); }
    if (k === 'reset') { const { temp } = await api('reset', { sid: v.sid.trim() }); $('#temp').textContent = `${v.sid} 임시 비밀번호: ${temp}`; }
    if (k === 'password') { await api('password', { pw: v.pw }); f.reset(); toast('비밀번호를 바꿨어요.'); }
    if (k === 'request') {
      try { localStorage.setItem('dsc-place', JSON.stringify({ b: v.b, f: v.f, room: v.room })); } catch {}
      await api('request', { mentor: pick, subject: v.subject, note: v.note, place: `${v.b} ${v.f ? v.f + '층 ' : ''}${v.room}`.trim(), x: pin.x, y: pin.y });
    }
    if (k === 'report') { ownAction = true; sheet = 'mid'; await api('report', { id: S.call.id, what: v.what, how: v.how }); toast('기록을 보냈어요. 멘티가 점수를 주면 쌓여요.'); tab = 'log'; render(); insets(); }
    if (k === 'rate') { if (!v.stars) throw new Error('별점을 골라 주세요.'); await api('rate', { id: S.call.id, stars: +v.stars, thanks: v.thanks }); toast('점수를 보냈어요. 고마워요!'); tab = 'log'; render(); }
  } catch (x) { ownAction = false; toast(x.message, true); }
  b.disabled = false;
});
addEventListener('resize', () => S && insets());

function enter() {
  $('#app').hidden = false;
  if (!map) {
    map = createMap($('#map')); map.onTap(onTap);
  }
  listen();
  if (demo) startGps(); else navigator.permissions?.query({ name: 'geolocation' }).then(p => p.state === 'granted' && startGps()).catch(() => {});
}
function leave() {
  es?.close(); es = null; if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null; gps = manual = pin = pick = null; S = null; prev = ''; tab = 'home'; mode = 'login'; gpsMsg = '내 위치 켜기'; $('#gpsText').textContent = gpsMsg;
  keepAwake(false); render();
}
async function boot() {
  if (demo) return apply(await demo.call('state'));
  try { const r = await fetch('api/state'); if (r.ok) { const v = await r.json(); if (S) listen(); return apply(v); } if (r.status === 401) { if (S) return leave(); const h = await fetch('api/hello'); if (h.ok && (await h.json()).first) { firstUser = true; mode = 'join'; } } } catch { if (S) return void setTimeout(boot, 4000); }
  render();
}
boot();
}
