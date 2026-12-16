export class RequestId {
    // Only comic2 consumes the optional marketing identifier.
    async detailPath(ctx, id) {
        if (ctx.token) this.checkDestination(ctx, 'detail');
        let requestId = '';
        if (ctx.region !== '0') {
            try {
                const data = await this.request(ctx, 'marketing', '/api/v2/adopr/query3/?format=json&ident=200100001');
                const value = data.results.request_id;
                if (typeof value === 'string' || Number.isSafeInteger(value)) requestId = value;
            } catch (error) {
                if (!CopyManga.optionalFailure(error) && error.kind !== 'auth') throw error;
            }
        }
        return '/api/v3/comic2/' + encodeURIComponent(id) +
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
                if (ctx.slot) message = `附属号 ${ctx.slot} 登录已过期，请重新登录附属账号`;
                else message = options.replay ? 'Login expired' : '主号登录已过期，请重新登录';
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
        // Discovery is a routing hint, never proof of authority to receive credentials.
        if (endpoint === 'detail') {
            if (ctx.detail !== 'https://' + CopyManga.defaultDetailApiUrl) {
                throw CopyManga.failure('destination', '详情节点未受信，已停止请求');
            }
        } else if (ctx.accountApi.toLowerCase() !== 'https://' + CopyManga.defaultApiUrl) {
            const reset = this.customApiHost
                ? '请将「自定义 API 地址」恢复默认值 ' + CopyManga.defaultApiUrl
                : '请在「刷新推荐 API 节点」中选择「恢复默认节点」';
            const clearPreference = this.customApiHost && this.prefersRecommendedApi
                ? '，再在「刷新推荐 API 节点」中选择「恢复默认节点」' : '';
            throw CopyManga.failure('destination', 'API 节点未受信，' + reset + clearPreference);
        }
    }

    // Transfer the released permit directly to the oldest waiter. Backoff is
    // outside this method, so a sleeping chapter never holds a detail permit.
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
            // Stop queued siblings before releasing the permit, including on a malformed page.
            if (directory && !directory.error) directory.error = error;
            throw error;
        } finally {
            if (queue.waiting.length) queue.waiting.shift()();
            else queue.active--;
        }
    }

    async send(ctx, endpoint, path, options) {
        const token = endpoint === 'api' || endpoint === 'detail' ? ctx.token : null;
        if (endpoint === 'web' || endpoint === 'webSearch' || (endpoint === 'api' && !token && !options.form)) {
            ctx.guard.publicApi = true;
        }
        this.checkContext(ctx);
        const bases = {
            api: token || options.form ? ctx.accountApi : ctx.api,
            detail: ctx.detail, login: ctx.accountApi, webSearch: ctx.api,
            discovery: 'https://' + CopyManga.defaultApiUrl,
            marketing: 'https://marketing.aiacgn.com', web: 'https://www.copy20.com',
        };
        const base = bases[endpoint];
        CopyManga.requireShape(typeof base === 'string' && /^\/[^/\\]/.test(path));
        if (endpoint === 'detail') this.notifyDetailOverride();
        if (token || options.form) this.checkDestination(ctx, endpoint);
        const headers = endpoint === 'web' ? {} : this.buildHeaders(ctx, token);
        // Plus may write back GET responses even after a bypass and does not
        // include authorization in its cache comparison. Bypass on every read.
        if (!options.form && ['api', 'detail', 'webSearch'].includes(endpoint)) {
            headers['cache-time'] = 'no';
        }
        let form;
        if (options.form) {
            headers['Content-Type'] = 'application/x-www-form-urlencoded;charset=utf-8';
            form = Object.entries(options.form).map(([key, value]) =>
                encodeURIComponent(key) + '=' + encodeURIComponent(value)).join('&');
        }
        let res;
        try {
            res = form === undefined ? await Network.get(base + path, headers)
                : await Network.post(base + path, headers, form);
        } catch {
            if (form !== undefined) throw CopyManga.failure('network', '请求结果未知，请先核实操作结果');
            this.checkContext(ctx);
            throw CopyManga.failure('network', '网络请求失败');
        }

        // A confirmed member write has already happened. It has no local login
        // state to commit. Only the original session may request a host replay.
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

    get customApiHost() {
        const raw = this.loadSetting('base_url');
        const configured = typeof raw === "string" ? raw.trim() : "";
        return CopyManga.isValidApiHost(configured) &&
            configured.toLowerCase() !== CopyManga.defaultApiUrl.toLowerCase() ? configured : null;
    }

    get prefersRecommendedApi() {
        return this.loadData("_prefer_recommended_api") === true;
    }

    get apiHost() {
        const custom = this.customApiHost;
        if (custom && !this.prefersRecommendedApi) return custom;
        return this._runtimeBaseUrl || custom || CopyManga.defaultApiUrl;
    }

    get apiUrl() {
        return `https://${this.apiHost}`;
    }

    // Automatic discovery affects public requests only. An explicit choice is
    // checked as selected, never silently replaced after a failed request.
    get accountApiUrl() {
        return (this.customApiHost || this.prefersRecommendedApi)
            ? this.apiUrl : 'https://' + CopyManga.defaultApiUrl;
    }

    get detailApiUrl() {
        return 'https://' + CopyManga.defaultDetailApiUrl;
    }

    notifyDetailOverride() {
        const host = this.loadData('_detail_api_host');
        if (!host || String(host).toLowerCase() === CopyManga.defaultDetailApiUrl ||
            host === this._notifiedDetailHost) return;
        this._notifiedDetailHost = host;
        UI.showMessage('旧详情节点未受信，已保留原配置并使用默认详情节点 ' + CopyManga.defaultDetailApiUrl);
    }

    get copyRegion() {
        return this.loadSetting('region') || CopyManga.defaultCopyRegion
    }

    get imageQuality() {
        return this.loadSetting('image_quality') || CopyManga.defaultImageQuality
    }

    init() {
        const cachedHost = this.loadData("_recommended_api_host");
        this._runtimeBaseUrl = CopyManga.isValidApiHost(cachedHost) ? cachedHost : null;
        // 用于储存 { 作者名 : 英文参数 }
        this.author_path_word_dict = {}
        $COPY_initAccounts
        this.refreshAppApi().catch(message => UI.showMessage(message));
    }
}

export class Refresh {
    async refreshSearchApi(ctx) {
        if (!ctx) return this.withDeviceContext(current => this.refreshSearchApi(current));
        if (ctx.search !== 'webAPI') return CopyManga.searchApi;
        if (this._webPath) return this._webPath;
        try {
            const html = await this.request(ctx, 'web', '/search');
            this.checkContext(ctx);
            const path = typeof html === 'string' && html.match(/const\s+countApi\s*=\s*"([^"]+)"/)?.[1];
            if (path && /^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\/?$/.test(path)) this._webPath = path;
        } catch (error) {
            if (!CopyManga.optionalFailure(error) && error.kind !== 'auth') throw error;
        }
        return this._webPath || CopyManga.searchApi;
    }

    async refreshAppApi() {
        const seq = (this._refreshAppApiSeq || 0) + 1;
        this._refreshAppApiSeq = seq;
        const pending = this.withDeviceContext(async ctx => {
            let data;
            try {
                data = await this.request(ctx, 'discovery', '/api/v3/system/network2?platform=1');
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
                if (ctx.accountApi !== this.accountApiUrl) this.invalidateSession(ctx);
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
