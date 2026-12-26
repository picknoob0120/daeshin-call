// 대신콜 서버. 외부 패키지 없이 Node 기본 모듈만 사용한다.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const POINTS_PER_STAR = 20;
const REQUEST_TTL = 5 * 60e3;   // 응답 없는 콜은 5분 뒤 만료
const SESSION_TTL = 30 * 864e5;
const CAMPUS_R = 430;           // 이 반경(m) 밖의 위치는 받지 않는다

fs.mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'daeshin.db'));
db.exec(`
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, sid TEXT UNIQUE NOT NULL, name TEXT NOT NULL, pw TEXT NOT NULL,
  subjects TEXT NOT NULL DEFAULT '[]', intro TEXT NOT NULL DEFAULT '',
  available INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS calls(
  id INTEGER PRIMARY KEY, mentee INTEGER NOT NULL REFERENCES users(id), mentor INTEGER NOT NULL REFERENCES users(id),
  subject TEXT NOT NULL, note TEXT NOT NULL, place TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL,
  status TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL, arrived INTEGER,
  what TEXT, how TEXT, stars INTEGER, thanks TEXT);
CREATE INDEX IF NOT EXISTS calls_mentee ON calls(mentee,status);
CREATE INDEX IF NOT EXISTS calls_mentor ON calls(mentor,status);
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);
`);
const q = {};
const sql = s => q[s] ||= db.prepare(s);
const get = (s, ...a) => sql(s).get(...a);
const all = (s, ...a) => sql(s).all(...a);
const run = (s, ...a) => sql(s).run(...a);

// ---------- 비밀번호, 가입 코드 ----------
const scrypt = (pw, salt) => new Promise((ok, no) => crypto.scrypt(pw, salt, 32, (e, k) => e ? no(e) : ok(k)));
async function hash(pw) { const s = crypto.randomBytes(16); return s.toString('hex') + ':' + (await scrypt(pw, s)).toString('hex'); }
async function verify(pw, stored) {
  const [s, h] = stored.split(':');
  return crypto.timingSafeEqual(await scrypt(pw, Buffer.from(s, 'hex')), Buffer.from(h, 'hex'));
}
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const same = (a, b) => crypto.timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));

function joinCode() {
  if (process.env.JOIN_CODE) return process.env.JOIN_CODE;
  let r = get(`SELECT v FROM meta WHERE k='join'`);
  if (!r) { r = { v: crypto.randomBytes(4).toString('hex') }; run(`INSERT INTO meta VALUES('join',?)`, r.v); }
  return r.v;
}

// ---------- 입력 검사 ----------
class Bad extends Error { constructor(msg, code = 400) { super(msg); this.code = code; } }
const SUBJECTS = ['국어', '수학', '영어', '과학', '사회', '한국사', '정보', '수행평가', '진로·입시', '기타'];
function text(v, label, min, max) {
  v = typeof v === 'string' ? v.trim() : '';
  if (v.length < min) throw new Bad(min > 1 ? `${label}: ${min}자 이상 써 주세요.` : `${label}: 입력이 비어 있어요.`);
  if (v.length > max) throw new Bad(`${label}: ${max}자까지 쓸 수 있어요.`);
  return v;
}
function subjects(v) {
  return Array.isArray(v) ? [...new Set(v.filter(s => SUBJECTS.includes(s)))] : [];
}
function point(b) {
  const { x, y } = b;
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Bad('위치 값이 올바르지 않아요.');
  if (Math.hypot(x, y) > CAMPUS_R) throw new Bad('학교 근처에서만 위치를 쓸 수 있어요.');
  return [x, y];
}

// ---------- 상태 ----------
const MENTOR_BUSY = `('requested','accepted','arrived')`;
const MENTEE_BUSY = `('requested','accepted','arrived','reported')`;
const locs = new Map();     // callId -> {x,y,acc,t}. 메모리에만 두고, 이동이 끝나면 지운다.
const streams = new Map();  // userId -> Set(res)

// 화면을 닫은 멘토가 '가능'으로 남지 않게, 접속이 끊긴 지 1분이 지나면 쉬는 중으로 본다.
const seen = new Map();     // userId -> 마지막 접속 시각
const alive = id => streams.has(id) || Date.now() - (seen.get(id) || 0) < 60e3;

const klass = sid => `${sid[0]}학년 ${+sid.slice(1, 3)}반`;
const activeCall = uid => get(
  `SELECT * FROM calls WHERE (mentee=? AND status IN ${MENTEE_BUSY}) OR (mentor=? AND status IN ${MENTOR_BUSY}) ORDER BY id DESC LIMIT 1`, uid, uid);

function directory() {
  const busy = new Set(all(`SELECT mentor u FROM calls WHERE status IN ${MENTOR_BUSY} UNION SELECT mentee FROM calls WHERE status IN ${MENTEE_BUSY}`).map(r => r.u));
  return all(`SELECT u.id,u.sid,u.name,u.subjects,u.intro,u.available,COUNT(c.id) helps,COALESCE(SUM(c.stars),0) stars
              FROM users u LEFT JOIN calls c ON c.mentor=u.id AND c.status='done' GROUP BY u.id`).map(u => ({
    id: u.id, name: u.name, klass: klass(u.sid), subjects: JSON.parse(u.subjects), intro: u.intro,
    status: !u.available || !alive(u.id) ? 'off' : busy.has(u.id) ? 'busy' : 'on',
    helps: u.helps, avg: u.helps ? Math.round(u.stars / u.helps * 10) / 10 : 0, points: u.stars * POINTS_PER_STAR,
  }));
}
function snapshot(uid, dir = directory()) {
  const by = new Map(dir.map(u => [u.id, u]));
  const view = c => {
    const role = c.mentor === uid ? 'mentor' : 'mentee';
    const o = by.get(role === 'mentor' ? c.mentee : c.mentor);
    return {
      id: c.id, role, other: { id: o.id, name: o.name, klass: o.klass }, subject: c.subject, note: c.note, place: c.place, x: c.x, y: c.y,
      status: c.status, created: c.created, updated: c.updated, what: c.what, how: c.how, stars: c.stars, thanks: c.thanks,
    };
  };
  const c = activeCall(uid);
  const u = get('SELECT sid,available FROM users WHERE id=?', uid);
  return {
    me: { ...by.get(uid), sid: u.sid, available: !!u.available },
    people: dir,
    call: c ? { ...view(c), loc: c.status === 'accepted' ? locs.get(c.id) || null : null } : null,
    history: all(`SELECT * FROM calls WHERE (mentee=? OR mentor=?) AND status IN ('reported','done') ORDER BY id DESC LIMIT 50`, uid, uid).map(view),
  };
}
function push(uid, event, data) {
  for (const res of streams.get(uid) || []) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
let timer;
function changed() {
  timer ||= setTimeout(() => {
    timer = null;
    const dir = directory();
    for (const uid of streams.keys()) if (dir.some(u => u.id === uid)) push(uid, 'state', snapshot(uid, dir));
  }, 80);
}
function expire() {
  const r = run(`UPDATE calls SET status='expired',updated=? WHERE status='requested' AND created<?`, Date.now(), Date.now() - REQUEST_TTL);
  if (r.changes) changed();
}
setInterval(() => { expire(); run('DELETE FROM sessions WHERE expires<?', Date.now()); }, 20e3).unref();
setInterval(() => { for (const s of streams.values()) for (const r of s) r.write(': ping\n\n'); }, 25e3).unref();

// ---------- 로그인 시도 제한 ----------
const tries = new Map();
function throttle(key, max = 8, win = 10 * 60e3) {
  const now = Date.now(), t = (tries.get(key) || []).filter(x => now - x < win);
  if (t.length >= max) throw new Bad('시도가 너무 많아요. 10분 뒤에 다시 해 주세요.', 429);
  t.push(now); tries.set(key, t);
  if (tries.size > 5000) tries.clear();
}

// ---------- API ----------
function move(uid, id, role, from, to, extra = '', ...args) {
  if (!Number.isInteger(id)) throw new Bad('잘못된 요청이에요.');
  const r = run(`UPDATE calls SET status=?,updated=?${extra} WHERE id=? AND ${role}=? AND status IN (${from.map(s => `'${s}'`)})`, to, Date.now(), ...args, id, uid);
  if (!r.changes) throw new Bad('이미 상태가 바뀐 콜이에요.', 409);
  locs.delete(id);
  changed();
}
const open = {
  async signup(b, ctx) {
    throttle('join:' + ctx.ip, 60);
    if (!same(String(b.code || '').trim(), joinCode())) throw new Bad('가입 코드가 맞지 않아요. 운영자에게 확인해 주세요.', 403);
    const sid = String(b.sid || '').trim();
    if (!/^[1-3](0[1-9]|[12]\d)(0[1-9]|[1-4]\d)$/.test(sid)) throw new Bad('학번은 5자리로 써 주세요. 예: 2학년 3반 15번은 20315');
    const name = text(b.name, '이름', 2, 12);
    if (typeof b.pw !== 'string' || b.pw.length < 8 || b.pw.length > 100) throw new Bad('비밀번호는 8자 이상이어야 해요.');
    if (b.agree !== true) throw new Bad('위치 공유 안내에 동의해야 가입할 수 있어요.');
    const pw = await hash(b.pw);
    if (get('SELECT 1 FROM users WHERE sid=?', sid)) throw new Bad('이미 가입한 학번이에요.', 409);
    const r = run('INSERT INTO users(sid,name,pw,subjects,intro,created) VALUES(?,?,?,?,?,?)', sid, name, pw,
      JSON.stringify(subjects(b.subjects)), '', Date.now());
    ctx.login(Number(r.lastInsertRowid)); changed();
  },
  async login(b, ctx) {
    const sid = String(b.sid || '').trim();
    throttle(ctx.ip + sid);
    const u = get('SELECT id,pw FROM users WHERE sid=?', sid);
    if (!u || !await verify(String(b.pw || ''), u.pw)) throw new Bad('학번이나 비밀번호가 맞지 않아요.', 401);
    tries.delete(ctx.ip + sid);
    ctx.login(u.id);
  },
};
const authed = {
  logout(b, uid, ctx) { ctx.logout(); },
  profile(b, uid) {
    run('UPDATE users SET subjects=?,intro=? WHERE id=?', JSON.stringify(subjects(b.subjects)), text(b.intro ?? '', '한 줄 소개', 0, 60), uid);
    changed();
  },
  available(b, uid) { run('UPDATE users SET available=? WHERE id=?', b.on ? 1 : 0, uid); changed(); },
  request(b, uid) {
    expire();
    const mentor = Number(b.mentor), [x, y] = point(b);
    if (mentor === uid) throw new Bad('나 자신은 부를 수 없어요.');
    if (!SUBJECTS.includes(b.subject)) throw new Bad('과목을 골라 주세요.');
    const place = text(b.place, '교실', 1, 40), note = text(b.note, '도움 내용', 2, 200);
    if (activeCall(uid)) throw new Bad('진행 중인 콜을 먼저 마쳐 주세요.', 409);
    const m = get('SELECT available FROM users WHERE id=?', mentor);
    if (!m) throw new Bad('멘토를 찾을 수 없어요.', 404);
    if (!m.available || !alive(mentor) || activeCall(mentor)) throw new Bad('이 멘토는 지금 콜을 받을 수 없어요.', 409);
    const t = Date.now();
    run(`INSERT INTO calls(mentee,mentor,subject,note,place,x,y,status,created,updated) VALUES(?,?,?,?,?,?,?,'requested',?,?)`, uid, mentor, b.subject, note, place, x, y, t, t);
    changed();
  },
  accept(b, uid) { expire(); move(uid, b.id, 'mentor', ['requested'], 'accepted'); },
  decline(b, uid) { move(uid, b.id, 'mentor', ['requested'], 'declined'); },
  cancel(b, uid) {
    const c = get('SELECT mentor FROM calls WHERE id=?', b.id ?? 0);
    move(uid, b.id, c?.mentor === uid ? 'mentor' : 'mentee', ['requested', 'accepted', 'arrived'], 'cancelled');
  },
  loc(b, uid) {
    const [x, y] = point(b);
    const c = get(`SELECT id,mentee FROM calls WHERE mentor=? AND status='accepted'`, uid);
    if (!c) throw new Bad('이동 중인 콜이 없어요.', 409);
    const l = { x, y, acc: Number.isFinite(b.acc) ? Math.min(Math.max(b.acc, 0), 500) : 0, t: Date.now() };
    locs.set(c.id, l);
    push(c.mentee, 'loc', { id: c.id, ...l });
  },
  arrive(b, uid) { move(uid, b.id, 'mentor', ['accepted'], 'arrived', ',arrived=?', Date.now()); },
  report(b, uid) {
    const what = text(b.what, '무엇을 도왔나요', 5, 300), how = text(b.how, '어떻게 도왔나요', 5, 600);
    move(uid, b.id, 'mentor', ['arrived'], 'reported', ',what=?,how=?', what, how);
  },
  rate(b, uid) {
    if (!Number.isInteger(b.stars) || b.stars < 1 || b.stars > 5) throw new Bad('별점을 골라 주세요.');
    move(uid, b.id, 'mentee', ['reported'], 'done', ',stars=?,thanks=?', b.stars, text(b.thanks ?? '', '한마디', 0, 100));
  },
};

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const HEAD = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'geolocation=(self)',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
};
const cookieOf = req => /(?:^|; )dsc=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
function userOf(req) {
  const t = cookieOf(req);
  return t ? get('SELECT user FROM sessions WHERE token=? AND expires>?', sha(t), Date.now())?.user : undefined;
}
async function body(req) {
  if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new Bad('잘못된 요청이에요.', 415);
  const parts = []; let n = 0;
  for await (const p of req) { n += p.length; if (n > 2e4) throw new Bad('요청이 너무 커요.', 413); parts.push(p); }
  let v; try { v = JSON.parse(Buffer.concat(parts).toString() || '{}'); } catch { throw new Bad('잘못된 요청이에요.'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Bad('잘못된 요청이에요.');
  if ('id' in v && !Number.isInteger(v.id)) throw new Bad('잘못된 요청이에요.');
  return v;
}
function file(req, res, url) {
  let p; try { p = path.normalize(path.join(PUB, decodeURIComponent(url === '/' ? '/index.html' : url))); } catch { p = ''; }
  if (!p.startsWith(PUB + path.sep) || !fs.existsSync(p) || !fs.statSync(p).isFile()) { res.writeHead(404, HEAD); return res.end('not found'); }
  const ext = path.extname(p);
  res.writeHead(200, { ...HEAD, 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ['.woff2', '.webp'].includes(ext) ? 'public, max-age=604800' : 'no-cache' });
  fs.createReadStream(p).pipe(res);
}
const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  const json = (code, v) => { res.writeHead(code, { ...HEAD, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(v)); };
  try {
    if (!url.startsWith('/api/')) return file(req, res, url);
    const name = url.slice(5), secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    const setCookie = (v, age) => res.setHeader('Set-Cookie', `dsc=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure}`);
    if (req.method === 'GET') {
      const uid = userOf(req);
      if (!uid) return json(401, { error: '로그인이 필요해요.' });
      if (name === 'state') return json(200, snapshot(uid));
      if (name === 'events') {
        res.writeHead(200, { ...HEAD, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
        if (!streams.has(uid)) streams.set(uid, new Set());
        streams.get(uid).add(res); changed();
        res.on('close', () => { const s = streams.get(uid); s?.delete(res); if (!s?.size) { streams.delete(uid); seen.set(uid, Date.now()); setTimeout(changed, 61e3).unref(); } });
        return push(uid, 'state', snapshot(uid));
      }
      return json(404, { error: '없는 주소예요.' });
    }
    if (req.method !== 'POST') return json(405, { error: '잘못된 요청이에요.' });
    const b = await body(req);
    let uid = userOf(req);
    const ctx = {
      ip: req.socket.remoteAddress,
      login(id) {
        const t = crypto.randomBytes(32).toString('hex');
        run('INSERT INTO sessions VALUES(?,?,?)', sha(t), id, Date.now() + SESSION_TTL);
        setCookie(t, SESSION_TTL / 1000); uid = id;
      },
      logout() {
        run('DELETE FROM sessions WHERE token=?', sha(cookieOf(req))); setCookie('', 0);
        for (const r of streams.get(uid) || []) r.end();
        uid = null;
      },
    };
    if (Object.hasOwn(open, name)) await open[name](b, ctx);
    else if (Object.hasOwn(authed, name)) {
      if (!uid) return json(401, { error: '로그인이 필요해요.' });
      seen.set(uid, Date.now());
      authed[name](b, uid, ctx);
      if (name === 'loc') return json(200, {});
    } else return json(404, { error: '없는 주소예요.' });
    json(200, uid ? snapshot(uid) : {});
  } catch (e) {
    if (!(e instanceof Bad)) console.error(e);
    if (!res.headersSent) json(e instanceof Bad ? e.code : 500, { error: e instanceof Bad ? e.message : '서버에 문제가 생겼어요. 잠시 뒤 다시 해 주세요.' });
  }
});

if (process.argv[2] === 'reset') {
  // 비밀번호 초기화: npm start -- reset 20315
  const pw = crypto.randomBytes(5).toString('hex');
  hash(pw).then(h => {
    const u = get('SELECT id FROM users WHERE sid=?', process.argv[3] || '');
    if (!u) return console.log('그 학번으로 가입한 사람이 없어요.');
    run('UPDATE users SET pw=? WHERE id=?', h, u.id); run('DELETE FROM sessions WHERE user=?', u.id);
    console.log(`임시 비밀번호: ${pw}`);
  });
} else server.listen(PORT, () => {
  console.log(`대신콜 실행 중: http://localhost:${server.address().port}`);
  console.log(`가입 코드: ${joinCode()}`);
});
