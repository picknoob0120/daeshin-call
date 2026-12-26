// 화면 확인용: 브라우저 두 개(멘티 폰, 멘토 폰)로 전체 흐름을 실행한다. node test/shots.js <저장 폴더>
const { chromium } = require('playwright'), { spawn } = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
(async () => {
  const p = spawn(process.execPath, [path.join(__dirname, '../server.js')], { env: { ...process.env, PORT: 4177, DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'dsc-')), JOIN_CODE: 'abc' } });
  p.stderr.on('data', d => /Warning|trace-warn/.test(d) || console.log('SERVER', String(d)));
  await new Promise(r => p.stdout.once('data', r));
  const b = await chromium.launch(), at = (x, y) => ({ latitude: 36.3097 - y / 110950, longitude: 127.3803 + x / 89706, accuracy: 12 });
  const mk = async (w, h, g) => { const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: w < 500, permissions: ['geolocation'], geolocation: g, locale: 'ko-KR' }); const pg = await c.newPage(); pg.on('pageerror', e => console.log('PAGEERR', e.message)); pg.on('console', m => m.type() === 'error' && console.log('CONSOLE', m.text())); await pg.goto('http://localhost:4177'); pg.setDefaultTimeout(6000); return pg; };
  const join = async (pg, sid, name, subs) => { await pg.click('[data-act=mode]'); await pg.fill('#sid', sid); await pg.fill('#name', name); await pg.fill('#pw', 'password1'); await pg.fill('#code', 'abc'); for (const s of subs) await pg.check(`[name=subjects][value=${s}]`); await pg.check('#agree'); await pg.click('[type=submit]'); await pg.waitForSelector('#panel h1'); };
  const wide = async pg => { const o = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (o > 0) console.log('OVERFLOW', o); };
  const shot = async (pg, n) => { await pg.waitForTimeout(800); await wide(pg); await pg.screenshot({ path: `${out}/${n}.png` }); };
  try {
    const a = await mk(390, 844, at(60, 60)), m = await mk(390, 844, at(-119, -80)), d = await mk(1280, 800, at(-20, 80));
    await Promise.all([shot(a, '01-login'), shot(d, '02-login-wide')]);
    await a.click('[data-act=mode]'); await a.screenshot({ path: `${out}/03-join.png`, fullPage: true }); await a.click('[data-act=mode]');
    await Promise.all([join(a, '20315', '김하늘', []), join(m, '30102', '이도윤', ['수학', '과학']), join(d, '20708', '박서진', ['영어'])]);
    await Promise.all([m.click('.switch'), d.click('.switch')]);
    await a.waitForSelector('.row.on >> nth=1'); await Promise.all([shot(a, '04-list'), shot(d, '05-wide')]);
    await a.click('.row:has-text("이도윤")'); await a.fill('#note', '접선의 방정식 문제가 안 풀려요'); await a.check('[name=f][value="3"]');
    await a.evaluate(() => document.querySelector('#view').scrollTop = 0); await shot(a, '06-form'); await a.click('.go');
    await m.waitForSelector('[data-act=accept]'); await Promise.all([shot(a, '07-wait'), shot(m, '08-incoming')]);
    await m.click('[data-act=accept]'); await a.waitForSelector('.pin.mentor', { state: 'attached' }); await a.waitForTimeout(4000); await shot(a, '09-coming-far');
    await m.context().setGeolocation(at(-20, -10)); await a.waitForTimeout(3500); console.log('ETA', await a.textContent('#eta'), await a.textContent('#etaSub')); await Promise.all([shot(a, '10-coming'), shot(m, '11-mentor-moving')]);
    await m.touchscreen.tap(200, 200); await m.waitForSelector('[data-act=auto]');
    await m.click('[data-act=arrive]'); await a.waitForSelector('text=함께하는 중'); if (await a.$('.pin.mentor')) console.log('FAIL mentor pin still visible');
    await m.click('[data-act=report]'); await m.fill('#what', '접선의 방정식을 세우는 순서'); await m.fill('#how', '그래프를 같이 그려 보고 비슷한 문제 두 개를 직접 풀게 했어요.'); await shot(m, '12-report'); await m.click('[type=submit]');
    await a.waitForSelector('.rate'); await a.click('label[for=s5]'); await a.fill('#thanks', '덕분에 이해됐어요!'); await shot(a, '13-rate'); await a.click('[type=submit]');
    await a.waitForSelector('article'); await shot(a, '14-log'); await m.waitForSelector('.got'); await a.click('[data-id=rank]'); await a.waitForSelector('.rank'); await d.click('[data-id=rank]'); await Promise.all([shot(d, '15-rank-wide'), m.click('#nav [data-id=me]').then(() => shot(m, '16-me'))]);
    await m.click('[data-act=logout]'); await m.waitForSelector('#sid'); console.log('DONE');
  } catch (e) { console.log('FAIL', e.message); } finally { await b.close(); p.kill(); }
})();
