import test from 'node:test';
import assert from 'node:assert/strict';
import { boundSlot, host, loginData, multi, response, variants } from './harness.mjs';
import { episode, info } from './fixtures.mjs';

const business = (code, message, results = {}) => ({ status: 200, body: JSON.stringify({ code, message, results }) });
const wait = business('210', 'Expected available in 1 second');
const unknown = business(210, 'secret-value Login expired');
const restriction = business(210, '破解版本 Login expired');
const failure = business(500, 'secret-value Login expired', { token: 'bad' });
const settings = { sub_accounts: JSON.stringify([
    { name: '甲', username: 'a', password: 'dummy' }, { name: '乙', username: 'b', password: 'dummy' },
]) };
const identities = { ...loginData(multi), ...boundSlot(1, 'a', 'first'), ...boundSlot(2, 'b', 'second') };

for (const key of variants) {
    test(key + ' 业务错误不可写凭据、伪报成功或重发', async t => {
        const h = host(t, key, { data: loginData(key), mock: [
            failure, response({ token: '' }), info, failure, failure, failure,
            { status: 200, body: 'error' }, { status: 200, body: '{}' },
            () => { throw new Error('Login expired secret-value'); },
        ] });
        const { source } = h;
        await assert.rejects(source.account.login('a', 'b'), /^业务请求失败（代码 500）$/);
        await assert.rejects(source.account.login('a', 'b'), /^响应结构异常/);
        assert.equal(source.headers.authorization, 'Token main');
        await assert.rejects(source.favorites.addOrDelFavorite('x', '0', true), /^业务请求失败/);
        await assert.rejects(source.comic.sendComment('x', 'y', 'a'), /^业务请求失败/);
        await assert.rejects(source.comic.sendChapterComment('x', 'y', 'a'), /^业务请求失败/);
        await assert.rejects(source.comic.sendComment('x', 'y', 'a'), /^服务端返回异常内容/);
        await assert.rejects(source.comic.sendComment('x', 'y', 'a'), /^响应结构异常/);
        await assert.rejects(source.comic.sendComment('x', 'y', 'a'), /^请求结果未知，请先核实操作结果$/);
        assert.equal(h.requests.filter(r => r.method === 'POST').length, 8);
        assert.deepEqual(h.delays, []);
    });

    test(key + ' 显式失败或无效写响应不接受，合法无 code 写响应保留', async t => {
        const h = host(t, key, { data: loginData(key), mock: [
            business(200, 'ok', false), { status: 200, body: '{"success":false,"results":{}}' },
            { status: 200, body: '{"error":"Login expired","results":{}}' }, response({}),
        ] });
        const send = () => h.source.comic.sendComment('x', 'uid&=', 'a+=&', 'r+/');
        await assert.rejects(send(), /^响应结构异常/);
        await assert.rejects(send(), /^业务请求失败$/);
        await assert.rejects(send(), /^业务请求失败$/);
        assert.equal(await send(), 'ok');
        assert.equal(h.requests.length, 4);
        assert.deepEqual(Object.fromEntries(new URLSearchParams(h.requests.at(-1).body)),
            { comic_id: 'uid&=', comment: 'a+=&', reply_id: 'r+/' });
    });

    test(key + ' 首页空栏目与普通空搜索分别处理', async t => {
        const list = { list: [] };
        const h = host(t, key, { mock: [
            business(200, 'ok', { recComics: list, hotComics: [], newComics: [], finishComics: list,
                rankDayComics: list, rankWeekComics: list, rankMonthComics: list }),
            business('200', 'ok', { list: [], total: 0 }),
        ] });
        await assert.rejects(h.source.explore[0].load(), /^首页所有栏目均为空，请检查节点或稍后重试$/);
        assert.equal((await h.source.search.load('x', [], 1)).comics.length, 0);
    });

    test(key + ' 业务限流与 HTTP 210 共享读章三次预算，其他请求没有重试', async t => {
        const h = host(t, key, {
            data: loginData(key), settings: { auto_clear_device_info: true },
            mock: [wait, { ...wait, status: 210 }, wait, unknown, restriction, wait, wait],
        });
        const read = () => h.source.comic.loadEp('x', 'y');
        await assert.rejects(read(), /^Rate limit retry exhausted/);
        assert.equal(h.requests.length, 3);
        assert.equal(new Set(h.requests.map(r => r.headers.device)).size, 1);
        assert.equal(new Set(h.requests.map(r => r.headers['x-auth-signature'])).size, 3);
        await assert.rejects(read(), /^Unknown 210 response: 请求受限，未提供明确等待时间$/);
        await assert.rejects(read(), /^Client restriction:/);
        await assert.rejects(h.source.search.load('x', [], 1), /^Rate limit:/);
        await assert.rejects(h.source.comic.sendChapterComment('x', 'y', 'hi'), /^Rate limit:/);
        assert.equal(h.requests.length, 7);
        assert.deepEqual(h.delays, [1000, 1000]);
    });

    test(key + ' 营销、发现、网页遇限制不换线路或回退', async t => {
        const h = host(t, key, {
            data: loginData(key), settings: { region: '1', search_api: 'webAPI' },
            mock: [unknown, restriction, wait, episode()],
        });
        await assert.rejects(h.source.comic.loadInfo('x'), /^Unknown 210/);
        await assert.rejects(h.source.refreshAppApi(), /^Client restriction:/);
        await assert.rejects(h.source.search.load('x', [], 1), /^Rate limit:/);
        assert.equal(h.requests.length, 3);
        assert.ok(h.requests.every(r => !r.headers.authorization));
        assert.ok(!h.data._recommended_api_host);
        await h.source.comic.loadEp('x', 'y');
        assert.equal(h.requests.length, 4);
    });
}

for (const [name, limited, pattern] of [
    ['未知', unknown, /Unknown 210/], ['限流', wait, /Rate limit:/], ['客户端', restriction, /Client restriction:/],
]) {
    test('多号 ' + name + ' 210 中断聚合、查询及附属号登录', async t => {
        const h = host(t, multi, { data: identities, settings, mock: [limited, limited, limited] });
        await assert.rejects(h.source.favorites.loadComics(1, '-1'), pattern);
        assert.equal(h.requests.length, 1);
        await assert.rejects(h.source.favorites.loadFolders('x'), pattern);
        assert.equal(h.requests.length, 2);
        await h.source.settings.login_sub_accounts.callback();
        assert.equal(h.requests.length, 3);
        assert.deepEqual(h.requests.map(r => r.headers.authorization), ['Token main', 'Token main', undefined]);
        assert.equal(h.data.account_token_1, 'first');
        assert.equal(h.ui.length, 1);
        assert.match(h.ui[0].message, pattern);
        assert.doesNotMatch(h.ui[0].message, /Login expired|secret-value/);
        assert.deepEqual(h.delays, []);
    });
}
