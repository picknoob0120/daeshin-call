// Node 에서 실행하는 서버. 외부 패키지 없이 Node 기본 모듈만 사용한다.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { DatabaseSync } = require('node:sqlite');
const { createApp } = require('./core.js');

const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');

fs.mkdirSync(DATA, { recursive: true });
const sqlite = new DatabaseSync(path.join(DATA, 'daeshin.db'));
sqlite.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
const cache = {}, sql = s => cache[s] ||= sqlite.prepare(s);
const app = createApp({
  exec: s => sqlite.exec(s),
  get: (s, ...a) => sql(s).get(...a),
  all: (s, ...a) => sql(s).all(...a),
  run: (s, ...a) => sql(s).run(...a),
}, process.env);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
// 보안 헤더는 Cloudflare 와 같은 파일(public/_headers)에서 읽는다
const HEAD = Object.fromEntries(fs.readFileSync(path.join(PUB, '_headers'), 'utf8').split('\n').filter(l => /^  \S+: /.test(l)).map(l => { const i = l.indexOf(': '); return [l.slice(2, i), l.slice(i + 2)]; }));

function file(res, url) {
  let p; try { p = path.normalize(path.join(PUB, decodeURIComponent(url === '/' ? '/index.html' : url))); } catch { p = ''; }
  const type = MIME[path.extname(p)];
  if (!type || !p.startsWith(PUB + path.sep) || !fs.existsSync(p) || !fs.statSync(p).isFile()) { res.writeHead(404, HEAD); return res.end('not found'); }
  res.writeHead(200, { ...HEAD, 'Content-Type': type, 'Cache-Control': /woff2|webp/.test(type) ? 'public, max-age=604800' : 'no-cache' });
  fs.createReadStream(p).pipe(res);
}
async function read(req) {
  const parts = []; let n = 0;
  for await (const p of req) { n += p.length; if (n <= 3e4) parts.push(p); }
  return Buffer.concat(parts);
}
const server = http.createServer(async (req, res) => {
  try {
    const url = req.url.split('?')[0];
    if (!url.startsWith('/api/')) return file(res, url);
    const { cookie = '', 'content-type': type = '', 'content-length': len = '0' } = req.headers;
    const r = await app.handle(new Request('http://localhost' + url, {
      method: req.method, headers: { cookie, 'content-type': type, 'content-length': len },
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : await read(req),
    }), { ip: req.socket.remoteAddress, secure: req.headers['x-forwarded-proto'] === 'https' });
    res.writeHead(r.status, Object.fromEntries(r.headers));
    const out = Readable.fromWeb(r.body);
    out.on('error', () => res.destroy()); res.on('close', () => out.destroy());
    out.pipe(res);
  } catch (e) { console.error(e); if (!res.headersSent) res.writeHead(500); res.end(); }
});

if (process.argv[2] === 'reset') {
  // 비밀번호 초기화: npm start -- reset 20315
  app.resetPassword(process.argv[3] || '').then(pw => console.log(`임시 비밀번호: ${pw}`), e => console.log(e.message));
} else server.listen(PORT, () => {
  console.log(`대신콜 실행 중: http://localhost:${server.address().port}`);
  console.log(app.joinCode() ? `가입 코드: ${app.joinCode()}` : '맨 처음 가입하는 사람이 가입 코드를 정하고 운영자가 됩니다.');
});
