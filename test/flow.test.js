const test = require('node:test'), assert = require('node:assert');
const { spawn } = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
let proc, base; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsc-'));
// TEST_URL 이 있으면 이미 켜진 서버(예: wrangler dev)를 시험한다. 그 서버의 가입 코드는 abc 여야 한다.
test.before(() => new Promise(ok => {
  if (process.env.TEST_URL) { base = process.env.TEST_URL; return ok(); }
  proc = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: 0, DATA_DIR: dir, JOIN_CODE: 'abc' } });
  proc.stdout.on('data', d => { const m = /localhost:(\d+)/.exec(d); if (m) { base = `http://localhost:${m[1]}/`; ok(); } });
}));
test.after(() => { proc?.kill(); fs.rmSync(dir, { recursive: true }); });
function user() {
  let cookie = '';
  const f = async (name, b) => {
    const r = await fetch(base + 'api/' + name, b ? { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(b) } : { headers: { cookie } });
    const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
    return { code: r.status, ...(await r.json()) };
  };
  f.cookie = () => cookie; return f;
}
const join = (u, sid, name, x = {}) => u('signup', { sid, name, pw: 'password1', code: 'abc', agree: true, subjects: ['수학', '없는과목'], ...x });
const req = (m, x = {}) => ({ mentor: m, subject: '수학', place: '본관 3층 2-4', note: '미분 문제', x: 50, y: 50, ...x });

test('가입, 콜, 이동, 기록, 점수까지 전체 흐름', async () => {
  const a = user(), b = user(), c = user();
  assert.equal((await join(a, '20315', '김멘티', { code: 'x' })).code, 403);
  assert.equal((await join(a, '90315', '김멘티')).code, 400);
  assert.equal((await join(a, '20315', '김멘티', { agree: false })).code, 400);
  const A = await join(a, '20315', '김멘티'), B = await join(b, '30102', '이멘토'), C = await join(c, '10101', '박구경');
  assert.equal(A.code, 200); assert.equal(A.me.klass, '2학년 3반'); assert.deepEqual(A.me.subjects, ['수학']);
  assert.equal((await join(user(), '20315', '중복')).code, 409);
  assert.equal((await user()('state')).code, 401);
  assert.equal((await user()('login', { sid: '20315', pw: 'nope' })).code, 401);
  assert.equal((await user()('login', { sid: '20315', pw: 'password1' })).code, 200);

  assert.equal((await a('request', req(B.me.id))).code, 409, '콜 받기를 끈 멘토');
  await b('available', { on: true }); await a('available', { on: true });
  assert.equal((await a('request', req(A.me.id))).code, 400, '자기 자신');
  assert.equal((await a('request', req(B.me.id, { x: 5000 }))).code, 400, '학교 밖');
  const r = await a('request', req(B.me.id)); assert.equal(r.call.status, 'requested');
  assert.equal((await c('request', req(B.me.id))).code, 409, '이미 콜이 있는 멘토');
  assert.equal((await a('request', req(B.me.id))).code, 409);
  const id = r.call.id;
  assert.equal((await b('loc', { x: 0, y: 0 })).code, 409, '수락 전 위치 거부');
  assert.equal((await c('accept', { id })).code, 409, '남의 콜 수락');
  assert.equal((await a('accept', { id })).code, 409, '멘티가 수락');
  assert.equal((await b('accept', { id })).call.status, 'accepted');

  const ac = new AbortController();
  const es = await fetch(base + 'api/events', { headers: { cookie: a.cookie() }, signal: ac.signal });
  const rd = es.body.getReader(); let buf = ''; const want = async s => { while (!buf.includes(s)) buf += Buffer.from((await rd.read()).value); };
  await want('event: state');
  assert.equal((await b('loc', { x: 10, y: -20, acc: 9 })).code, 200);
  await want('event: loc'); assert.match(buf, /"x":10,"y":-20/); ac.abort();
  assert.equal((await b('loc', { x: 900, y: 0 })).code, 400);
  assert.equal((await a('state')).call.loc.x, 10);
  assert.equal((await c('state')).call, null, '제3자는 콜과 위치를 못 봄');
  assert.ok(!JSON.stringify((await c('state')).people).includes('"x"'));
  assert.equal((await b('report', { id, what: '미분 개념', how: '예제로 설명' })).code, 409, '도착 전 기록 불가');
  const ar = await b('arrive', { id }); assert.equal(ar.call.status, 'arrived');
  assert.equal((await a('state')).call.loc, null, '도착하면 위치 삭제');
  assert.equal((await b('report', { id, what: '', how: '예제로 설명' })).code, 400);
  assert.equal((await a('rate', { id, stars: 5 })).code, 409);
  assert.equal((await b('report', { id, what: '미분 개념', how: '예제로 설명' })).call, null);
  assert.equal((await a('state')).call.status, 'reported');
  assert.equal((await b('rate', { id, stars: 5 })).code, 409, '멘토 셀프 채점');
  assert.equal((await a('rate', { id, stars: 6 })).code, 400);
  const d = await a('rate', { id, stars: 4, thanks: '고마워요' }); assert.equal(d.call, null);
  assert.equal((await a('rate', { id, stars: 5 })).code, 409, '중복 채점');
  const me = (await b('state')).me; assert.equal(me.points, 80); assert.equal(me.helps, 1); assert.equal(me.avg, 4);
  assert.equal(d.history[0].how, '예제로 설명');
});
test('운영자만 가입 코드를 보고 비밀번호를 초기화한다', async () => {
  const a = user(), c = user(); await a('login', { sid: '20315', pw: 'password1' }); await c('login', { sid: '10101', pw: 'password1' });
  assert.equal((await a('state')).me.code, 'abc'); assert.equal((await c('state')).me.code, undefined);
  assert.equal((await c('reset', { sid: '20315' })).code, 403);
  const { temp } = await a('reset', { sid: '10101' }); assert.match(temp, /^[a-f0-9]{10}$/);
  assert.equal((await c('state')).code, 401, '기존 로그인 해제');
  assert.equal((await c('login', { sid: '10101', pw: temp })).code, 200);
  assert.equal((await c('password', { pw: 'newpass12' })).code, 200);
  assert.equal((await user()('login', { sid: '10101', pw: 'newpass12' })).code, 200);
});
test('접속을 끊으면 스트림이 정리되고 다른 사람에게 상태가 전해진다', async () => {
  const a = user(); await a('login', { sid: '20315', pw: 'password1' });
  const ac = new AbortController(), es = await fetch(base + 'api/events', { headers: { cookie: a.cookie() }, signal: ac.signal });
  assert.match(es.headers.get('content-type'), /event-stream/); const rd = es.body.getReader(); await rd.read();
  const c = user(); await c('login', { sid: '10101', pw: 'newpass12' }); await c('available', { on: true });
  let buf = ''; while (!/박구경[^}]*"status":"on"/.test(buf)) buf += Buffer.from((await rd.read()).value); ac.abort();
  assert.equal((await a('state')).code, 200);
});
test('거절, 취소 후 다시 부르기', async () => {
  const a = user(), b = user(); await join(a, '20401', '가나'); const B = await join(b, '20402', '다라'); await b('available', { on: true });
  let c = (await a('request', req(B.me.id))).call; assert.equal((await b('decline', { id: c.id })).call, null);
  c = (await a('request', req(B.me.id))).call; await b('accept', { id: c.id }); assert.equal((await b('cancel', { id: c.id })).call, null);
  assert.equal((await a('state')).call, null);
  assert.equal((await a('request', req(B.me.id))).code, 200);
});
test('잘못된 경로와 요청 형식', async () => {
  assert.equal((await fetch(base + '..%2fserver.js')).status, 404);
  assert.equal((await fetch(base + 'api/login', { method: 'POST', body: '{}' })).status, 415);
  assert.equal((await user()('constructor', {})).code, 404);
});
