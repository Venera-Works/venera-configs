import test from 'node:test';
import assert from 'node:assert/strict';
import { host, loginData, multi, single } from './harness.mjs';
import { cases, observe, restricted, wait } from './fixtures.mjs';

for (const scenario of cases) {
    test('双源差分 ' + scenario.name, async t => {
        const baseline = await observe(t, single, scenario);
        assert.deepEqual(await observe(t, multi, scenario), baseline);
    });
}

test('双源差分 匿名、主号与时间变化后的签名', t => {
    function trace(key) {
        const { source, data, clock } = host(t, key);
        const anonymous = source.headers;
        Object.assign(data, loginData(key));
        const logged = source.headers;
        clock.advance(2000);
        return structuredClone([anonymous, logged, source.headers]);
    }
    assert.deepEqual(trace(single), trace(multi));
});

test('双源差分 210 解析、限制优先、分类与无效正文', t => {
    function trace(key) {
        const { source } = host(t, key);
        return [null, 'bad json', '{}', restricted.body, wait(1).body, wait(60).body,
            wait(61).body, { message: 'unknown' }].flatMap(body =>
            [{}, { allowWait: true }, { allowWait: false }].map(options => {
                try {
                    return structuredClone(source.constructor.parse210Response(body, options));
                } catch (error) {
                    assert.ok(['restriction', 'rate', 'unknown210'].includes(error.kind));
                    return { kind: error.kind, message: error.message };
                }
            }));
    }
    assert.deepEqual(trace(single), trace(multi));
});
