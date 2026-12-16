import test from 'node:test';
import assert from 'node:assert/strict';
import { boundSlot, host, multi, response } from './harness.mjs';
import { book, info } from './fixtures.mjs';

const data = { account_token_0: 'main', ...boundSlot(1, 'other', 'sub') };
const settings = { sub_accounts: JSON.stringify([{ name: '附号', username: 'other' }]) };
const range = (start, length) => Array.from({ length }, (_, i) => String(start + i));
const row = (id, date = '2026-01-01') => ({ comic: { ...book, path_word: id, uuid: id, datetime_updated: date } });
const rows = ids => ids.map(id => row(id));
const ids = result => Array.from(result.comics, card => card.id);
const read = (source, page) => source.favorites.loadComics(page, '-1');
function pageOf(list, request) {
    const params = new URL(request.url).searchParams;
    const offset = Number(params.get('offset'));
    return response({ list: list.slice(offset, offset + 30), total: list.length });
}

test('全部按更新时间归并，跨号和跨页重复先去重，时间并列按槽位与原序', async t => {
    const main = rows([...range(1, 30), '30', '31', '32']);
    const sub = [row('new', '2026-02-01'), ...rows(['1', '2', '32', ...range(33, 29)])];
    const { source, requests } = host(t, multi, { data,
        settings: { ...settings, favorites_ordering: '-datetime_browse' },
        mock: req => pageOf(req.headers.authorization === 'Token main' ? main : sub, req),
    });
    const a = await read(source, 1);
    assert.deepEqual(ids(a), ['new', ...range(1, 29)]);
    assert.equal(a.maxPage, 2);
    assert.equal(requests.length, 2);
    const b = await read(source, 2);
    assert.deepEqual(ids(b), range(30, 30));
    assert.equal(b.maxPage, 3);
    const c = await read(source, 3);
    assert.deepEqual(ids(c), ['60', '61']);
    assert.equal(c.maxPage, 3);
    assert.equal(requests.length, 4);
    assert.ok(requests.every(r => r.url.includes('limit=30') && r.url.endsWith('ordering=-datetime_updated')));
});

test('首屏不过量拉取，跳页、并发同页、回读和刷新都稳定', async t => {
    const list = rows(range(1, 185));
    const { source, requests } = host(t, multi, { data: { account_token_0: 'main' }, mock: req => pageOf(list, req) });
    const [first, twin] = await Promise.all([read(source, 1), read(source, 1)]);
    assert.deepEqual(ids(first), range(1, 30));
    assert.deepEqual(first, twin);
    assert.equal(first.maxPage, 2);
    assert.equal(requests.length, 2);
    const [a, b, c] = await Promise.all([read(source, 4), read(source, 4), read(source, 2)]);
    assert.deepEqual(ids(a), range(91, 30));
    assert.deepEqual(ids(c), range(31, 30));
    assert.deepEqual(a, b);
    assert.equal(a.maxPage, 5);
    assert.equal(requests.length, 5);
    assert.deepEqual(ids(await read(source, 3)), range(61, 30));
    assert.deepEqual(ids(await read(source, 2)), range(31, 30));
    assert.equal(requests.length, 5);
    const last = await read(source, 7);
    assert.deepEqual(ids(last), range(181, 5));
    assert.equal(last.maxPage, 7);
    assert.equal((await read(source, 2)).maxPage, 7);
    assert.equal(requests.length, 7);
    list[0] = row('replacement');
    assert.equal(ids(await read(source, 1))[0], 'replacement');
    assert.equal(requests.length, 9);
});

test('重复数据不制造下一页，全部为空保留一页', async t => {
    for (const count of [0, 30]) {
        const list = rows(range(1, count));
        const { source, requests } = host(t, multi, { data, settings, mock: req => pageOf(list, req) });
        const result = await read(source, 1);
        assert.equal(result.maxPage, 1);
        assert.deepEqual(ids(result), range(1, count));
        assert.equal(requests.length, 2);
    }
});

test('中途失败不提交半页或消耗游标，后续从已确认页继续', async t => {
    const list = rows(range(1, 92));
    let fail = true;
    const { source, requests } = host(t, multi, { data: { account_token_0: 'main' }, mock: req => {
        if (fail && req.url.includes('offset=60&')) {
            fail = false;
            return response({}, 503);
        }
        return pageOf(list, req);
    } });
    await read(source, 1);
    await assert.rejects(read(source, 2), /503/);
    assert.equal(source._mergeState.comics.length, 31);
    assert.deepEqual(ids(await read(source, 2)), range(31, 30));
    assert.deepEqual(requests.map(r => new URL(r.url).searchParams.get('offset')), ['0', '30', '60', '60']);
});

test('异常流停止，不以空页伪报成功', async t => {
    for (const bad of [response({ list: [], total: 99 }), response({ list: [{ comic: { ...book, uuid: '' } }], total: 1 }),
        response({ total: 31, list: rows(['only']) }), response({}, 503)]) {
        const h = host(t, multi, { data, settings, mock: [bad] });
        await assert.rejects(read(h.source, 1), /响应结构异常|503/);
        assert.equal(h.requests.length, 1);
    }
});

test('收藏写入、换号、切换线路、登出清除旧归并页', async t => {
    const list = rows(range(1, 61));
    const h = host(t, multi, { data: { account_token_0: 'main' }, mock: req => {
        if (req.url.includes('/comic2/')) return info;
        if (req.method === 'POST') return response({});
        return pageOf(list, req);
    } });
    await read(h.source, 2);
    list[30] = row('written');
    await h.source.favorites.addOrDelFavorite('sample', '0', true);
    assert.equal(ids(await read(h.source, 2))[0], 'written');
    list[30] = row('switched');
    h.data.account_token_0 = 'next';
    assert.equal(ids(await read(h.source, 2))[0], 'switched');
    assert.equal(h.requests.at(-1).headers.authorization, 'Token next');
    list[30] = row('region');
    h.settings.region = '1';
    assert.equal(ids(await read(h.source, 2))[0], 'region');
    h.source.account.logout();
    await assert.rejects(read(h.source, 2), /登录/);
    assert.equal(h.source._mergeState, null);
});

test('旧归并请求晚到不能覆盖新账号数据', async t => {
    let release;
    const wait = new Promise(resolve => { release = resolve; });
    const list = rows(range(1, 40));
    const h = host(t, multi, { data: { account_token_0: 'main' },
        mock: req => req.headers.authorization === 'Token main' ? wait : pageOf(list, req) });
    const old = read(h.source, 1);
    await new Promise(resolve => setImmediate(resolve));
    h.data.account_token_0 = 'next';
    await read(h.source, 1);
    release(response({ list: rows(['old']), total: 1 }));
    await assert.rejects(old, /已变更/);
    assert.deepEqual(ids(await read(h.source, 2)), range(31, 10));
    assert.equal(h.requests.length, 3);
});

test('整页重复仍向后补齐，异常连续重复有限停止', async t => {
    const main = { account_token_0: 'main' };
    const list = rows([...range(1, 30), ...range(1, 30), '31']);
    const h = host(t, multi, { data: main, mock: req => pageOf(list, req) });
    assert.equal((await read(h.source, 1)).maxPage, 2);
    assert.deepEqual(ids(await read(h.source, 2)), ['31']);
    assert.equal(h.requests.length, 3);
    const broken = host(t, multi, { data: main,
        mock: () => response({ list: list.slice(0, 30), total: 100000 }) });
    await assert.rejects(read(broken.source, 1), /重复返回/);
    assert.equal(broken.requests.length, 4);
});

test('单账号同批 UUID 正反交替不超过四次，正常跨号重复不计入空转', async t => {
    const list = rows(range(1, 30));
    let calls = 0;
    const h = host(t, multi, { data: { account_token_0: 'main' }, mock: () => {
        calls++;
        if (calls > 4) throw new Error('too many calls');
        return response({ total: 30000, list: calls % 2 ? list : [...list].reverse() });
    } });
    await assert.rejects(read(h.source, 1), /重复返回/);
    assert.equal(calls, 4);
    const identical = rows(range(1, 155));
    const both = host(t, multi, { data, settings, mock: req => pageOf(identical, req) });
    const last = await read(both.source, 6);
    assert.deepEqual(ids(last), range(151, 5));
    assert.equal(last.maxPage, 6);
    assert.equal(both.requests.length, 12);
});
