import test from 'node:test';
import assert from 'node:assert/strict';
import { boundSlot, host, loginData, multi, response, single, variants } from './harness.mjs';
import { book } from './fixtures.mjs';

for (const key of variants) {
    test(key + ' 搜索、作者、分类、排行和单文件夹收藏每页 30', async t => {
        for (const [total, expected] of [[30, 1], [29, 1], [0, 1], [31, 2], [60, 2], [61, 3]]) {
            const { source, requests } = host(t, key, {
                data: loginData(key), mock: () => response({ list: [], total }),
            });
            source.author_path_word_dict = { 甲: 'a' };
            assert.equal((await source.search.load('test', [], 1)).maxPage, expected);
            assert.equal((await source.categoryComics.load('全部', '', ['', '*popular'], 1)).maxPage, expected);
            assert.equal((await source.favorites.loadComics(1, key === single ? undefined : '0')).maxPage, expected);
            assert.equal((await source.search.load('作者:甲', [], 2)).maxPage, expected);
            assert.equal((await source.categoryComics.load('排行', '', ['male', 'day'], 2)).maxPage, expected);
            assert.equal((await source.favorites.loadComics(2, '0')).maxPage, expected);
            assert.equal(requests.length, 6);
            for (const r of requests.slice(0, 3)) assert.match(r.url, /\?limit=30&offset=0&/);
            for (const r of requests.slice(3)) assert.match(r.url, /\?limit=30&offset=30&/);
            assert.match(requests[3].url, /&author=a$/);
        }
    });

    test(key + ' 两类评论每页 20，整除不多算一页', async t => {
        for (const [total, expected] of [[20, 1], [0, 1], [21, 2], [40, 2], [41, 3]]) {
            const page = response({ list: [], total });
            const { source, requests } = host(t, key, { mock: [page, page] });
            const index = total > 20 ? 2 : 1;
            assert.equal((await source.comic.loadComments('sample', 'uid', index)).maxPage, expected);
            assert.equal((await source.comic.loadChapterComments('sample', 'ep', index)).maxPage, expected);
            for (const r of requests) assert.ok(r.url.endsWith('&limit=20&offset=' + (index - 1) * 20));
        }
    });
}

const settings = { sub_accounts: JSON.stringify([{ name: '附号', username: 'sub-user' }]) };
const data = { account_token_0: 'main', ...boundSlot(1, 'sub-user', 'sub') };

test('多号全部 60 条唯一收藏重复拉第二页保持不变', async t => {
    const { source, requests } = host(t, multi, { settings, data, mock: ({ headers }) => {
        const start = headers.authorization === 'Token main' ? 0 : 1;
        const list = Array.from({ length: 30 }, (_, i) => {
            const id = String(60 - 2 * i - start).padStart(2, '0');
            return { comic: { ...book, uuid: id, path_word: id, datetime_updated: id } };
        });
        return response({ list, total: list.length });
    } });
    const load = page => source.favorites.loadComics(page, '-1');
    const first = await load(1);
    const second = await load(2);
    assert.equal(first.comics.length, 30);
    assert.equal(second.comics.length, 30);
    assert.equal(new Set([...first.comics, ...second.comics].map(c => c.id)).size, 60);
    assert.equal(first.maxPage, 2);
    assert.equal(second.maxPage, 2);
    assert.deepEqual(await load(2), second);
    assert.deepEqual(requests.map(r => r.headers.authorization), ['Token main', 'Token sub']);
});
