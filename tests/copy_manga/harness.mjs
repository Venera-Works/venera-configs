import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export const single = 'copy_manga';
export const multi = 'copy_manga_multi_accounts';
export const variants = [single, multi];
export const loginData = key => ({ [key === single ? 'token' : 'account_token_0']: 'main' });
const read = file => readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
const index = JSON.parse(read('index.json'));

export function boundSlot(slot, username, token) {
    return {
        ['account_token_' + slot]: token,
        ['account_binding_' + slot]: createHmac('sha256', token).update(username).digest('hex'),
    };
}

function bytes(buffer) {
    return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

const Convert = {
    encodeUtf8: text => bytes(Buffer.from(text)),
    decodeUtf8: value => Buffer.from(value).toString(),
    encodeBase64: value => Buffer.from(value).toString('base64'),
    decodeBase64: text => bytes(Buffer.from(text, 'base64')),
    sha256: value => bytes(createHash('sha256').update(Buffer.from(value)).digest()),
    hexEncode: value => Buffer.from(value).toString('hex'),
    hmacString: (key, value, hash) =>
        createHmac(hash, Buffer.from(key)).update(Buffer.from(value)).digest('hex'),
};

export function response(results, status = 200) {
    return { status, body: JSON.stringify({ results }) };
}

export function assertStaticContract(code) {
    assert.match(code, /^(?:\s*\/\/[^\n]*\n)*\s*class CopyManga extends ComicSource \{/);
    assert.doesNotMatch(code, /\b(?:import|export|require|module|exports|process|Buffer|__dirname|__filename|global|window|document|navigator|localStorage|XMLHttpRequest|HTMLElement)\b|node:/);
}

// Each load gets a new class (including static fields), clock, storage and mock queue.
// This VM emulates the host for the two trusted local scripts only.
export function host(t, key, {
    version = '1.6.0', now = 1700000000987, settings = {}, data = {}, mock = [],
    randomInt, onDelay, simulateCache = false, probe = false, code = read(key + '.js'),
} = {}) {
    data = structuredClone(data);
    settings = structuredClone(settings);
    const requests = [], unexpected = [], storage = [], cookies = [], ui = [], delays = [];
    const queue = Array.isArray(mock) ? [...mock] : null;
    let sequence = 0, uuid = 0;
    const clock = { now, advance(ms) { this.now += ms; } };
    class FakeDate extends Date {
        constructor(...args) { super(...(args.length ? args : [clock.now])); }
        static now() { return clock.now; }
    }
    class ComicSource {
        loadSetting(k) {
            storage.push(['setting', k]);
            const stored = Object.hasOwn(settings, k) ? settings[k] : undefined;
            const value = stored ?? this.settings?.[k]?.default;
            if (value == null) throw 'Setting not found: ' + k;
            return value;
        }
        loadData(k) {
            storage.push(['read', k]);
            return data[k] ?? null;
        }
        saveData(k, value) {
            storage.push(['write', k, value]);
            data[k] = value;
        }
        deleteData(k) {
            storage.push(['delete', k]);
            delete data[k];
        }
        get isLogged() { return !!this.loadData('account'); }
    }

    // Plus 6b6eda7 compares GET headers without authorization. Even a bypassed
    // request can write its successful response back into the five-second cache.
    const cache = new Map(), cacheHits = [], wire = [];
    async function sendRequest(method, url, headers = {}, body = null, extra) {
        const request = { method, url, headers: structuredClone(headers), body, extra };
        requests.push(request);
        const forwarded = structuredClone(request);
        const cacheable = simulateCache && method === 'GET';
        let fingerprint;
        if (cacheable) {
            const { authorization, 'cache-time': directive, ...comparable } = request.headers;
            fingerprint = JSON.stringify(Object.entries(comparable).sort());
            const cached = cache.get(url);
            delete forwarded.headers['cache-time'];
            if (cached?.fingerprint === fingerprint && directive === 'no') cache.delete(url);
            else if (cached?.fingerprint === fingerprint && clock.now - cached.time < 5000) {
                cacheHits.push(request);
                return structuredClone(cached.result);
            }
        }
        wire.push(forwarded);
        const handler = queue ? queue.shift() : mock;
        const result = typeof handler === 'function' ? await handler(forwarded) : handler;
        if (!result) {
            unexpected.push([method, url]);
            throw new Error('Unmocked request: ' + method + ' ' + url);
        }
        if (cacheable && result.status === 200) {
            cache.set(url, { fingerprint, time: clock.now, result: structuredClone(result) });
        }
        return result;
    }
    const Network = {
        sendRequest,
        get: (u, h, e) => sendRequest('GET', u, h, null, e),
        post: (u, h, b, e) => sendRequest('POST', u, h, b, e),
        put: (u, h, b, e) => sendRequest('PUT', u, h, b, e),
        delete: (u, h, e) => sendRequest('DELETE', u, h, null, e),
        getCookies(url) { cookies.push(['get', url]); return []; },
        setCookies(url, values) { cookies.push(['set', url, values]); },
        deleteCookies(url) { cookies.push(['delete', url]); },
    };
    async function fetch(url, options = {}) {
        const { status, body, headers } = await sendRequest(options.method ?? 'GET',
            url, options.headers, options.body);
        return {
            status, headers, ok: status >= 200 && status < 300,
            text: async () => body, json: async () => JSON.parse(body),
        };
    }
    const UI = {
        showDialog(title, message, buttons) { ui.push({ title, message, buttons }); },
        showMessage(message) { ui.push({ message }); },
    };
    // The metadata runtime permits random/UUID only. Remember attempts even if
    // the constructor or metadata getter catches the host's rejection.
    const conversions = [];
    const probeConvert = new Proxy(Object.create(null), {
        get: (_, method) => () => {
            const call = 'Convert.' + String(method);
            conversions.push(call);
            throw new Error('probeKey disallows ' + call);
        },
    });
    const context = vm.createContext({
        ComicSource, APP: { version }, Network, UI, fetch, Date: FakeDate,
        Convert: probe ? probeConvert : Convert,
        createUuid: () => '00000000-0000-4000-8000-' + String(++uuid).padStart(12, '0'),
        randomInt: randomInt ?? ((min, max) => min + sequence++ % (max - min)),
        setTimeout(fn, ms) {
            delays.push(ms);
            clock.advance(ms);
            if (onDelay) onDelay(fn, ms);
            else queueMicrotask(fn);
        },
    }, { codeGeneration: { strings: false, wasm: false } });
    const filename = key + '.js';
    if (probe) assertStaticContract(code);
    const source = vm.runInContext(code + '\n;new CopyManga()', context, { filename, timeout: 1000 });
    const { name, version: sourceVersion, minAppVersion, url } = source;
    const metadata = { key: source.key, name, version: sourceVersion, minAppVersion, url };
    assert.deepEqual(conversions, [], 'probeKey disallows ' + conversions.join(', '));
    assert.deepEqual({ requests, storage, cookies, ui, delays },
        { requests: [], storage: [], cookies: [], ui: [], delays: [] }, 'probeKey side effects');
    // Detect even requests swallowed by the source's fallback handlers.
    t.after(() => {
        assert.deepEqual(unexpected, []);
        if (queue) assert.equal(queue.length, 0, 'unused network fixtures');
    });
    return {
        source, metadata, data, settings, clock, requests, wire, cacheHits, storage, cookies, ui, delays,
        writes: () => storage.filter(([op]) => op === 'write' || op === 'delete'),
    };
}

export function probeKey(t, key) {
    const { metadata } = host(t, key, { probe: true });
    const fileName = key + '.js';
    const entry = index.find(item => item.key === key);
    // The source has a distinct catalogue display name for the multi-account source.
    assert.deepEqual(entry, {
        key, fileName, version: '1.5.1', name: key === single ? '拷贝漫画' : '拷贝漫画(多账号)',
    });
    assert.deepEqual(metadata, {
        key: entry.key, name: key === single ? entry.name : '拷贝漫画M',
        version: entry.version, minAppVersion: '1.6.0',
        url: 'https://cdn.jsdelivr.net/gh/Venera-Works/venera-configs@main/' + entry.fileName,
    });
    return metadata.key;
}
