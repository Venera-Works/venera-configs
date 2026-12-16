import test from 'node:test';
import assert from 'node:assert/strict';
import { boundSlot, host, loginData, multi, probeKey, response, single, variants } from './harness.mjs';
import { api, book, cases, collected, detailMocks, mainChapters, episode, groupPage, info, item, observe, restricted, wait } from './fixtures.mjs';

const device = { _deviceinfo: 'info', _device: 'device', _pseudoid: 'pid' };
const node = name => response({ api: [[name]] });
const sub_accounts = JSON.stringify([
    { name: '附甲', username: 'alpha', password: 'dummy' },
    { name: '附乙', username: 'beta', password: 'dummy' },
]);

test('probeKey 拒绝构造期 Convert 调用，即使构造函数捕获异常', t => {
    for (const statement of [
        "Convert.encodeUtf8('test');",
        "try { Convert.encodeUtf8('test'); } catch {}",
    ]) {
        const code = 'class CopyManga extends ComicSource { constructor() { super(); ' + statement + ' } }';
        assert.throws(() => host(t, single, { code, probe: true }), /probeKey disallows Convert\.encodeUtf8/);
    }
});

test('probeKey 允许本地随机数与 UUID', t => {
    const code = 'class CopyManga extends ComicSource { key = createUuid(); name = String(randomInt(1, 2)); }';
    const { metadata } = host(t, single, { code, probe: true });
    assert.match(metadata.key, /^[0-9a-f-]{36}$/);
    assert.equal(metadata.name, '1');
});

test('loadSetting 仅在空值时回退，缺少值和默认值时报错', t => {
    const { source, settings } = host(t, single);
    for (const value of [false, 0, '']) {
        settings.region = value;
        assert.equal(source.loadSetting('region'), value);
    }
    for (const value of [null, undefined]) {
        settings.region = value;
        assert.equal(source.loadSetting('region'), '0');
    }
    assert.equal(source.loadSetting('auto_clear_device_info'), false);
    for (const key of ['clear_device_info', 'missing']) {
        assert.throws(() => source.loadSetting(key), error => error === 'Setting not found: ' + key);
    }
});

for (const key of variants) {
    test(key + ' 静态契约、probeKey、索引', t => assert.equal(probeKey(t, key), key));

    test(key + ' 3.1.1/85 秒级签名、匿名与登录', t => {
        const { source, settings, data, clock } = host(t, key, { data: device });
        const headers = structuredClone(source.headers);
        // Fixed HMAC-SHA256 vector from the original protocol, timestamp in seconds.
        assert.deepEqual(headers, {
            'User-Agent': 'COPY/3.1.1', deviceinfo: 'info', device: 'device', pseudoid: 'pid',
            platform: '1', referer: 'com.copymanga.app-3.1.1', version: '3.1.1', versionCode: '85',
            Accept: '*/*', region: '0', webp: '1', umstring: 'b4c89ca4104ea9a97750314d791520ac',
            'x-auth-timestamp': '1700000000', tapString: '1700000000',
            'x-auth-signature': '71d3a946e074dfd4df1ba057a3b99a264a7b056baab2f80fc00d350671838cee',
        });
        Object.assign(data, loginData(key));
        settings.region = '1';
        assert.deepEqual(structuredClone(source.headers), { ...headers, region: '1', authorization: 'Token main' });
        clock.advance(13);
        assert.equal(source.headers.tapString, '1700000001');
        assert.notEqual(source.headers['x-auth-signature'], headers['x-auth-signature']);
    });

    for (const scenario of cases) {
        test(key + ' ' + scenario.name, async t => {
            const { output, requests } = await observe(t, key, scenario);
            assert.deepEqual(output, scenario.expected);
            assert.deepEqual(requests.map(r => r.url), scenario.urls);
            assert.deepEqual(requests.map(r => r.method), scenario.urls.map(() => scenario.bodies ? 'POST' : 'GET'));
            if (scenario.bodies) assert.deepEqual(requests.map(r => r.body), scenario.bodies);
        });
    }

    test(key + ' 初始化从缓存恢复节点，刷新失败不覆盖', async t => {
        const { source, requests, data } = host(t, key, {
            data: { _recommended_api_host: 'cache.example', _detail_api_host: 'invalid/path' },
            mock: [response({}, 503)],
        });
        source.init();
        assert.equal(source.apiHost, 'cache.example');
        assert.equal(source.detailApiUrl, 'https://mapi.elfgjfghkk.club');
        assert.deepEqual(Object.keys(source.author_path_word_dict), []);
        if (key === multi) assert.equal(source._mergeState, null);
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(requests.map(r => r.url), [
            api + 'system/network2?platform=1',
        ]);
        assert.equal(data._recommended_api_host, 'cache.example');
        assert.equal(source.apiHost, 'cache.example');
    });

    test(key + ' 自定义优先、显式切换与清设备', async t => {
        const { source, data, ui, requests } = host(t, key, {
            settings: { base_url: ' custom.example ' }, data: device,
            mock: [node('first.example'), node('next.example')],
        });
        assert.equal(source.detailApiUrl, 'https://mapi.elfgjfghkk.club');
        data._detail_api_host = 'detail.example';
        assert.equal(source.detailApiUrl, 'https://mapi.elfgjfghkk.club');
        assert.equal(data._detail_api_host, 'detail.example');
        const refresh = source.settings.refresh_api_url.callback;
        await refresh();
        assert.equal(source.apiHost, 'custom.example');
        assert.equal(data._recommended_api_host, 'first.example');
        assert.equal(data._device, 'device');
        assert.equal(ui[0].buttons[1].text, '使用推荐节点');
        ui[0].buttons[1].callback();
        assert.equal(data._prefer_recommended_api, true);
        assert.equal(source.apiHost, 'first.example');
        await refresh();
        assert.equal(source.apiHost, 'next.example');
        assert.equal(ui[2].buttons[1].text, '切回自定义节点');
        ui[2].buttons[1].callback();
        assert.equal(source.apiHost, 'custom.example');
        assert.equal('_prefer_recommended_api' in data, false);
        ui[0].buttons[1].callback(); // stale dialog
        assert.equal(source.apiHost, 'custom.example');
        await source.settings.clear_device_info.callback();
        assert.deepEqual(data, { _recommended_api_host: 'next.example', _detail_api_host: 'detail.example' });
        assert.deepEqual(requests.map(r => r.url), Array(2).fill(api + 'system/network2?platform=1'));
    });

    test(key + ' 逆序刷新、非法节点及网页搜索路由', async t => {
        let release;
        const pending = new Promise(resolve => { release = resolve; });
        const { source, data, requests } = host(t, key, {
            mock: [pending, node('latest.example'), node('bad/url'),
                { status: 200, body: 'const countApi = "/new/search"' }, response({ list: [], total: 0 })],
            settings: { base_url: 'https://bad', search_api: 'webAPI' },
        });
        assert.equal(source.apiHost, 'api.copy202602.com');
        const old = source.refreshAppApi();
        assert.equal(await source.refreshAppApi(), 'latest.example');
        release(node('stale.example'));
        assert.equal(await old, null);
        assert.equal(await source.refreshAppApi(), null);
        assert.equal(data._recommended_api_host, 'latest.example');
        assert.equal(requests.length, 3);
        await source.search.load('a', [], 1);
        assert.equal(requests[3].url, 'https://www.copy20.com/search');
        assert.equal(requests.at(-1).url, 'https://latest.example/new/search?limit=30&offset=0&q=a&q_type=');
    });

    test(key + ' 不再按宿主版本合并分组', async t => {
        const { source } = host(t, key, { data: loginData(key), version: '1.2.9', mock: detailMocks });
        source.author_path_word_dict = {};
        const { chapters } = await source.comic.loadInfo('sample');
        assert.deepEqual([...chapters.keys()], ['正文', '番外']);
        assert.deepEqual([...chapters.values()].flatMap(group => [...group.keys()]), [...mainChapters, '3']);
    });

    test(key + ' 一个分组失败后其他分组不再翻页', async t => {
        let release;
        const later = new Promise(resolve => { release = resolve; });
        const { source, requests } = host(t, key, {
            data: loginData(key), mock: [info, collected, response({}, 503), later],
        });
        source.author_path_word_dict = {};
        await assert.rejects(source.comic.loadInfo('sample'), /^Invalid status code: 503$/);
        release(groupPage('extra', 201));
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(requests.filter(r => r.url.includes('/group/')).length, 2);
        assert.ok(requests.every(r => !r.url.includes('offset=100')));
    });

    test(key + ' HTTP 210 允许等待 1–60 秒，重签后读章', async t => {
        const { source, requests, delays } = host(t, key, { mock: [wait(1), wait(60), episode()] });
        assert.equal((await source.comic.loadEp('sample', 'ep')).images[0], 'a.c1500x.webp');
        assert.deepEqual(delays, [1000, 60000]);
        assert.deepEqual(requests.map(r => r.headers.tapString), ['1700000000', '1700000001', '1700000061']);
    });

    for (const [name, mock, pattern, waits] of [
        ['重试上限', [wait(2), wait(2), wait(2)], /^Rate limit retry exhausted after 3 attempts:/, [2000, 2000]],
        ['超时', [wait(61)], /^Rate limit too long \(61 seconds\)/, []],
        ['零秒', [wait(0)], /^Rate limit:/, []],
        ['客户端限制优先、禁止回显原文', [restricted], /^Client restriction: 服务端限制了当前客户端/, []],
    ]) {
        test(key + ' HTTP 210 ' + name, async t => {
            const { source, delays } = host(t, key, { mock });
            await assert.rejects(source.comic.loadEp('sample', 'ep'), error => {
                assert.match(error, pattern);
                if (mock[0] === restricted) assert.doesNotMatch(error, /Login expired|xxx/i);
                return true;
            });
            assert.deepEqual(delays, waits);
        });
    }
}

test('单号临时设备只清理一次，操作内固定设备和凭据，跨操作重新生成', async t => {
    const { source, requests, data, writes } = host(t, single, {
        settings: { auto_clear_device_info: true }, data: { ...device, token: 'old' },
        mock: [wait(1), episode(), episode()],
    });
    await assert.rejects(source.withDeviceContext(identity => {
        data.token = 'new';
        assert.equal(source.buildHeaders(identity).authorization, 'Token old');
    }), /已变更/);
    assert.deepEqual(writes(), Object.keys(device).map(k => ['delete', k]));
    await source.comic.loadEp('a', 'b');
    await source.comic.loadEp('a', 'b');
    const [first, retry, next] = requests.map(r => r.headers);
    for (const field of ['device', 'deviceinfo', 'pseudoid']) {
        assert.equal(retry[field], first[field]);
        assert.notEqual(next[field], first[field]);
    }
    assert.equal(first.authorization, 'Token new');
    assert.equal(writes().length, 3);
    assert.deepEqual(data, { token: 'new' });
});

test('单号登录、单文件夹收藏增删及登出', async t => {
    const { source, data, requests } = host(t, single, { mock: [
        response({ token: 'main' }), info, response({}), info, response({}), response({ list: [{ comic: book }], total: 1 }),
    ] });
    assert.equal(await source.account.login('test', 'dummy'), 'ok');
    assert.equal(data.token, 'main');
    assert.equal(source.favorites.multiFolder, false);
    for (const adding of [true, false]) {
        assert.equal(await source.favorites.addOrDelFavorite('sample', null, adding), 'ok');
        assert.equal(requests.at(-1).body, `comic_id=uid&is_collect=${+adding}&authorization=Token%20main`);
    }
    assert.deepEqual(structuredClone(await source.favorites.loadComics(1)), { comics: [item], maxPage: 1 });
    source.account.logout();
    assert.equal('token' in data, false);
});

test('多号主附登录、帮助与清理分离，设备持久化', async t => {
    const { source, data, requests, ui, writes } = host(t, multi, {
        settings: { sub_accounts, auto_clear_device_info: true },
        mock: ['main', 'first', 'second'].map(token => response({ token })),
    });
    assert.deepEqual(Object.keys(source.settings), ['help', 'favorites_ordering', 'region', 'image_quality',
        'search_api', 'base_url', 'clear_device_info', 'refresh_api_url', 'sub_accounts',
        'login_sub_accounts', 'clear_sub_accounts']);
    source.settings.help.callback();
    assert.equal(ui[0].title, '拷贝漫画多账号帮助');
    assert.equal(await source.account.login('primary', 'dummy'), 'ok');
    await source.settings.login_sub_accounts.callback();
    assert.equal(ui[1].message, '附属账号登录: 2/2 成功');
    assert.deepEqual(requests.map(r => r.body.split('&')[0]), ['username=primary', 'username=alpha', 'username=beta']);
    assert.deepEqual([data.account_token_0, data.account_token_1, data.account_token_2], ['main', 'first', 'second']);
    assert.equal(source.headers.authorization, 'Token main');
    assert.ok(requests.every(r => !('authorization' in r.headers)));
    for (const field of ['device', 'deviceinfo', 'pseudoid']) {
        assert.ok(data['_' + field]);
        assert.ok(requests.every(r => r.headers[field] === data['_' + field]));
        assert.equal(writes().filter(([, k]) => k === '_' + field).length, 1);
    }
    source.account.logout();
    assert.equal('account_token_0' in data, false);
    assert.equal(data.account_token_1, 'first');
    source.settings.clear_sub_accounts.callback();
    assert.deepEqual(Object.keys(data).sort(), Object.keys(device).sort());
});

test('多号文件夹、收藏归属、全部只读及指定账号操作', async t => {
    const { source, requests } = host(t, multi, {
        settings: { sub_accounts },
        data: { account_token_0: 'main', ...boundSlot(1, 'alpha', 'first'), ...boundSlot(2, 'beta', 'second') },
        mock: [collected, response({ collect: null }), collected, info, response({}),
            response({ list: [book], total: 1 }), response({ list: [], total: 0 }), restricted],
    });
    const f = source.favorites;
    assert.equal(f.multiFolder, true);
    assert.equal(f.singleFolderForSingleComic, true);
    const { folders, favorited } = await f.loadFolders('sample');
    assert.deepEqual(structuredClone([...folders]), [['-1', '全部'], ['0', '主号'], ['1', '附甲'], ['2', '附乙']]);
    assert.deepEqual([...favorited], ['0', '2']);
    assert.deepEqual(requests.map(r => r.headers.authorization), ['Token main', 'Token first', 'Token second']);
    for (const adding of [true, false]) {
        await assert.rejects(f.addOrDelFavorite('sample', '-1', adding), /无法收藏到'全部'/);
    }
    assert.equal(await f.addOrDelFavorite('sample', '1', true), 'ok');
    assert.equal(requests.at(-1).body, 'comic_id=uid&is_collect=1&authorization=Token%20first');
    assert.deepEqual(structuredClone(await f.loadComics(1, '0')), { comics: [item], maxPage: 1 });
    assert.equal(requests.at(-1).headers.authorization, 'Token main');
    await f.loadComics(1, '2');
    assert.equal(requests.at(-1).headers.authorization, 'Token second');
    await assert.rejects(source._checkFavoriteAccounts('sample'), /^Client restriction:/);
    assert.equal(requests.length, 8);
});

test('附号登录遇客户端限制停止，保留已成功的凭据', async t => {
    const { source, data, ui, requests } = host(t, multi, {
        settings: { sub_accounts: JSON.stringify([...JSON.parse(sub_accounts), { name: '附丙' }]) },
        mock: [response({ token: 'first' }), restricted],
    });
    await source.settings.login_sub_accounts.callback();
    assert.equal(data.account_token_1, 'first');
    assert.equal('account_token_2' in data, false);
    assert.equal(requests.length, 2);
    assert.equal(ui.length, 1);
    assert.match(ui[0].message, /^附属账号登录受限（已成功 1\/3）：Client restriction:/);
    assert.doesNotMatch(ui[0].message, /Login expired/);
});
