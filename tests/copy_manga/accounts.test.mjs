import test from 'node:test';
import assert from 'node:assert/strict';
import { boundSlot, host, multi, response } from './harness.mjs';
import { collected, groupPage, info, restricted } from './fixtures.mjs';

const tick = () => new Promise(resolve => setImmediate(resolve));
const accounts = ['one', 'two', 'three'].map(username => ({ name: username, username, password: 'dummy' }));
const settings = { sub_accounts: JSON.stringify(accounts) };
const data = { account_token_0: 'main-private', ...boundSlot(1, 'one', 'sub-private'), account_token_2: 'unbound' };
const no = response({ collect: null });
const folders = (h, id = 'sample') => h.source.favorites.loadFolders(id);
const slots = async h => [...(await folders(h)).favorited];

test('多号详情和文件夹复用完整在途结果，10 秒失效，不查询未知归属账号', async t => {
    let release;
    const wait = new Promise(resolve => { release = resolve; });
    const h = host(t, multi, { data, settings, mock: [info, wait, collected, groupPage('a'), groupPage('b'), collected, no] });
    const detail = h.source.comic.loadInfo('sample');
    await tick();
    const folder = folders(h);
    await tick();
    assert.equal(h.requests.length, 2);
    release(no);
    assert.equal((await detail).isFavorite, true);
    assert.deepEqual([...(await folder).favorited], ['1']);
    h.clock.advance(9999);
    assert.deepEqual(await slots(h), ['1']);
    assert.equal(h.requests.length, 5);
    h.clock.advance(1);
    assert.deepEqual(await slots(h), ['0']);
    assert.deepEqual(h.requests.filter(r => r.url.endsWith('/query')).map(r => r.headers.authorization),
        ['Token main-private', 'Token sub-private', 'Token main-private', 'Token sub-private']);
    assert.doesNotMatch(h.source._favoriteScope.stamp, /main-private|sub-private|unbound|dummy/);
});

for (const folderFirst of [true, false]) {
    test('共享 401 仅文件夹允许主号重登，先发' + (folderFirst ? '文件夹' : '详情'), async t => {
        let release;
        const pending = new Promise(resolve => { release = resolve; });
        const h = host(t, multi, { data: { account_token_0: 'main' },
            mock: folderFirst ? [pending, info, collected] : [info, pending, collected] });
        const first = folderFirst ? folders(h) : h.source.comic.loadInfo('sample');
        await tick();
        const second = folderFirst ? h.source.comic.loadInfo('sample') : folders(h);
        await tick();
        const all = Promise.allSettled(folderFirst ? [first, second] : [second, first]);
        release(response({}, 401));
        const [folder, detail] = await all;
        assert.equal(folder.reason, 'Login expired');
        assert.match(detail.reason, /^主号登录已过期/);
        assert.equal(h.requests.length, 2);
        assert.deepEqual(await slots(h), ['0']);
    });
}

test('不缓存失败、缺字段、部分成功或限制响应，成功缓存有界', async t => {
    const h = host(t, multi, { settings, data, mock: [
        collected, response({}, 503), no, response({}), restricted, no, collected,
    ] });
    assert.deepEqual(await slots(h), ['0']);
    assert.deepEqual(await slots(h), []);
    await assert.rejects(folders(h), /Client restriction/);
    assert.deepEqual(await slots(h), ['1']);
    assert.equal(h.requests.length, 7);

    const many = host(t, multi, { data: { account_token_0: 'main' }, mock: () => collected });
    for (let i = 0; i < 130; i++) await folders(many, 'book-' + i);
    assert.equal(many.source._favoriteScope.results.size, 128);
    await folders(many, 'book-0');
    assert.equal(many.requests.length, 131);
});

test('收藏成功后旧在途查询无法回填，切换账号、线路和登出清缓存', async t => {
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const h = host(t, multi, { data: { account_token_0: 'main' },
        mock: [pending, info, response({}), collected, no, collected] });
    const old = folders(h);
    await h.source.favorites.addOrDelFavorite('sample', '0', true);
    assert.deepEqual(await slots(h), ['0']);
    release(no);
    await assert.rejects(old, /已变更/);
    assert.deepEqual(await slots(h), ['0']);
    h.data.account_token_0 = 'new';
    assert.deepEqual(await slots(h), []);
    h.settings.region = '1';
    assert.deepEqual(await slots(h), ['0']);
    h.source.account.logout();
    assert.deepEqual(await slots(h), []);
    assert.equal(h.requests.length, 6);
});

test('附属账号串行登录按上一请求完成时间隔 500ms，末尾不等待', async t => {
    const times = [];
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const h = host(t, multi, { settings, mock: () => {
        times.push(h.clock.now);
        return times.length === 1 ? pending : response({ token: 'ok' });
    } });
    const login = h.source.settings.login_sub_accounts.callback();
    await tick();
    assert.equal(times.length, 1);
    h.clock.advance(321);
    release(response({ token: 'ok' }));
    await login;
    assert.deepEqual(times.map(time => time - times[0]), [0, 821, 1321]);
    assert.deepEqual(h.delays, [500, 500]);
    assert.match(h.ui[0].message, /3\/3 成功/);
});

test('附号等待时登出停止后续登录，限制中断不多等', async t => {
    let resume;
    const ok = response({ token: 'valid' });
    const h = host(t, multi, { settings, mock: [ok], onDelay: fn => { resume = fn; } });
    const login = h.source.settings.login_sub_accounts.callback();
    await tick();
    h.source.account.logout();
    resume();
    await login;
    assert.equal(h.requests.length, 1);
    assert.match(h.ui[0].message, /已成功 1\/3.*已变更/);
    const limited = host(t, multi, { settings, mock: [ok, restricted] });
    await limited.source.settings.login_sub_accounts.callback();
    assert.deepEqual(limited.delays, [500]);
    assert.match(limited.ui[0].message, /受限.*已成功 1\/3/);
});

test('附号两槽登录后缩短、清空或损坏配置，重建实例清除全部已知附号', async t => {
    const full = JSON.stringify(accounts.slice(0, 2));
    const h = host(t, multi, { data: { account_token_0: 'main' }, settings: { sub_accounts: full },
        mock: [response({ token: 'first' }), response({ token: 'second' })] });
    await h.source.settings.login_sub_accounts.callback();
    assert.equal(h.data._sub_account_max_slot, 2);
    for (const value of [JSON.stringify([accounts[0]]), '[]', '', 'broken']) {
        const next = host(t, multi, { data: h.data, settings: { sub_accounts: value } });
        next.source.settings.clear_sub_accounts.callback();
        assert.equal(next.data.account_token_0, 'main');
        assert.ok(!('_sub_account_max_slot' in next.data));
        for (const i of [1, 2]) {
            assert.ok(!('account_token_' + i in next.data));
            assert.ok(!('account_binding_' + i in next.data));
        }
        next.settings.sub_accounts = full;
        await assert.rejects(next.source.favorites.loadComics(1, '2'), /未登录/);
        assert.equal(next.requests.length, 0);
    }
});

test('曾读取的旧绑定槽在配置缩短后也能清除', async t => {
    const h = host(t, multi, { data: { ...data, ...boundSlot(3, 'three', 'third') }, settings });
    await h.source.favorites.loadFolders();
    h.settings.sub_accounts = '[]';
    h.source.settings.clear_sub_accounts.callback();
    assert.equal(h.data.account_token_0, data.account_token_0);
    assert.ok(!h.data.account_token_3 && !h.data.account_binding_3);
});

test('明确 401 记录槽位并继续，按相邻请求间隔计时，网络结果未知停止', async t => {
    const ok = response({ token: 'valid' });
    const h = host(t, multi, { settings, mock: [ok, response({}, 401), ok] });
    await h.source.settings.login_sub_accounts.callback();
    assert.deepEqual(h.delays, [500, 500]);
    assert.equal(h.requests.length, 3);
    assert.equal(h.data.account_token_1, 'valid');
    assert.equal(h.data.account_token_2, undefined);
    assert.equal(h.data.account_token_3, 'valid');
    assert.match(h.ui[0].message, /2\/3 成功.*附属号：2/);
    assert.doesNotMatch(h.ui[0].message, /Login expired/);
    const failed = host(t, multi, { settings, mock: [ok, () => { throw new Error('Login expired'); }] });
    await failed.source.settings.login_sub_accounts.callback();
    assert.equal(failed.requests.length, 2);
    assert.deepEqual(failed.delays, [500]);
    assert.match(failed.ui[0].message, /已停止.*1\/3.*结果未知/);
    assert.doesNotMatch(failed.ui[0].message, /Login expired/);
});

test('附属登录 401 冲突业务 210 立即停止', async t => {
    const h = host(t, multi, { settings, mock: [{
        status: 401, body: JSON.stringify({ code: '210', message: 'client restriction' }),
    }] });
    await h.source.settings.login_sub_accounts.callback();
    assert.equal(h.requests.length, 1);
    assert.deepEqual(h.delays, []);
    assert.match(h.ui[0].message, /受限.*0\/3/);
    assert.doesNotMatch(h.ui[0].message, /Login expired/);
});

test('主详情失败不取消独立弹窗查询，未创建多余的附号请求', async t => {
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const h = host(t, multi, { settings, data, mock: [pending, response({}, 503), collected] });
    const independent = slots(h);
    await assert.rejects(h.source.comic.loadInfo('sample'), /503/);
    release(no);
    assert.deepEqual(await independent, ['1']);
    assert.deepEqual(await slots(h), ['1']);
    assert.equal(h.requests.length, 3);
    assert.equal(h.requests.filter(r => r.url.endsWith('/query')).length, 2);
    assert.deepEqual(h.requests.map(r => r.headers.authorization),
        ['Token main-private', 'Token main-private', 'Token sub-private']);
});

test('无跟踪记录且配置损坏时清除连续旧槽及残留绑定', t => {
    const h = host(t, multi, {
        data: { account_token_0: 'main', account_token_1: 'legacy', account_binding_2: 'old' },
        settings: { sub_accounts: 'broken' },
    });
    h.source.settings.clear_sub_accounts.callback();
    assert.deepEqual(h.data, { account_token_0: 'main' });
});
