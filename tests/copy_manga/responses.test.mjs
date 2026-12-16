import test from 'node:test';
import assert from 'node:assert/strict';
import { boundSlot, host, loginData, multi, response, variants } from './harness.mjs';
import { collected, episode, groupPage, info } from './fixtures.mjs';

const json = (code, extra = {}) => ({ status: 200, body: JSON.stringify({ code, ...extra }) });
const restricted = code => json(code, {
    message: 'Expected available in 3 seconds',
    results: { detail: 'client restriction Login expired secret-value' },
});

for (const key of variants) {
    test(key + ' 评论 HTTP 与业务 210 一致，限制优先且不重发', async t => {
        const { source, requests, delays } = host(t, key, {
            data: loginData(key), mock: [restricted(210), restricted('210'), { ...restricted(210), status: 210 }],
        });
        for (let i = 1; i <= 3; i++) {
            await assert.rejects(source.comic.sendComment('sample', 'uid', 'test'), error => {
                assert.match(error, /^Client restriction:/);
                assert.doesNotMatch(error, /Login expired|secret-value/i);
                return true;
            });
            assert.equal(requests.length, i);
        }
        assert.deepEqual(delays, []);
    });

    test(key + ' HTTP 200 裸 error、HTML、结构异常与合法空搜索', async t => {
        const { source } = host(t, key, {
            mock: ['error', '<html>Login expired</html>'].map(body =>
                ({ status: 200, body, headers: { 'content-type': 'text/html' } }))
                .concat(response({}), response({ list: [], total: 0 })),
        });
        const search = () => source.search.load('test', [], 1);
        await assert.rejects(search(), /^服务端返回异常内容/);
        await assert.rejects(search(), /^服务端返回异常内容/);
        await assert.rejects(search(), /^响应结构异常/);
        assert.deepEqual(structuredClone(await search()), { comics: [], maxPage: 1 });
    });

    test(key + ' 登录原始输入与 Base64 可逆、无模板换行、无旧凭据', async t => {
        const { source, requests } = host(t, key, {
            data: loginData(key), randomInt: min => min, mock: [response({ token: 'dummy' })],
        });
        const username = ' a+b&c=/%\n';
        await source.account.login(username, '\u0bff');
        const { headers, body } = requests[0];
        assert.ok(!('authorization' in headers));
        assert.doesNotMatch(body, /[\r\n+]/);
        const fields = Object.fromEntries(new URLSearchParams(body));
        assert.deepEqual(fields, {
            username, password: Buffer.from('\u0bff-1000').toString('base64'), salt: '1000', authorization: 'Token ',
        });
        assert.match(body, /%2B%2F.*%3D&salt=/);
    });

    test(key + ' 大陆线路仅详情消费营销请求，分组与读章不额外取号', async t => {
        const { source, requests } = host(t, key, {
            data: loginData(key), settings: { region: '1' },
            mock: [response({ request_id: 'mock-id' }), info, collected, groupPage('1'), groupPage('2'), episode()],
        });
        await source.comic.loadInfo('sample');
        await source.comic.loadEp('sample', 'ep');
        const urls = requests.map(r => r.url);
        assert.deepEqual(urls.flatMap((url, i) => url.includes('/adopr/query3/') ? [i] : []), [0]);
        assert.ok(!('authorization' in requests[0].headers));
        assert.match(urls[1], /in_mainland=true&request_id=mock-id$/);
        assert.equal(urls.filter(url => url.includes('mock-id')).length, 1);
        for (const i of [3, 4, 5]) assert.doesNotMatch(urls[i], /request_id/);
    });
}

test('附属号独立拉取 401 指明槽位，不触发主号重登', async t => {
    const data = { account_token_0: 'main', ...boundSlot(1, 'sub-user', 'sub') };
    const settings = { sub_accounts: JSON.stringify([{ name: '附号', username: 'sub-user' }]) };
    const { source, requests } = host(t, multi, { settings, data, mock: [response({}, 401)] });
    await assert.rejects(source.favorites.loadComics(1, '1'), error => {
        assert.match(error, /^附属号 1 登录已过期/);
        assert.doesNotMatch(error, /Login expired/);
        return true;
    });
    assert.equal(requests[0].headers.authorization, 'Token sub');
});
