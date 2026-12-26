// Cloudflare 에서 실행하는 서버. 모든 요청을 하나의 Durable Object 가 맡아 데이터와 실시간 연결을 함께 갖는다.
import { DurableObject } from 'cloudflare:workers';
import { createApp } from './core.js';

export class School extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const q = (s, a) => ctx.storage.sql.exec(s, ...a);
    this.app = createApp({
      exec: s => { ctx.storage.sql.exec(s); },
      get: (s, ...a) => q(s, a).toArray()[0],
      all: (s, ...a) => q(s, a).toArray(),
      run: (s, ...a) => { q(s, a); return q('SELECT changes() changes, last_insert_rowid() lastInsertRowid', []).one(); },
    }, env);
  }
  fetch(req) { return this.app.handle(req, { ip: req.headers.get('cf-connecting-ip') || '', secure: new URL(req.url).protocol === 'https:' }); }
}
export default {
  fetch(req, env) {
    if (!new URL(req.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    return env.SCHOOL.get(env.SCHOOL.idFromName('daeshin'), { locationHint: 'apac' }).fetch(req);
  },
};
