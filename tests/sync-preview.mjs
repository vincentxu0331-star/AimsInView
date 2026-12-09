import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const port = Number(process.env.SYNC_PREVIEW_PORT ?? 4180);
const address = `http://127.0.0.1:${port}`;
const build = process.env.SYNC_PREVIEW_BUILD_DIR ?? 'test-results/sync-preview-dist';
const owner = 'f2804e2a-be69-49e2-93f9-b6ab9ddf8d6b';
const email = 'preview@example.test';
const password = 'Preview-demo-only';
const pg = new PGlite();
await readFile(`${build}/index.html`);
await pg.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable
    as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
  grant usage on schema auth to authenticated, anon;
  insert into auth.users values ('${owner}');
`);
await pg.exec(await readFile('supabase/migrations/202612060001_personal_sync.sql', 'utf8'));
await pg.exec(await readFile('supabase/migrations/202612060002_content_sync.sql', 'utf8'));
await pg.exec(await readFile('supabase/migrations/202612060003_incremental_sync.sql', 'utf8'));
if (process.env.SYNC_PREVIEW_DELTA === '1') {
  const count = Number(process.env.SYNC_PREVIEW_SEED_RECORDS ?? 0);
  if (![0, 10_000, 50_000].includes(count)) throw new Error('Unexpected benchmark fixture size');
  if (count) {
    const now = new Date();
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/London', dateStyle: 'short' }).format(now);
    const createdAt = now.toISOString();
    const tasks = Array.from({ length: count }, (_, index) => ({ id: 'synthetic-' + String(index).padStart(5, '0'),
      title: index === 0 ? '增量流量验收' : '合成任务 ' + index, description: '', notes: '', categoryId: 'uncategorized',
      priority: 'medium', startDate: index === 0 ? today : '2020-01-01', repeat: { kind: 'once' }, archived: false,
      createdAt, updatedAt: createdAt }));
    const records = tasks.map(({ id, startDate: date, repeat: _repeat, archived: _archived, ...fields }, index) => ({
      ...fields, id: id + '@' + date, date, taskId: id, categoryName: '未分类', categoryEnglishName: 'Uncategorized',
      categoryColor: '#737373', status: 'pending', order: index }));
    const snapshot = { categories: [], tasks, records, days: [{ id: today, createdAt, updatedAt: createdAt }], deferrals: [], templates: [],
      contentV2: { quickNotes: [], countdowns: [], preferences: { language: 'zh', theme: 'system', accent: '#6253D8', home: 'dashboard',
        zone: 'Europe/London', weekStartsOn: 1, animation: true, sound: false, completedLast: true } } };
    const serialized = JSON.stringify(snapshot);
    await pg.query('insert into public.personal_growth_sync values ($1,1,$2)', [owner, serialized]);
    console.log(`Seeded ${count} synthetic task records with ${Buffer.byteLength(serialized)} legacy snapshot bytes`);
  }
  await pg.query('select public.activate_personal_growth_delta($1,$2)', [owner, count ? 1 : 0]);
}
await pg.exec('set role authenticated');
await pg.query("select set_config('request.jwt.claim.sub', $1, false)", [owner]);

const user = { id: owner, aud: 'authenticated', role: 'authenticated', email,
  app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, created_at: new Date().toISOString() };
const base64 = (data) => Buffer.from(JSON.stringify(data)).toString('base64url');
const expiresIn = 90 * 86400;
const access = `${base64({ alg: 'HS256', typ: 'JWT' })}.${base64({ sub: owner, exp: Math.floor(Date.now() / 1000) + expiresIn })}.mock`;
const refresh = 'preview-local-refresh';
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

async function readBody(request) {
  const chunks = [];
  for await (const part of request) chunks.push(part);
  return JSON.parse(Buffer.concat(chunks).toString() || '{}');
}

const server = createServer(async (request, response) => {
  function json(status, data) {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(data));
  }
  if (request.headers.host !== `127.0.0.1:${port}`) return json(403, { message: 'Loopback preview only' });
  const url = new URL(request.url, address);
  const { pathname } = url;
  try {
    if (pathname === '/auth/v1/token' && request.method === 'POST') {
      const body = await readBody(request);
      if (!((body.email === email && body.password === password) || body.refresh_token === refresh)) {
        return json(400, { error_code: 'invalid_credentials', message: 'Use the synthetic preview account' });
      }
      return json(200, { access_token: access, refresh_token: refresh, token_type: 'bearer', expires_in: expiresIn, user });
    }
    if (pathname.startsWith('/auth/v1/') || pathname.startsWith('/rest/v1/')) {
      if (request.headers.authorization !== `Bearer ${access}`) return json(401, { message: 'Preview authentication required' });
      if (pathname === '/auth/v1/user') return json(200, user);
      if (pathname === '/auth/v1/logout') { response.writeHead(204).end(); return; }
      if (pathname === '/rest/v1/personal_growth_sync' && request.method === 'GET') {
        const columns = url.searchParams.get('select') === 'revision' ? 'revision' : 'revision,snapshot';
        return json(200, (await pg.query(`select ${columns} from public.personal_growth_sync`)).rows);
      }
      if (request.method === 'POST' && ['/rest/v1/rpc/save_personal_growth_sync', '/rest/v1/rpc/save_personal_growth_sync_v2'].includes(pathname)) {
        const { expected_owner, expected_revision, next_snapshot } = await readBody(request);
        const fn = pathname.endsWith('_v2') ? 'save_personal_growth_sync_v2' : 'save_personal_growth_sync';
        const { rows } = await pg.query(`select public.${fn}($1, $2, $3) as revision`, [expected_owner, expected_revision, JSON.stringify(next_snapshot)]);
        return json(200, rows[0].revision);
      }
      if (request.method === 'POST' && pathname === '/rest/v1/rpc/pull_personal_growth_delta') {
        const { expected_owner, since_revision, through_revision, after_event } = await readBody(request);
        const { rows } = await pg.query('select public.pull_personal_growth_delta($1,$2,$3,$4) as result',
          [expected_owner, since_revision, through_revision, after_event]);
        return json(200, rows[0].result);
      }
      if (request.method === 'POST' && pathname === '/rest/v1/rpc/push_personal_growth_delta') {
        const { expected_owner, expected_revision, request_key, page_index, page_total, entries } = await readBody(request);
        const { rows } = await pg.query('select public.push_personal_growth_delta($1,$2,$3,$4,$5,$6) as result',
          [expected_owner, expected_revision, request_key, page_index, page_total, JSON.stringify(entries)]);
        return json(200, rows[0].result);
      }
      return json(404, { message: 'Unknown preview endpoint' });
    }
    const file = pathname === '/' ? '/index.html' : pathname;
    if (request.method !== 'GET' || !/^\/(assets\/)?[\w.-]+$/.test(file) || !mime[extname(file)]) {
      return json(404, { message: 'Unknown preview asset' });
    }
    const contents = await readFile(`${build}${file}`);
    response.writeHead(200, { 'Content-Type': mime[extname(file)], 'Cache-Control': 'no-store' });
    response.end(contents);
  } catch (error) {
    json(error.code === 'ENOENT' ? 404 : error.code === '42501' ? 403 : 400, { code: error.code, message: 'Preview request failed' });
  }
});
server.listen(port, '127.0.0.1', () => console.log(`Isolated sync preview at ${address}/ · ${email}`));
