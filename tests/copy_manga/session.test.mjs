import test from 'node:test';
import assert from 'node:assert/strict';
import { boundSlot, host, loginData, multi, response, single, variants } from './harness.mjs';
import { api, cases, collected, detail, episode, info, restricted } from './fixtures.mjs';

const tokenKey = key => key === single ? 'token' : 'account_token_0';
const empty = response({ list: [], total: 0 });
const node = name => response({ api: [[name]] });
const accounts = [
    { name: '附甲', username: 'a+&=/', password: '示例+/&=' },
    { name: '附乙', username: 'other', password: 'dummy' },
];
const subs = { sub_accounts: JSON.stringify(accounts) };
const data = { ...loginData(multi), ...boundSlot(1, accounts[0].username, 'first'),
    ...boundSlot(2, accounts[1].username, 'second') };

function pending() {
    let release;
    const promise = new Promise(resolve => { release = resolve; });
    return { promise, release };
}

for (const key of variants) {
    test(key + ' 冷启候选和后台推荐不改变已登录首页、搜索和会员线路', async t => {
        const { source, requests, settings, data } = host(t, key, {
            data: { ...loginData(key), _recommended_api_host: 'cache.example' },
            mock: [response({}, 503), empty, node('recommend.example'), empty, ...cases[0].mock, empty],
        });
        source.init();
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(data._recommended_api_host, 'cache.example');
        await source.favorites.loadComics(1, '0');
        await source.refreshAppApi();
        assert.equal(data._recommended_api_host, 'recommend.example');
        await source.favorites.loadComics(1, '0');
        settings.base_url = 'api.copy202602.com';
        await source.explore[0].load();
        await source.search.load('sample', [], 1);
        assert.equal(requests.length, 6);
        assert.ok(requests.every(r => r.url.startsWith(api)));
        assert.deepEqual(requests.map(r => r.headers.authorization),
            [undefined, 'Token main', undefined, 'Token main', 'Token main', 'Token main']);
    });

    test(key + ' 匿名推荐可用于公开搜索，登录和会员写入各只发一次到默认域', async t => {
        const { source, requests } = host(t, key, {
            mock: [node('public.example'), empty, response({ token: 'new' }), empty, info, response({})],
        });
        await source.refreshAppApi();
        await source.search.load('test', [], 1);
        assert.equal(await source.account.login('sample', 'dummy'), 'ok');
        await source.favorites.loadComics(1, '0');
        await source.favorites.addOrDelFavorite('sample', '0', true);
        assert.deepEqual(requests.map(r => new URL(r.url).hostname), [
            'api.copy202602.com', 'public.example', 'api.copy202602.com',
            'api.copy202602.com', 'mapi.elfgjfghkk.club', 'api.copy202602.com',
        ]);
        assert.equal(requests[1].body, null);
        assert.deepEqual(requests.map(r => r.headers.authorization),
            [undefined, undefined, undefined, 'Token new', 'Token new', 'Token new']);
        assert.deepEqual(requests.filter(r => r.method === 'POST').map(r => r.url),
            [api + 'login', api + 'member/collect/comic']);
    });

    test(key + ' 推荐更新不使进行中的登录和收藏写入失效', async t => {
        const login = pending();
        const save = pending();
        const { source, requests } = host(t, key, {
            mock: [login.promise, node('first.example'), info, save.promise, node('second.example')],
        });
        const loggingIn = source.account.login('sample', 'dummy');
        await source.refreshAppApi();
        login.release(response({ token: 'ok' }));
        assert.equal(await loggingIn, 'ok');
        const adding = source.favorites.addOrDelFavorite('sample', '0', true);
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(requests.at(-1).url, api + 'member/collect/comic');
        await source.refreshAppApi();
        save.release(response({}));
        assert.equal(await adding, 'ok');
        assert.deepEqual(requests.map(r => r.method), ['POST', 'GET', 'GET', 'POST', 'GET']);
        assert.ok(requests.every(r => r.url.startsWith(api) || r.url.startsWith(detail)));
        assert.equal(requests[3].headers.authorization, 'Token ok');
    });

    test(key + ' 显式选择未知推荐后可从刷新回调恢复，210 不重发', async t => {
        const { source, requests, ui, data, settings } = host(t, key, {
            settings: { base_url: 'custom.example' }, data: loginData(key),
            mock: [node('candidate.example'), restricted, empty, restricted],
        });
        const refresh = source.settings.refresh_api_url.callback;
        await refresh();
        ui[0].buttons[1].callback();
        await assert.rejects(source.account.login('a', 'b'), /恢复默认节点/);
        settings.base_url = 'api.copy202602.com';
        await assert.rejects(source.favorites.loadComics(1, '0'), /恢复默认节点/);
        assert.equal(requests.length, 1);
        await refresh();
        const dialog = ui.at(-1);
        assert.match(dialog.message, /Client restriction/);
        assert.equal(dialog.buttons[1].text, '恢复默认节点');
        dialog.buttons[1].callback();
        assert.equal(requests.length, 2);
        assert.equal(data._recommended_api_host, 'candidate.example');
        assert.equal(data._prefer_recommended_api, undefined);
        assert.equal(settings.base_url, 'api.copy202602.com');
        await source.favorites.loadComics(1, '0');
        await assert.rejects(source.comic.sendComment('x', 'uid', 'text'), /^Client restriction:/);
        assert.deepEqual(requests.map(r => r.method), ['GET', 'GET', 'GET', 'POST']);
        assert.ok(requests.every(r => r.url.startsWith(api)));
    });

    test(key + ' 旧详情覆盖保留并提示一次，直接走默认详情节点', async t => {
        const { source, requests, ui, data } = host(t, key, {
            data: { ...loginData(key), _detail_api_host: 'old.example' },
            mock: [episode(), info, response({})],
        });
        await source.comic.loadEp('sample', 'ep');
        await source.favorites.addOrDelFavorite('sample', '0', true);
        assert.equal(ui.length, 1);
        assert.match(ui[0].message, /详情节点未受信.*默认详情节点/);
        assert.doesNotMatch(ui[0].message, /_detail_api_host/);
        assert.equal(data._detail_api_host, 'old.example');
        assert.deepEqual(requests.map(r => r.url), [
            detail + 'comic/sample/chapter/ep?platform=1',
            detail + 'comic2/sample?in_mainland=true&request_id=', api + 'member/collect/comic',
        ]);
        assert.ok(requests.every(r => r.headers.authorization === 'Token main'));
    });

    test(key + ' 登出、清设备、改线路均阻止晚到登录写盘', async t => {
        for (const change of ['logout', 'device', 'replaceDevice', 'region', 'base_url', 'detail']) {
            const { promise, release } = pending();
            const { source, settings, data, requests } = host(t, key, { data: loginData(key), mock: [promise] });
            const old = source.account.login('a', 'b');
            if (change === 'logout') source.account.logout();
            if (change === 'device') await source.settings.clear_device_info.callback();
            if (change === 'replaceDevice') data._device = 'other';
            if (change === 'region') settings.region = '1';
            if (change === 'base_url') settings.base_url = 'new.example';
            if (change === 'detail') data._detail_api_host = 'detail.example';
            release(response({ token: 'late' }));
            await assert.rejects(old, /已变更/);
            assert.equal(data[tokenKey(key)], change === 'logout' ? undefined : 'main');
            assert.equal(requests.length, 1);
        }
    });

    test(key + ' 并发登录以最后发起的操作为准', async t => {
        const { promise, release } = pending();
        const { source, data, requests } = host(t, key, {
            data: loginData(key), mock: [promise, response({ token: 'latest' })],
        });
        const old = source.account.login('old', 'dummy');
        assert.equal(await source.account.login('new', 'dummy'), 'ok');
        release(response({ token: 'late' }));
        await assert.rejects(old, /已变更/);
        assert.equal(data[tokenKey(key)], 'latest');
        assert.ok(requests.every(r => !r.headers.authorization));
    });

    test(key + ' 自定义、推荐、详情覆盖均不自动授予凭据权限', async t => {
        const { source, data, settings, requests, ui } = host(t, key, {
            data: { ...loginData(key), _detail_api_host: 'other.example' },
            settings: { base_url: 'custom.example' }, mock: [node('new.example')],
        });
        await assert.rejects(source.account.login('a', 'b'), /未受信.*恢复默认/);
        await assert.rejects(source.search.load('a', [], 1), /未受信/);
        await assert.rejects(source.favorites.addOrDelFavorite('a', '0', true), /未受信/);
        await source.settings.refresh_api_url.callback();
        ui[0].buttons[1].callback();
        assert.equal(source.apiHost, 'new.example');
        await assert.rejects(source.comic.sendComment('a', 'b', 'x'), /未受信/);
        await assert.rejects(source.account.login('a', 'b'), /未受信/);
        await assert.rejects(source.favorites.addOrDelFavorite('a', '0', true), /未受信/);
        assert.equal(data._detail_api_host, 'other.example');
        assert.equal(settings.base_url, 'custom.example');
        assert.equal(requests.length, 1);
        assert.equal(requests[0].headers.authorization, undefined);
    });

    test(key + ' 刷新中清设备不复写推荐缓存，写收藏中切换节点不再 POST', async t => {
        const refresh = pending();
        const detail = pending();
        const { source, requests, settings, data } = host(t, key, {
            data: loginData(key), mock: [refresh.promise, detail.promise],
        });
        const loading = source.refreshAppApi();
        source.clearDeviceInfo();
        refresh.release(node('late.example'));
        await assert.rejects(loading, /已变更/);
        assert.ok(!data._recommended_api_host);
        const adding = source.favorites.addOrDelFavorite('a', '0', true);
        await new Promise(resolve => setImmediate(resolve));
        settings.base_url = 'changed.example';
        detail.release(info);
        await assert.rejects(adding, /已变更/);
        assert.deepEqual(requests.map(r => r.method), ['GET', 'GET']);
    });

    test(key + ' 网页搜索懒加载，只用合法相对路径，所有网页请求匿名', async t => {
        const { source, requests } = host(t, key, {
            data: loginData(key), settings: { search_api: 'webAPI' },
            mock: [{ status: 200, body: 'const countApi = "//other.example/path"' }, empty,
                { status: 200, body: 'const countApi = "/api/new"' }, empty, empty],
        });
        for (let i = 0; i < 3; i++) await source.search.load('a', [], 1);
        assert.deepEqual(requests.map(r => new URL(r.url).pathname),
            ['/search', '/api/kb/web/searchb/comics', '/search', '/api/new', '/api/new']);
        assert.ok(requests.every(r => !r.headers.authorization && !r.url.includes('other.example')));
    });

    test(key + ' 仅允许可重放回调的主号 401 发出重登标记', async t => {
        const denied = response({}, 401);
        const { source } = host(t, key, { data: loginData(key),
            mock: [denied, denied, denied, denied, denied, denied, { status: 200, body: '{"code":"401"}' }] });
        await assert.rejects(source.account.login('a', 'b'), /^认证失败/);
        await assert.rejects(source.search.load('a', [], 1), /^主号登录已过期/);
        await assert.rejects(source.comic.loadEp('a', 'b'), /^主号登录已过期/);
        await assert.rejects(source.favorites.loadComics(1, '0'), /^Login expired$/);
        await assert.rejects(source.favorites.addOrDelFavorite('a', '0', false), /^Login expired$/);
        await assert.rejects(source.comic.sendComment('a', 'b', 'c'), /^Login expired$/);
        await assert.rejects(source.comic.sendChapterComment('a', 'b', 'c'), /^Login expired$/);
    });
}

test('附号绑定通过真实登录回调建立，重排或旧槽无凭证时不猜绑、不删除', async t => {
    const { source, settings, data, requests } = host(t, multi, {
        settings: subs, data: { ...loginData(multi), account_token_1: 'legacy' },
        mock: [response({ token: 'first' }), response({ token: 'second' }), empty],
    });
    await assert.rejects(source.favorites.loadComics(1, '1'), /归属未确认/);
    assert.equal(data.account_token_1, 'legacy');
    await source.settings.login_sub_accounts.callback();
    const fields = Object.fromEntries(new URLSearchParams(requests[0].body));
    assert.equal(fields.username, accounts[0].username);
    assert.equal(Buffer.from(fields.password, 'base64').toString(), accounts[0].password + '-' + fields.salt);
    assert.equal(fields.authorization, 'Token ');
    assert.ok(requests.every(r => !r.headers.authorization));
    assert.equal(data.account_binding_1, boundSlot(1, accounts[0].username, 'first').account_binding_1);
    assert.ok(!JSON.stringify(data).includes('a+&=/'));
    await source.favorites.loadComics(1, '1');
    assert.equal(requests.at(-1).headers.authorization, 'Token first');
    settings.sub_accounts = JSON.stringify([...accounts].reverse());
    await assert.rejects(source.favorites.loadComics(1, '1'), /归属未确认/);
    await assert.rejects(source.favorites.addOrDelFavorite('x', '2', false), /归属未确认/);
    assert.equal(requests.length, 3);
    assert.equal(data.account_token_2, 'second');
});

test('附号登录期间调整配置不写旧槽、不继续下一号', async t => {
    const { promise, release } = pending();
    const h = host(t, multi, { data, settings: subs, mock: [promise] });
    const login = h.source.settings.login_sub_accounts.callback();
    h.settings.sub_accounts = JSON.stringify([...accounts].reverse());
    release(response({ token: 'late' }));
    await login;
    assert.equal(h.requests.length, 1);
    assert.match(h.ui[0].message, /已变更/);
    assert.equal(h.data.account_token_1, 'first');
    assert.equal(h.data.account_binding_1, data.account_binding_1);
});

test('附号收藏营销匿名，详情和写入绑定同一附号并逐次重签', async t => {
    const token = 'a+b&c=/';
    const h = host(t, multi, {
        data: { ...data, ...boundSlot(1, accounts[0].username, token) },
        settings: { ...subs, region: '1' },
        mock: [response({ request_id: 'sample&x=1' }), () => {
            h.clock.advance(1000);
            return response({ comic: { uuid: 'id=&+/' } });
        }, response({})],
    });
    await h.source.favorites.addOrDelFavorite('x', '1', true);
    const [marketing, get, post] = h.requests;
    assert.ok(!marketing.headers.authorization);
    assert.match(get.url, /request_id=sample%26x%3D1$/);
    assert.equal(get.headers.authorization, 'Token ' + token);
    assert.equal(post.headers.authorization, get.headers.authorization);
    assert.notEqual(post.headers['x-auth-signature'], get.headers['x-auth-signature']);
    assert.equal(post.headers.device, get.headers.device);
    assert.deepEqual(Object.fromEntries(new URLSearchParams(post.body)),
        { comic_id: 'id=&+/', is_collect: '1', authorization: 'Token ' + token });
});

test('附号 401 对查询和全部收藏单独提示，其他账号仍可读', async t => {
    const denied = response({}, 401);
    const h = host(t, multi, { settings: subs, data, mock: [collected, denied, collected, empty, denied, empty] });
    const { favorited } = await h.source.favorites.loadFolders('sample');
    assert.deepEqual([...favorited], ['0', '2']);
    await h.source.favorites.loadComics(1, '-1');
    assert.equal(h.ui.length, 2);
    assert.ok(h.ui.every(call => /^附属号 1/.test(call.message) && !call.message.includes('Login expired')));
});
