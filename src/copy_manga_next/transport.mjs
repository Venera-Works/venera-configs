export class RequestId {
    // Detail-family endpoints (comic2, chapters, chapter2, roasts) consume the
    // request_id returned by the adoption marketing query3 endpoint. It is only
    // fetched for the mainland route (region=1), matching the official client.
    async resolveRequestId(ctx) {
        if (ctx.region === '0') return '';
        try {
            const userId = this.loadData('_user_id');
            let path = '/api/v2/adopr/query3/?ident=200100001&channels=2001%2C2007%2C2004%2C2010';
            if (userId) path += '&user_id=' + encodeURIComponent(userId);
            path += '&in_mainland=true&region=' + encodeURIComponent(ctx.region) + '&platform=3';
            const data = await this.request(ctx, 'marketing', path);
            const value = data.results?.request_id;
            if (typeof value === 'string' || Number.isSafeInteger(value)) return String(value);
        } catch (error) {
            if (!CopyManga.optionalFailure(error) && error.kind !== 'auth') throw error;
        }
        return '';
    }

    detailPath(ctx, id, requestId = '') {
        return '/api/v3/comic2/' + encodeURIComponent(id) +
            '?in_mainland=true&request_id=' + encodeURIComponent(requestId) + '&platform=3';
    }

    chapter2Path(ctx, id, epId, requestId = '') {
        return '/api/v3/comic/' + encodeURIComponent(id) + '/chapter2/' + encodeURIComponent(epId) +
            '?in_mainland=true&request_id=' + encodeURIComponent(requestId);
    }
}

export class Transport {
    static failure(kind, message) {
        return Object.assign(new Error(message), { kind });
    }

    static requireShape(valid) {
        if (!valid) throw CopyManga.failure('shape', '响应结构异常，请检查接口或稍后重试');
    }

    static optionalFailure(error) {
        return ['network', 'http', 'format', 'shape', 'business'].includes(error?.kind);
    }

    static isAccessLimit(error) {
        return ['restriction', 'rate', 'unknown210'].includes(error?.kind);
    }

    static parse210Response(body, { allowWait = false } = {}) {
        let data = body;
        if (typeof body === 'string') {
            try { data = JSON.parse(body); } catch { data = null; }
        }
        // Never echo server text. It may include credentials or a host replay marker.
        const messages = [data?.message, data?.results?.detail].filter(value => typeof value === 'string');
        if (messages.some(msg => CopyManga.clientRestrictionPatterns.some(pattern => pattern.test(msg)))) {
            throw CopyManga.failure('restriction', 'Client restriction: 服务端限制了当前客户端，请停止请求');
        }
        const pattern = /\bExpected available in\s+(\d+)\s+seconds?\b/i;
        const match = messages.map(msg => msg.match(pattern)).find(Boolean);
        if (!match) throw CopyManga.failure('unknown210', 'Unknown 210 response: 请求受限，未提供明确等待时间');
        const seconds = Number(match[1]);
        if (seconds > CopyManga.maxRateLimitWaitSeconds) {
            throw CopyManga.failure('rate', `Rate limit too long (${seconds} seconds): 等待时间超过上限`);
        }
        if (!allowWait || seconds < 1) throw CopyManga.failure('rate', `Rate limit: 请求受限（${seconds} 秒）`);
        return { seconds };
    }

    static classify(res, ctx, endpoint, options) {
        const { status, body } = res;
        let data = body;
        if (typeof body === 'string') {
            try { data = JSON.parse(body); } catch { data = undefined; }
        }
        const code = data?.code;
        if (status === 210 || code === 210 || code === '210') {
            const { seconds } = CopyManga.parse210Response(data, {
                allowWait: options.chapter === true && (status === 200 || status === 210),
            });
            throw Object.assign(CopyManga.failure('rate', 'Rate limit: 读章请求受限'), { seconds });
        }
        if (status === 401 || (status === 200 && (code === 401 || code === '401'))) {
            const authenticated = endpoint === 'api' || endpoint === 'detail';
            let message = '认证失败，请检查账号或登录状态';
            if (authenticated && ctx.token) {
                message = options.replay ? 'Login expired' : '主号登录已过期，请重新登录';
            }
            throw CopyManga.failure('auth', message);
        }
        if (status !== 200) {
            const value = Number.isInteger(status) ? status : 'unknown';
            throw CopyManga.failure('http', 'Invalid status code: ' + value);
        }
        if (code !== undefined && code !== 200 && code !== '200') {
            const number = typeof code === 'number' || typeof code === 'string' ? String(code) : '';
            throw CopyManga.failure('business', '业务请求失败' + (/^\d{1,5}$/.test(number) ? '（代码 ' + number + '）' : ''));
        }
        if (endpoint === 'web') return body;
        if (data === undefined || data === 'error') {
            throw CopyManga.failure('format', '服务端返回异常内容（非 JSON 或 error）');
        }
        CopyManga.requireShape(data && typeof data === 'object' && !Array.isArray(data));
        if (data.success === false || data.error) throw CopyManga.failure('business', '业务请求失败');
        if (options.form && endpoint !== 'login') {
            CopyManga.requireShape(data.results !== false &&
                (code !== undefined || data.results === true ||
                    (data.results && typeof data.results === 'object' && !Array.isArray(data.results))));
        } else {
            CopyManga.requireShape(data.results && typeof data.results === 'object' && !Array.isArray(data.results));
        }
        if (options.page) {
            const { list, total } = data.results;
            CopyManga.requireShape(Array.isArray(list) && Number.isSafeInteger(total) && total >= 0 &&
                list.every(item => item && typeof item === 'object' && !Array.isArray(item)));
        }
        return data;
    }

    checkDestination(ctx, endpoint) {
        if (endpoint === 'marketing' || endpoint === 'discovery' || endpoint === 'login' || endpoint === 'web') return;
        const host = String(ctx.api || '').replace(/^https:\/\//i, '').toLowerCase();
        const recommended = String(this.loadData('_recommended_api_host') || '').toLowerCase();
        if (!CopyManga.isValidApiHost(host) ||
            (host !== CopyManga.defaultApiUrl.toLowerCase() && host !== recommended)) {
            throw CopyManga.failure('destination', 'API 节点未受信，已停止请求');
        }
    }

    withPlatform(path) {
        if (/[?&]platform=/.test(path)) return path;
        return path + (path.includes('?') ? '&' : '?') + 'platform=3';
    }

    encodeForm(params) {
        return Object.entries(params).map(([key, value]) =>
            encodeURIComponent(key) + '=' + encodeURIComponent(String(value)).replace(/%20/g, '+')).join('&');
    }

    async request(ctx, endpoint, path, options = {}) {
        if (endpoint !== 'detail') return this.send(ctx, endpoint, path, options);
        const queue = this._detailQueue ??= { active: 0, waiting: [] };
        if (queue.active < 2) queue.active++;
        else await new Promise(resolve => queue.waiting.push(resolve));

        const { directory } = options;
        try {
            if (directory?.error) throw directory.error;
            const data = await this.send(ctx, endpoint, path, options);
            if (directory?.error) throw directory.error;
            if (directory) options.consumePage(data.results);
            return data;
        } catch (error) {
            if (directory && !directory.error) directory.error = error;
            throw error;
        } finally {
            if (queue.waiting.length) queue.waiting.shift()();
            else queue.active--;
        }
    }

    async send(ctx, endpoint, path, options) {
        const authenticated = endpoint === 'api' || endpoint === 'detail' ||
            endpoint === 'marketing' || endpoint === 'discovery';
        const token = authenticated ? ctx.token : null;
        this.checkContext(ctx);
        const bases = {
            api: ctx.api, detail: ctx.api, marketing: 'https://marketing.aiacgn.com',
            discovery: 'https://' + CopyManga.discoveryApiUrl, login: ctx.api, web: 'https://www.copy20.com',
        };
        const base = bases[endpoint];
        CopyManga.requireShape(typeof base === 'string' && /^\/[^/\\]/.test(path));
        if (token || options.form) this.checkDestination(ctx, endpoint);
        const headers = endpoint === 'web' ? {} : this.buildHeaders(ctx, token);
        let form;
        if (options.form) {
            const merged = { ...options.form, ...this.commonFormParams(ctx, token) };
            form = this.encodeForm(merged);
        }
        const url = base + this.withPlatform(path);
        let res;
        try {
            res = form === undefined ? await Network.get(url, headers)
                : await Network.post(url, headers, form);
        } catch {
            if (form !== undefined) throw CopyManga.failure('network', '请求结果未知，请先核实操作结果');
            this.checkContext(ctx);
            throw CopyManga.failure('network', '网络请求失败');
        }

        const memberWrite = endpoint === 'api' && form !== undefined;
        if (!memberWrite) this.checkContext(ctx);
        try {
            CopyManga.requireShape(res && Number.isInteger(res.status));
            const result = CopyManga.classify(res, ctx, endpoint, options);
            if (memberWrite) ctx.guard.confirmed = true;
            return result;
        } catch (error) {
            if (memberWrite && error.kind === 'auth') this.checkContext(ctx);
            if (form !== undefined && ['http', 'format', 'shape'].includes(error.kind)) {
                throw CopyManga.failure(error.kind, error.message + '，请求结果未知，请先核实操作结果');
            }
            if (CopyManga.isAccessLimit(error) && !error.seconds) ctx.guard.limit = error;
            throw error;
        }
    }
}

export class Routing {
    static apiHostPattern = /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/

    static isValidApiHost(host) {
        return typeof host === "string" && CopyManga.apiHostPattern.test(host);
    }

    get apiHost() {
        return this._runtimeBaseUrl || CopyManga.defaultApiUrl;
    }

    get apiUrl() {
        return `https://${this.apiHost}`;
    }

    get copyRegion() {
        return this.loadSetting('region') || CopyManga.defaultCopyRegion;
    }

    get imageQuality() {
        return this.loadSetting('image_quality') || CopyManga.defaultImageQuality;
    }

    init() {
        const cachedHost = this.loadData("_recommended_api_host");
        this._runtimeBaseUrl = CopyManga.isValidApiHost(cachedHost) ? cachedHost : null;
        this.author_path_word_dict = {};
        $COPY_initAccounts
        this.refreshAppApi().catch(message => UI.showMessage(message));
    }
}

export class Refresh {
    async refreshAppApi() {
        const seq = (this._refreshAppApiSeq || 0) + 1;
        this._refreshAppApiSeq = seq;
        const pending = this.withDeviceContext(async ctx => {
            let data;
            try {
                data = await this.request(ctx, 'discovery', '/api/v3/system/network2?platform=3');
            } catch (error) {
                if (CopyManga.optionalFailure(error) || error.kind === 'auth') return null;
                throw error;
            }
            this.checkContext(ctx);
            const first = Array.isArray(data.results.api) ? data.results.api[0] : null;
            const host = Array.isArray(first) ? first[0] : null;
            if (seq !== this._refreshAppApiSeq || !CopyManga.isValidApiHost(host)) return null;
            if (host !== this._runtimeBaseUrl) {
                this.saveData('_recommended_api_host', host);
                this._runtimeBaseUrl = host;
                if (ctx.api !== this.apiUrl) this.invalidateSession(ctx);
            }
            return host;
        });
        try {
            return await pending;
        } catch (message) {
            if (seq !== this._refreshAppApiSeq) return null;
            throw message;
        }
    }
}
