import test from 'node:test';
import assert from 'node:assert/strict';
import { boundSlot, host, loginData, multi, response } from './harness.mjs';
import { book, collected, groupPage, info } from './fixtures.mjs';

const tick = () => new Promise(resolve => setImmediate(resolve));
const no = response({ collect: null });
const folder = async (h, id) => [...(await h.source.favorites.loadFolders(id)).favorited];
const subs = (...names) => JSON.stringify(names.map(username => ({ username, name: username, password: 'dummy' })));
function deferred() {
    let release;
    const promise = new Promise(resolve => { release = resolve; });
    return { promise, release };
}

for (const kind of ['冷启主号', '登录主号', '附号移槽']) {
    for (const same of [true, false]) {
        test(kind + (same ? ' 同账号换令牌使重叠缓存失效' : ' 不同账号保留新缓存'), async t => {
            const sub = kind === '附号移槽';
            const post = deferred();
            const data = sub ? { ...boundSlot(1, 'original', 'old') } :
                { account_token_0: 'old', account: [kind === '冷启主号' ? 'original' : 'previous', 'dummy'] };
            const books = Array.from({ length: 45 }, (_, i) => ({
                ...book, uuid: String(i + 1), path_word: String(i + 1),
            }));
            let done = false, queries = 0, pages = 0, writes = 0, logins = 0;
            const h = host(t, multi, {
                data, settings: { sub_accounts: sub ? subs('original') : '[]' },
                mock: req => {
                    if (req.url.endsWith('/login')) {
                        const name = new URLSearchParams(req.body).get('username');
                        logins++;
                        if (kind === '登录主号' && logins === 1) return response({ token: 'initial' });
                        return response({ token: name === 'extra' ? 'other' : 'rotated' });
                    }
                    if (req.method === 'POST') {
                        writes++;
                        return post.promise;
                    }
                    const extra = req.headers.authorization === 'Token other';
                    const removed = done && same;
                    if (req.url.endsWith('/query')) {
                        queries++;
                        return extra || removed ? no : collected;
                    }
                    if (req.url.includes('/comic2/')) return response({ comic: { uuid: '35' } });
                    pages++;
                    const offset = Number(new URL(req.url).searchParams.get('offset'));
                    const rows = extra ? [] : books.filter(b => !removed || b.uuid !== '35');
                    return response({ list: rows.slice(offset, offset + 30), total: rows.length });
                },
            });
            const { account, favorites } = h.source;
            if (kind === '登录主号') {
                // Different tokens for successive successful logins; the stored
                // account still points at the previous host entry until JS returns.
                await account.login('original', 'dummy');
                assert.equal(h.data.account_token_0, 'initial');
            }
            const write = favorites.addOrDelFavorite('35', sub ? '1' : '0', false);
            await tick();
            assert.equal(writes, 1);
            const next = same ? 'original' : 'different';
            if (sub) {
                h.settings.sub_accounts = subs('extra', next);
                await h.source.settings.login_sub_accounts.callback();
                assert.equal(h.data.account_token_2, 'rotated');
            } else {
                await account.login(next, 'dummy');
                assert.equal(h.data.account_token_0, 'rotated');
            }
            assert.equal((await favorites.loadComics(1, '-1')).comics.length, 30);
            const before = sub ? ['2'] : ['0'];
            assert.deepEqual(await folder(h, '35'), before);
            const firstPages = pages, firstQueries = queries;
            assert.equal(firstPages, sub ? 3 : 2);
            done = true;
            post.release(response({}));
            assert.equal(await write, 'ok');
            // Check before TTL expiry, otherwise expiry could hide stale query results.
            assert.deepEqual(await folder(h, '35'), same ? [] : before);
            assert.equal(queries, same ? firstQueries * 2 : firstQueries);
            h.clock.advance(60000);
            const second = await favorites.loadComics(2, '-1');
            assert.equal(second.comics.some(c => c.id === '35'), !same);
            assert.equal(second.comics.length, same ? 14 : 15);
            assert.equal(pages, same ? firstPages * 2 : firstPages);
            assert.equal(writes, 1);
            assert.doesNotMatch(JSON.stringify(h.source._favoriteScope.owners), /original|different|rotated|dummy/);
            assert.ok(!h.writes().some(([, , value]) => ['original', 'different', 'dummy'].includes(value)));
        });
    }
}

for (const mode of ['部分成功', '过期替换', '容量淘汰']) {
    for (const writeSame of [true, false]) {
        test(mode + (writeSame ? ' 同书写入拒绝旧详情' : ' 写其他书仍可返回详情'), async t => {
            const hold = deferred();
            const partial = mode === '部分成功';
            let queries = 0, writes = 0;
            const h = host(t, multi, {
                data: { ...loginData(multi), ...(partial ? boundSlot(1, 'other', 'sub') : {}) },
                settings: { sub_accounts: partial ? subs('other') : '[]' },
                mock: req => {
                    if (req.method === 'POST') { writes++; return response({}); }
                    if (req.url.endsWith('/query')) {
                        queries++;
                        if (req.headers.authorization === 'Token sub') return response({}, 503);
                        return writes && writeSame ? collected : no;
                    }
                    if (req.url.includes('/group/main/')) return hold.promise;
                    if (req.url.includes('/group/')) return groupPage('extra');
                    return info;
                },
            });
            const detail = h.source.comic.loadInfo('A');
            await tick();
            const scope = h.source._favoriteScope;
            assert.equal(scope.readers.get('A').active, 1);
            assert.equal(scope.pending.size, 0);
            if (partial) {
                assert.ok(!scope.results.has('A'));
                assert.equal(queries, 2);
            } else if (mode === '过期替换') {
                h.clock.advance(10001);
                assert.deepEqual(await folder(h, 'A'), []);
                assert.equal(queries, 2);
            } else {
                for (let i = 0; i < 128; i++) await folder(h, 'other-' + i);
                assert.equal(scope.results.size, 128);
                assert.ok(!scope.results.has('A'));
            }
            const before = queries;
            await h.source.favorites.addOrDelFavorite(writeSame ? 'A' : 'B', '0', true);
            hold.release(groupPage('main'));
            if (writeSame) {
                await assert.rejects(detail, /已变更/);
                assert.equal(h.source.author_path_word_dict, undefined);
            } else {
                const result = await detail;
                assert.equal(result.isFavorite, false);
                assert.equal(result.chapters.size, 2);
            }
            assert.equal(queries, before);
            assert.equal(writes, 1);
            assert.equal(scope.readers.size, 0);
            if (writeSame) assert.deepEqual(await folder(h, 'A'), ['0']);
            if (partial) assert.ok(!scope.results.has('A'));
            assert.equal(scope.readers.size, 0);
        });
    }
}

test('同书并发详情独立释放，目录失败和查询失败均不遗留登记', async t => {
    const first = deferred(), second = deferred();
    let groups = 0;
    const h = host(t, multi, { data: loginData(multi), mock: req => {
        if (req.url.endsWith('/query')) return req.url.includes('/fail/') ? response({}, 401) : no;
        if (req.url.includes('/group/main/')) return ++groups === 1 ? first.promise : second.promise;
        if (req.url.includes('/group/')) return groupPage('extra');
        return info;
    } });
    const a = h.source.comic.loadInfo('A');
    await tick();
    const b = h.source.comic.loadInfo('A');
    await tick();
    const scope = h.source._favoriteScope;
    assert.equal(scope.readers.get('A').active, 2);
    first.release(response({}, 503));
    await assert.rejects(a, /503/);
    assert.equal(scope.readers.get('A').active, 1);
    second.release(groupPage('main'));
    assert.equal((await b).isFavorite, false);
    await assert.rejects(folder(h, 'fail'), /^Login expired$/);
    assert.equal(scope.readers.size, 0);
    assert.equal(scope.pending.size, 0);
    assert.equal(h.requests.filter(r => r.url.endsWith('/A/query')).length, 1);
});

test('已确认的收藏写入不会因清理回调异常失败或重发', async t => {
    const h = host(t, multi, { data: loginData(multi), mock: [info, response({})] });
    const invalidate = h.source.invalidateComic.bind(h.source);
    let calls = 0;
    h.source.invalidateComic = (ctx, id) => {
        invalidate(ctx, id);
        if (++calls === 2) throw new Error('synthetic cleanup failure');
    };
    assert.equal(await h.source.favorites.addOrDelFavorite('sample', '0', true), 'ok');
    assert.equal(calls, 2);
    assert.equal(h.requests.filter(r => r.method === 'POST').length, 1);
});
