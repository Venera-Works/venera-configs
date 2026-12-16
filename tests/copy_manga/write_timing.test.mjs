import test from 'node:test';
import assert from 'node:assert/strict';
import { host, loginData, multi, response, variants } from './harness.mjs';
import { collected, groupPage, info } from './fixtures.mjs';

const tick = () => new Promise(resolve => setImmediate(resolve));
const pending = () => {
    let release, fail;
    const promise = new Promise((resolve, reject) => { release = resolve; fail = reject; });
    return { promise, release, fail };
};
const no = response({ collect: null });
const slots = async (h, id) => [...(await h.source.favorites.loadFolders(id)).favorited];

for (const key of variants) {
    test(key + ' 收藏排序和搜索设置不影响已确认的两种评论，清设备不抹掉发送结果', async t => {
        const a = pending(), b = pending();
        const h = host(t, key, { data: loginData(key), mock: [a.promise, b.promise] });
        const first = h.source.comic.sendComment('a', 'b', 'test');
        h.settings.favorites_ordering = '-datetime_browse';
        h.settings.search_api = 'webAPI';
        a.release(response({}));
        assert.equal(await first, 'ok');
        const second = h.source.comic.sendChapterComment('a', 'b', 'test');
        h.source.clearDeviceInfo();
        b.release(response({}));
        assert.equal(await second, 'ok');
        assert.equal(h.requests.length, 2);
    });

    test(key + ' POST 后换号，旧 401 禁止重登，未知结果要求核对且不重发', async t => {
        for (const kind of ['401', 'timeout', 'malformed', 'confirmed']) {
            const req = pending();
            const h = host(t, key, { data: loginData(key), mock: [req.promise, response({ token: 'next' })] });
            const write = h.source.comic.sendComment('a', 'b', 'test');
            await h.source.account.login('next', 'dummy');
            if (kind === '401') {
                req.release(response({}, 401));
                await assert.rejects(write, /已变更/);
            } else if (kind === 'confirmed') {
                req.release(response({}));
                assert.equal(await write, 'ok');
            } else {
                if (kind === 'timeout') req.fail(new Error('Login expired'));
                else req.release({ status: 200, body: 'error' });
                await assert.rejects(write, /结果未知.*核实/);
            }
            assert.equal(h.source.headers.authorization, 'Token next');
            assert.equal(h.requests.filter(r => r.url.endsWith('/comment')).length, 1);
        }
    });

    test(key + ' 手动刷新切换公开线路后拒绝挂起匿名搜索', async t => {
        const old = pending();
        const h = host(t, key, { mock: [old.promise, response({ api: [['public.example']] }),
            response({ total: 0, list: [] })] });
        const search = () => h.source.search.load('x', [], 1);
        const first = search();
        await h.source.settings.refresh_api_url.callback();
        old.release(response({ total: 0, list: [] }));
        await assert.rejects(first, /已变更/);
        await search();
        assert.equal(new URL(h.requests.at(-1).url).host, 'public.example');
        assert.equal(h.requests.length, 3);
    });

    test(key + ' HTTP 401 同时含数字或字符串 210 时以限制为准', async t => {
        const h = host(t, key, { data: loginData(key), mock: [210, '210'].map(code => ({
            status: 401, body: JSON.stringify({ code, message: 'client restriction Login expired' }),
        })) });
        for (let i = 0; i < 2; i++) {
            await assert.rejects(h.source.comic.sendComment('x', 'y', 'test'), error =>
                error.startsWith('Client restriction:') && !error.includes('Login expired'));
        }
        assert.equal(h.requests.length, 2);
        assert.deepEqual(h.delays, []);
    });
}

test('写 B 不影响 A 挂起的详情查询、分组目录和复用', async t => {
    const query = pending();
    const h = host(t, multi, { data: loginData(multi),
        mock: [info, query.promise, info, response({}), groupPage('a'), groupPage('b')] });
    const detail = h.source.comic.loadInfo('A');
    await tick();
    assert.match(h.requests[1].url, /\/A\/query$/);
    const folder = slots(h, 'A');
    assert.equal(await h.source.favorites.addOrDelFavorite('B', '0', true), 'ok');
    query.release(collected);
    const result = await detail;
    assert.equal(result.isFavorite, true);
    assert.deepEqual([...result.chapters.keys()], ['正文', '番外']);
    assert.deepEqual(await folder, ['0']);
    assert.deepEqual(await slots(h, 'A'), ['0']);
    assert.equal(h.requests.length, 6);
});

test('收藏 POST 在途清设备，同账号写入完成后清除中途缓存', async t => {
    const post = pending();
    const h = host(t, multi, { data: loginData(multi), mock: [info, post.promise, no, collected] });
    const write = h.source.favorites.addOrDelFavorite('A', '0', true);
    await tick();
    assert.equal(h.requests[1].method, 'POST');
    h.source.clearDeviceInfo();
    assert.deepEqual(await slots(h, 'A'), []);
    post.release(response({}));
    assert.equal(await write, 'ok');
    assert.deepEqual(await slots(h, 'A'), ['0']);
    assert.equal(h.requests.length, 4);
});

test('旧账号收藏 POST 晚到不清除新账号缓存', async t => {
    const post = pending();
    const h = host(t, multi, { data: loginData(multi), mock: [info, post.promise, response({ token: 'next' }), no] });
    const write = h.source.favorites.addOrDelFavorite('A', '0', true);
    await tick();
    await h.source.account.login('x', 'dummy');
    assert.deepEqual(await slots(h, 'A'), []);
    post.release(response({}));
    assert.equal(await write, 'ok');
    assert.deepEqual(await slots(h, 'A'), []);
    assert.equal(h.requests.length, 4);
});

test('失效的同漫画旧请求晚到不删除替代查询', async t => {
    const old = pending(), next = pending();
    const h = host(t, multi, { data: loginData(multi), mock: [old.promise, info, response({}), next.promise] });
    const first = slots(h, 'A');
    await h.source.favorites.addOrDelFavorite('A', '0', true);
    const second = slots(h, 'A');
    old.release(no);
    await assert.rejects(first, /已变更/);
    const third = slots(h, 'A');
    next.release(collected);
    assert.deepEqual(await second, ['0']);
    assert.deepEqual(await third, ['0']);
    assert.equal(h.requests.length, 4);
});
