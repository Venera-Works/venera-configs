import test from 'node:test';
import assert from 'node:assert/strict';
import { boundSlot, host, loginData, multi, response, single, variants } from './harness.mjs';
import { book } from './fixtures.mjs';

const resultFor = ({ headers }) => {
    const id = headers.authorization?.slice(6) || 'anonymous';
    return response({ list: [{ ...book, uuid: id, path_word: id }], total: 1 });
};

test('宿主缓存对照：相同 GET 忽略 authorization，绕过后仍会写回', async t => {
    const code = `class CopyManga extends ComicSource {
        get(token, extra) { return Network.get('https://mock.example/list', { authorization: 'Token ' + token, ...extra }); }
    }`;
    const h = host(t, single, { code, simulateCache: true, mock: resultFor });
    const read = async (token, extra) => JSON.parse((await h.source.get(token, extra)).body).results.list[0].uuid;
    assert.equal(await read('a'), 'a');
    assert.equal(await read('b'), 'a');
    assert.equal(await read('b', { 'cache-time': 'no' }), 'b');
    assert.equal(await read('a'), 'b');
    h.clock.advance(5000);
    assert.equal(await read('a'), 'a');
    assert.equal(h.cacheHits.length, 2);
    assert.equal(h.wire.length, 3);
});

test('主附号同秒读取同 URL 收藏和 query，真实归属独立，保留源内复用', async t => {
    const h = host(t, multi, {
        simulateCache: true, data: { ...loginData(multi), ...boundSlot(1, 'other', 'sub') },
        settings: { sub_accounts: JSON.stringify([{ name: '乙', username: 'other' }]) },
        mock: req => req.url.endsWith('/query')
            ? response({ collect: req.headers.authorization === 'Token sub' ? {} : null })
            : resultFor(req),
    });
    const { favorites } = h.source;
    assert.equal((await favorites.loadComics(1, '0')).comics[0].id, 'main');
    assert.equal((await favorites.loadComics(1, '1')).comics[0].id, 'sub');
    assert.deepEqual([...(await favorites.loadFolders('sample')).favorited], ['1']);
    assert.deepEqual([...(await favorites.loadFolders('sample')).favorited], ['1']);
    assert.equal(h.wire.length, 4);
    assert.equal(h.requests[0].url, h.requests[1].url);
    assert.equal(h.requests[2].url, h.requests[3].url);
    assert.equal(new Set(h.requests.map(r => r.headers.tapString)).size, 1);
    assert.equal(h.cacheHits.length, 0);
    assert.ok(h.requests.every(r => r.headers['cache-time'] === 'no'));
    assert.ok(h.wire.every(r => !('cache-time' in r.headers)));
});

for (const key of variants) {
    test(key + ' 宿主缓存下登出后匿名与换号读章、搜索不会串号', async t => {
        const h = host(t, key, { data: loginData(key), simulateCache: true, mock: req => {
            if (req.method === 'POST') return response({ token: 'next' });
            if (req.url.includes('/chapter/')) {
                const url = req.headers.authorization || 'anonymous';
                return response({ chapter: { contents: [{ url }] } });
            }
            return resultFor(req);
        } });
        const read = async (name, url) => {
            assert.equal((await h.source.search.load('same', [], 1)).comics[0].id, name);
            assert.equal((await h.source.comic.loadEp('a', 'b')).images[0], url);
        };
        await read('main', 'Token main');
        h.source.account.logout();
        await read('anonymous', 'anonymous');
        await h.source.account.login('other', 'dummy');
        await read('next', 'Token next');
        assert.equal(h.wire.length, 7);
        assert.equal(h.cacheHits.length, 0);
        assert.ok(h.requests.every(r => r.method === 'POST'
            ? !('cache-time' in r.headers) : r.headers['cache-time'] === 'no'));
        assert.ok(!('cache-time' in h.source.headers));
        assert.ok(!('cache-time' in h.source.imageHeaders));
    });
}
