import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { host, probeKey, response, single, loginData } from './harness.mjs';

const official = 'https://api.copy202601.com';
const ok = results => ({ status: 200, body: JSON.stringify({ code: 200, message: '请求成功', results }) });

test('copy_manga_next metadata and index entry', t => {
    assert.equal(probeKey(t, single), 'copy_manga_next');
});

test('headers match the captured Android 3.1.1 request contract', t => {
    const h = host(t, single, { data: loginData(single) });
    const ctx = h.source.sessionContext();
    const headers = h.source.buildHeaders(ctx);
    const d = new Date(h.clock.now);
    const dt = d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0');

    assert.deepEqual(Object.keys(headers), [
        'user-agent', 'source', 'x-auth-signature', 'deviceinfo', 'webp', 'dt', 'authorization',
        'content-type', 'versioncode', 'platform', 'referer', 'x-auth-timestamp', 'accept',
        'accept-language', 'version', 'region', 'device', 'pseudoid', 'umstring',
    ]);
    assert.equal(headers['user-agent'], 'COPY/3.1.1');
    assert.equal(headers.source, 'copyApp');
    const expectedSig = createHmac('sha256', Buffer.from(ctx.tapString)).update('1700000000').digest('hex');
    assert.equal(headers['x-auth-signature'], expectedSig);
    assert.equal(ctx.tapString, '3af08590311032efe0660550a0563a53');
    assert.match(ctx.tapString, /^[0-9a-f]{32}$/);
    assert.equal(headers.webp, '1');
    assert.equal(headers.dt, dt);
    assert.equal(headers.authorization, 'Token main');
    assert.equal(headers['content-type'], 'application/x-www-form-urlencoded');
    assert.equal(headers.versioncode, '85');
    assert.equal(headers.platform, '3');
    assert.equal(headers.referer, 'com.copymanga.app-3.1.1');
    assert.equal(headers['x-auth-timestamp'], '1700000000');
    assert.equal(headers.accept, 'application/json');
    assert.equal(headers['accept-language'], '');
    assert.equal(headers.version, '3.1.1');
    assert.equal(headers.region, '1');
    assert.equal(headers.umstring, 'b4c89ca4104ea9a97750314d791520ac');
    assert.equal(headers['cache-time'], undefined);
    assert.equal(headers.tapString, undefined);
    assert.equal(headers.cookie, undefined);
});

test('signature matches a real captured official vector (tapString key, timestamp message)', t => {
    const tapString = '3af08590311032efe0660550a0563a53';
    const h = host(t, single, {
        data: { token: 'main', _deviceinfo: 'SM-S9210-e1q', _device: 'V417IR', _pseudoid: 'gkbvww2oFwEqgqY2', _tap_string: tapString },
        now: 1797428917000,
    });
    const headers = h.source.buildHeaders(h.source.sessionContext());
    assert.equal(headers['x-auth-timestamp'], '1797428917');
    assert.equal(headers['x-auth-signature'], '414a1f0022976f5aa342174683fefa961ac2656c3f6ef46c16fa9a1036f98dde');
    assert.equal(headers.dt, '2026.12.16');
    assert.equal(headers.deviceinfo, 'SM-S9210-e1q');
    assert.equal(headers.device, 'V417IR');
    assert.equal(headers.pseudoid, 'gkbvww2oFwEqgqY2');
});

test('anonymous requests omit authorization instead of sending an empty Token header', t => {
    const h = host(t, single, { data: {} });
    const headers = h.source.buildHeaders(h.source.sessionContext());
    assert.equal(headers.authorization, undefined);
    assert.equal(Object.hasOwn(headers, 'authorization'), false);
});

test('home request uses official host, query and no cache-time header', async t => {
    const home = {
        recComics: { list: [{ path_word: 'a', name: 'A', cover: 'c', author: [], theme: [] }] },
        hotComics: [], newComics: [], finishComics: { list: [] },
        rankDayComics: { list: [] }, rankWeekComics: { list: [] }, rankMonthComics: { list: [] },
    };
    const h = host(t, single, { data: loginData(single), mock: [response(home)] });
    const parts = await h.source.explore[0].load();
    assert.deepEqual(Object.keys(parts), ['推荐', '热门', '最新', '完结', '今日排行', '本周排行', '本月排行']);
    assert.equal(h.requests.length, 1);
    assert.equal(h.requests[0].method, 'GET');
    assert.equal(h.requests[0].url, official + '/api/v3/h5/homeIndex2?platform=3');
    assert.equal(h.requests[0].headers['cache-time'], undefined);
});

test('search request mirrors limit=18, q_type before q, platform=3', async t => {
    const page = {
        list: [{ path_word: 'onepoint', name: 'ONE POINT', cover: 'c', author: [], theme: [], datetime_updated: '2026-11-01' }],
        total: 92,
    };
    const h = host(t, single, { data: loginData(single), mock: [response(page)] });
    const res = await h.source.search.load('one', [''], 1);
    assert.equal(res.comics[0].id, 'onepoint');
    assert.equal(h.requests[0].url,
        official + '/api/v3/search/comic?limit=18&offset=0&q_type=&q=one&platform=3');
});

test('bookshelf list uses the captured collect/comics parameters', async t => {
    const page = {
        list: [{ comic: { path_word: 'a', name: 'A', cover: 'c', author: [], theme: [], datetime_updated: '2026-11-01' } }],
        total: 1,
    };
    const h = host(t, single, { data: loginData(single), mock: [response(page)] });
    const res = await h.source.favorites.loadComics(1);
    assert.equal(res.comics[0].id, 'a');
    assert.equal(h.requests[0].url,
        official + '/api/v3/member/collect/comics?limit=18&offset=0&free_type=1&ordering=-datetime_modifier&platform=3');
});

test('adding a favorite follows query3 -> comic2 -> collect/comic and the common form tail', async t => {
    const h = host(t, single, {
        data: loginData(single),
        mock: [
            response({ request_id: 'rid123' }),
            response({ comic: { uuid: 'uuid-1' } }),
            ok(null),
        ],
    });
    assert.equal(await h.source.favorites.addOrDelFavorite('pw1', null, true), 'ok');
    assert.equal(h.requests.length, 3);
    assert.equal(h.requests[0].method, 'GET');
    assert.equal(h.requests[0].url, 'https://marketing.aiacgn.com/api/v2/adopr/query3/?ident=200100001&channels=2001%2C2007%2C2004%2C2010&in_mainland=true&region=1&platform=3');
    assert.equal(h.requests[1].url, official + '/api/v3/comic2/pw1?in_mainland=true&request_id=rid123&platform=3');
    assert.equal(h.requests[2].method, 'POST');
    assert.equal(h.requests[2].url, official + '/api/v3/member/collect/comic?platform=3');

    const body = new URLSearchParams(h.requests[2].body);
    assert.deepEqual([...body.keys()], [
        'comic_id', 'is_collect', 'platform', 'authorization', 'version', 'source', 'region', 'webp',
        'userAgent', 'isGoogle', 'pseudoID', 'dt', 'tapString', 'umString', 'buildTime', 'versionCode',
        'androidId', 'referer', 'deviceInfo',
    ]);
    const ctx = h.source.sessionContext();
    assert.equal(body.get('comic_id'), 'uuid-1');
    assert.equal(body.get('is_collect'), '1');
    assert.equal(body.get('platform'), '3');
    assert.equal(body.get('authorization'), 'Token main');
    assert.equal(body.get('version'), '3.1.1');
    assert.equal(body.get('source'), 'copyApp');
    assert.equal(body.get('region'), '1');
    assert.equal(body.get('webp'), '1');
    assert.equal(body.get('userAgent'), 'COPY/3.1.1');
    assert.equal(body.get('isGoogle'), 'false');
    assert.equal(body.get('pseudoID'), ctx.pseudoid);
    assert.match(body.get('dt'), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.equal(body.get('tapString'), ctx.tapString);
    assert.match(body.get('tapString'), /^[0-9a-f]{32}$/);
    assert.equal(body.get('umString'), 'b4c89ca4104ea9a97750314d791520ac');
    assert.equal(body.get('buildTime'), '2025.05.22');
    assert.equal(body.get('versionCode'), '85');
    assert.equal(body.get('androidId'), ctx.device);
    assert.equal(body.get('referer'), 'com.copymanga.app-3.1.1');
    assert.equal(body.get('deviceInfo'), ctx.deviceinfo);
});

test('chapter2 read uses the mainland request_id and image headers match Dart', async t => {
    const h = host(t, single, {
        data: loginData(single),
        mock: [
            response({ request_id: 'rid123' }),
            ok({ chapter: { contents: [{ url: 'https://sb.mangafunb.fun/b/pw/abc/1.jpg.c1500x.webp' }] } }),
        ],
    });
    const ep = await h.source.comic.loadEp('pw', 'ep-uuid');
    assert.deepEqual(Array.from(ep.images), ['https://sb.mangafunb.fun/b/pw/abc/1.jpg.c1500x.webp']);
    assert.equal(h.requests[1].url, official + '/api/v3/comic/pw/chapter2/ep-uuid?in_mainland=true&request_id=rid123&platform=3');
    assert.equal(h.requests[1].headers['accept'], 'application/json');
    assert.deepEqual({ ...h.source.imageHeaders }, {
        'user-agent': 'Dart/3.1 (dart:io)',
        'referer': 'com.copymanga.app-3.1.1',
    });
});

test('login posts encoded password plus the official common form tail', async t => {
    const h = host(t, single, {
        data: {},
        mock: [{ status: 200, body: JSON.stringify({ code: 200, results: { token: 'tok-1', user_id: 'uid-1' } }) }],
    });
    assert.equal(await h.source.account.login('user', 'pass'), 'ok');
    assert.equal(h.requests.length, 1);
    assert.equal(h.requests[0].method, 'POST');
    assert.equal(h.requests[0].url, official + '/api/v3/login?platform=3');
    const body = new URLSearchParams(h.requests[0].body);
    const salt = body.get('salt');
    assert.equal(body.get('username'), 'user');
    assert.equal(body.get('password'), Buffer.from('pass-' + salt).toString('base64'));
    assert.equal(body.get('platform'), '3');
    assert.equal(body.get('authorization'), 'Token ');
    assert.equal(body.get('version'), '3.1.1');
    assert.equal(body.get('source'), 'copyApp');
    assert.equal(body.get('userAgent'), 'COPY/3.1.1');
    assert.equal(body.get('buildTime'), '2025.05.22');
    assert.equal(h.data.token, 'tok-1');
    assert.equal(h.data._user_id, 'uid-1');
});

test('chapter comments use /roasts with request_id and view=chapter', async t => {
    const h = host(t, single, {
        data: loginData(single),
        mock: [
            response({ request_id: 'rid123' }),
            response({ total: 0, list: [] }),
        ],
    });
    const res = await h.source.comic.loadChapterComments('pw', 'ep-uuid', 1, null);
    assert.equal(res.maxPage, 1);
    assert.equal(h.requests[1].url, official +
        '/api/v3/roasts?chapter_id=ep-uuid&limit=10&offset=0&request_id=rid123&view=chapter&platform=3');
});
