// 체험판: 서버 대신 브라우저 안에서 가상의 멘토와 멘티가 움직인다.
{
const now = () => Date.now(), klass = s => `${s[0]}학년 ${+s.slice(1, 3)}반`, wait = (f, ms) => setTimeout(f, ms);
const mk = (id, sid, name, subjects, intro, status, helps, avg) => ({ id, sid, name, klass: klass(sid), subjects, intro, status, helps, avg, points: Math.round(avg * helps) * 20 });
const people = [
  mk(1, '20315', '나체험', ['정보'], '', 'off', 0, 0),
  mk(8, '30102', '이도윤', ['수학', '과학'], '막힌 줄부터 같이 풀어요', 'on', 14, 4.9),
  mk(3, '20708', '박서진', ['영어', '국어'], '지문 구조 잡는 법을 알려 줘요', 'on', 11, 4.7),
  mk(4, '30511', '최은호', ['수학', '정보'], '코딩 수행평가 환영', 'on', 6, 5),
  mk(5, '20122', '정하람', ['사회', '한국사'], '흐름으로 외우게 도와요', 'busy', 8, 4.5),
  mk(6, '30904', '윤지후', ['과학', '진로·입시'], '생기부 이야기도 좋아요', 'off', 4, 4.8),
];
let call = null, avail = false, emit = () => {}, clock, nid = 10;
const history = [{ id: 2, role: 'mentee', other: people[2], subject: '영어', note: '', place: '고등학교 본관 2층 2학년 3반 교실', status: 'done', updated: now() - 2 * 864e5, what: '긴 문장에서 주어와 동사 찾기', how: '모의고사 지문 하나를 골라 문장마다 뼈대에 밑줄을 치며 같이 읽었어요.', stars: 5, thanks: '지문이 덜 무서워졌어요' }];
const START = { x: 52, y: 62 }, demo = window.DEMO = { gps: START, on: f => emit = f };
const snap = () => {
  Object.assign(people[0], { status: call ? 'busy' : avail ? 'on' : 'off' });
  return structuredClone({ me: { ...people[0], available: avail }, people: people.map(p => ({ ...p, status: call && call.other.id === p.id ? 'busy' : p.status })), call, history });
};
const push = () => emit('state', snap());
const set = (s, x) => { Object.assign(call, { status: s, updated: now() }, x); push(); };
function walk(path, secs, step, done) {
  const seg = path.slice(1).map((p, i) => Math.hypot(p.x - path[i].x, p.y - path[i].y)), all = seg.reduce((a, b) => a + b, 0), t0 = now();
  clearInterval(clock);
  clock = setInterval(() => {
    let d = Math.min(1, (now() - t0) / 1000 / secs) * all, i = 0; const end = d >= all;
    while (i < seg.length - 1 && d > seg[i]) d -= seg[i++];
    const f = Math.min(1, d / (seg[i] || 1)), a = path[i], b = path[i + 1];
    step({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }); if (end) { clearInterval(clock); done?.(); }
  }, 1200);
}
const route = to => [{ x: -119, y: -78 }, { x: -48, y: -66 }, { x: -44, y: 18 }, { x: 18, y: 26 }, { x: to.x, y: to.y }];
const score = (p, n) => { p.avg = Math.round((p.avg * p.helps + n) / (p.helps + 1) * 10) / 10; p.helps++; p.points += n * 20; };
const close = () => { clearInterval(clock); call = null; };
const A = {
  state() {}, password() {}, profile(b) { people[0].subjects = b.subjects; people[0].intro = b.intro; }, login() {}, signup(b) { if (b.name) people[0].name = b.name; }, logout() { close(); avail = false; },
  available(b) {
    avail = b.on;
    if (avail) wait(() => { if (!avail || call) return; call = { id: nid++, role: 'mentor', other: { id: 9, name: '한유찬', klass: '1학년 4반' }, subject: '정보', note: '파이썬 반복문이 왜 끝나지 않는지 모르겠어요', place: '백암관 2층 1학년 4반 교실', x: -120, y: 52, created: now() }; set('requested'); }, 2500);
  },
  request(b) {
    const p = people.find(p => p.id === b.mentor), id = nid++, on = f => () => call?.id === id && f();
    call = { id, role: 'mentee', other: p, subject: b.subject, note: b.note, place: b.place, x: b.x, y: b.y, status: 'requested', created: now(), updated: now(), loc: null };
    wait(on(() => {
      const r = route(call); set('accepted', { loc: { ...r[0], acc: 10, t: now() } });
      walk(r, 26, l => { call.loc = { ...l, acc: 10, t: now() }; emit('loc', { id, ...call.loc }); }, on(() => {
        set('arrived', { loc: null });
        wait(on(() => set('reported', { what: '막힌 부분의 개념을 다시 정리했어요', how: '그림을 그려 가며 원리를 설명하고, 비슷한 문제 두 개를 직접 풀어 보게 했어요.' })), 6000);
      }));
    }), 3000);
  },
  accept() { set('accepted'); walk([START, { x: 18, y: 30 }, { x: -60, y: 40 }, { x: -118, y: 56 }], 24, p => { demo.gps = p; emit('gps', p); }); },
  decline: close, cancel: close, arrive() { clearInterval(clock); set('arrived'); },
  report(b) {
    const h = { ...call, status: 'reported', updated: now(), ...b, stars: null }; history.unshift(h); close();
    wait(() => { Object.assign(h, { status: 'done', stars: 5, thanks: '드디어 반복문이 끝났어요' }); score(people[0], 5); push(); }, 4000);
  },
  rate(b) { score(people.find(p => p.id === call.other.id), b.stars); history.unshift({ ...call, status: 'done', updated: now(), stars: b.stars, thanks: b.thanks }); close(); },
  loc() {},
};
demo.call = async (n, b) => { A[n](b || {}); return snap(); };
}
