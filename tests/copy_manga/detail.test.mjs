import test from 'node:test';
import assert from 'node:assert/strict';
import { host, loginData, response, variants } from './harness.mjs';
import { book, collected, episode, groupPage, info, wait } from './fixtures.mjs';

const tick = () => new Promise(resolve => setImmediate(resolve));
const groups = Object.fromEntries(['a', 'b', 'c', 'd'].map(id => [id, { name: id, path_word: id }]));
const detail = response({ comic: book, groups });
const read = (s, id) => s.comic.loadEp('sample', id);

for (const key of variants) {
    test(key + ' 非法 words 不丢图、不产生空洞，每次只提示一次', async t => {
        const bad = [[], [0, 1], [0, 1, 2, 3], [1, 1, 0], [-1, 0, 1], [0, 1, 3],
            [0, 0.5, 1], ['0', 1, 2], '012', { length: 3 }];
        const h = host(t, key, { mock: [episode(), ...bad.map(episode)] });
        const expected = ['a.c1500x.webp', 'b/c1500x.webp', 'raw.jpg'];
        assert.deepEqual([...(await read(h.source, 'ep')).images], expected);
        assert.equal(h.ui.length, 0);
        for (const _ of bad) assert.deepEqual([...(await read(h.source, 'ep')).images], expected);
        assert.equal(h.ui.length, bad.length);
        assert.ok(h.ui.every(call => call.message.includes('原顺序')));
    });

    test(key + ' 未登录跳过私人查询，目录按组内页序和原始组序返回', async t => {
        const h = host(t, key, { mock: async req => {
            if (req.url.includes('/comic2/')) return detail;
            const group = req.url.match(/\/group\/(.)\//)?.[1];
            if (!group) return;
            const offset = new URL(req.url).searchParams.get('offset');
            if (group === 'a' && offset === '0') await tick();
            const total = group === 'a' ? 201 : 100;
            return response({ total, list: Array.from({ length: Math.min(100, total - Number(offset)) },
                (_, i) => ({ uuid: group + (Number(offset) + i), name: '章' + i })) });
        } });
        const result = await h.source.comic.loadInfo('sample');
        assert.equal(result.isFavorite, false);
        assert.deepEqual([...result.chapters.keys()], ['a', 'b', 'c', 'd']);
        assert.deepEqual([...result.chapters.get('a').keys()], Array.from({ length: 201 }, (_, i) => 'a' + i));
        assert.equal(h.requests.length, 7);
        assert.ok(h.requests.slice(1).every(r => r.url.includes('limit=100&offset=')));
        assert.ok(!h.requests.some(r => r.url.includes('/query')));
    });

    test(key + ' 详情、目录、query、读章和收藏取 UUID 共用 2 个名额', async t => {
        let active = 0, peak = 0, release;
        const afterReads = new Promise(resolve => { release = resolve; });
        const h = host(t, key, { data: loginData(key), mock: async req => {
            if (req.method === 'POST') return response({});
            peak = Math.max(peak, ++active);
            if (req.url.includes('/comic2/write?')) await afterReads;
            await tick();
            active--;
            if (req.url.endsWith('/query')) return collected;
            if (req.url.includes('/group/')) return groupPage('1');
            if (req.url.includes('/chapter/')) return episode();
            return detail;
        } });
        const reads = Promise.all([h.source.comic.loadInfo('sample'), h.source.comic.loadInfo('another'),
            read(h.source, 'x'), read(h.source, 'y')]);
        const write = h.source.favorites.addOrDelFavorite('write', '0', true);
        await reads;
        release();
        await write;
        assert.equal(peak, 2);
        assert.equal(active, 0);
        assert.equal(h.requests.filter(r => r.url.includes('/group/')).length, 8);
        assert.equal(h.requests.filter(r => r.url.includes('/query')).length, 2);
        assert.equal(h.requests.filter(r => r.method === 'POST').length, 1);
    });

    test(key + ' 目录失败取消排队组，其他读章仍可获取名额', async t => {
        let release;
        const hold = new Promise(resolve => { release = resolve; });
        const h = host(t, key, { mock: [hold, detail, response({}, 503), episode()] });
        const reading = read(h.source, 'hold');
        await assert.rejects(h.source.comic.loadInfo('x'), /503/);
        assert.equal(h.requests.filter(r => r.url.includes('/group/')).length, 1);
        assert.equal(h.source.author_path_word_dict, undefined);
        await read(h.source, 'ok');
        release(episode());
        await reading;
        assert.equal(h.requests.length, 4);
    });

    test(key + ' 排队期间登出后不再发出旧凭据，异常后释放名额', async t => {
        let release;
        const hold = new Promise(resolve => { release = resolve; });
        const h = host(t, key, { data: loginData(key), mock: [hold, hold, episode()] });
        const all = Promise.allSettled(['x', 'y', 'z'].map(id => read(h.source, id)));
        assert.equal(h.requests.length, 2);
        h.source.account.logout();
        release(episode());
        const results = await all;
        assert.ok(results.every(r => r.status === 'rejected' && /已变更/.test(r.reason)));
        assert.equal(h.requests.length, 2);
        await read(h.source, 'next');
        assert.equal(h.requests.at(-1).headers.authorization, undefined);
    });

    test(key + ' 两个读章同时退避期间不占详情名额', async t => {
        const resume = [];
        const h = host(t, key, {
            mock: [wait(1), wait(1), episode(), episode(), episode()],
            onDelay: fn => resume.push(fn),
        });
        const a = read(h.source, 'a'), b = read(h.source, 'b');
        await tick();
        assert.equal(resume.length, 2);
        await read(h.source, 'c');
        assert.equal(h.requests.length, 3);
        resume.forEach(fn => fn());
        await Promise.all([a, b]);
        assert.equal(h.requests.length, 5);
    });
}

for (const key of variants) {
    test(key + ' 读章占位时详情 503 或结构损坏均不发私人查询或目录', async t => {
        let release;
        const hold = new Promise(resolve => { release = resolve; });
        const h = host(t, key, { data: loginData(key), mock: [
            hold, response({}, 503), response({ comic: {}, groups }), response({ comic: book, groups: {} }),
        ] });
        const reading = read(h.source, 'hold');
        for (const pattern of [/503/, /响应结构异常/, /Invalid chapter groups/]) {
            await assert.rejects(h.source.comic.loadInfo('broken'), pattern);
        }
        release(episode());
        await reading;
        await tick();
        assert.equal(h.requests.length, 4);
        assert.ok(!h.requests.some(r => /\/query|\/group\//.test(r.url)));
        assert.ok(!h.source._favoriteScope?.results.size);
    });

    test(key + ' 目录短页、total 漂移及重复 UUID 均拒绝，停止后续调度', async t => {
        const chapters = (start, length) =>
            Array.from({ length }, (_, i) => ({ uuid: String(start + i), name: '章' + i }));
        const main = response({ comic: book, groups: { a: groups.a } });
        const first = response({ total: 201, list: chapters(1, 100) });
        for (const pages of [
            [response({ total: 201, list: chapters(1, 99) })],
            [first, response({ total: 201, list: [] })],
            [first, response({ total: 200, list: chapters(101, 100) })],
            [first, response({ total: 201, list: chapters(100, 100) })],
            [response({ total: 2, list: [...chapters(1, 1), ...chapters(1, 1)] })],
            [response({ total: 101, list: chapters(1, 100) }), groupPage('1', 101)],
        ]) {
            const h = host(t, key, { mock: [main, ...pages] });
            await assert.rejects(h.source.comic.loadInfo('broken'), /响应结构异常/);
            assert.equal(h.requests.length, 1 + pages.length);
            assert.equal(h.source.author_path_word_dict, undefined);
        }
    });
}
