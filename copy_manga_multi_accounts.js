// Generated from src/copy_manga/ by node scripts/build-copy-manga.mjs. Do not edit.
class CopyManga extends ComicSource {

    name = "拷贝漫画M"

    key = "copy_manga_multi_accounts"

    version = "1.5.1"

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/Venera-Works/venera-configs@main/copy_manga_multi_accounts.js"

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

    invalidateSession(ctx) {
        this._sessionVersion = (this._sessionVersion || 0) + 1;
        this._clearFavorites?.();
        if (ctx) {
            ctx.version = this._sessionVersion;
            ctx.main = this.loadData('account_token_0');
            ctx.route = this.routeStamp();
            ctx.accounts = this.accountStamp;
        }
    }

    routeStamp() {
        return JSON.stringify([this.accountApiUrl, this.loadSetting('base_url'), this.prefersRecommendedApi,
            this.loadData('_detail_api_host'), this.copyRegion, this.temporaryDevice]);
    }

    sessionContext() {
        const device = this.deviceIdentity();
        const token = this.loadData('account_token_0');
        const ctx = {
            ...device, guard: {}, main: token, token, slot: 0, version: this._sessionVersion || 0,
            api: this.apiUrl, accountApi: this.accountApiUrl, detail: this.detailApiUrl, region: this.copyRegion,
            search: this.loadSetting('search_api'), route: this.routeStamp(), accounts: this.accountStamp,
        };
        this.observeFavorites?.(ctx);
        return ctx;
    }

    checkContext(ctx) {
        if (ctx.guard.limit) throw ctx.guard.limit;
        if ((ctx.guard.publicApi && ctx.api !== this.apiUrl) ||
            (ctx.guard.search && ctx.search !== this.loadSetting('search_api')) ||
            (ctx.guard.ordering && ctx.guard.ordering !== (this.loadSetting('favorites_ordering') || '-datetime_updated')) ||
            (ctx.guard.accounts && ctx.accounts !== this.accountStamp) ||
            ctx.guard.query?.invalidated ||
            (ctx.guard.merge && ctx.guard.merge !== this._mergeState) ||
            (ctx.guard.favorites && ctx.guard.favorites !== this._favoriteScope) ||
            ctx.version !== (this._sessionVersion || 0) || ctx.route !== this.routeStamp() ||
            ctx.main !== this.loadData('account_token_0') ||
            (!this.temporaryDevice && (ctx.device !== this.loadData('_device') ||
                ctx.deviceinfo !== this.loadData('_deviceinfo') || ctx.pseudoid !== this.loadData('_pseudoid'))) ||
            (ctx.slot && ctx.token !== this.loadData('account_token_' + ctx.slot))) {
            throw CopyManga.failure('stale', '账号、设备或线路已变更，已停止本次操作');
        }
    }

    async withDeviceContext(fn) {
        let ctx;
        try {
            ctx = this.sessionContext();
            const result = await fn(ctx);
            if (!ctx.guard.confirmed) this.checkContext(ctx);
            return result;
        } catch (error) {
            // Transport errors use local messages, never the server's text.
            if (error?.kind === 'auth' && ctx) {
                try { this.checkContext(ctx); } catch (stale) { throw stale.message; }
            }
            if (error?.kind) throw error.message;
            if (typeof error === 'string') throw error;
            throw '响应结构异常，请稍后重试';
        } finally {
            ctx?.guard.releaseQuery?.();
        }
    }

    get headers() {
        const ctx = this.sessionContext();
        if (ctx.token) this.checkDestination(ctx, 'api');
        return this.buildHeaders(ctx);
    }

    buildHeaders(ctx, token = ctx.token) {
        let secret = "Z2dteHpxa2pqcndtYnB0YXN0bHNsYjIwMjUuMDUuMjI=";

        let now = new Date(Date.now());
        let ts = Math.floor(now.getTime() / 1000).toString();

        if (!token) {
            token = "";
        } else {
            token = " " + token;
        }

        let sig = Convert.hmacString(
            Convert.decodeBase64(secret),
            Convert.encodeUtf8(ts),
            "sha256"
        );

        let headers = {
            "User-Agent": `COPY/${CopyManga.copyAppVersion}`,
            "deviceinfo": ctx.deviceinfo,
            "platform": "1",
            "referer": `com.copymanga.app-${CopyManga.copyAppVersion}`,
            "version": CopyManga.copyAppVersion,
            "device": ctx.device,
            "pseudoid": ctx.pseudoid,
            "Accept": "*/*",
            "region": ctx.region,
            "umstring": "b4c89ca4104ea9a97750314d791520ac",
            "webp": "1",
            "versionCode": CopyManga.copyAppVersionCode,
            "x-auth-timestamp": ts,
            "tapString": ts,
            "x-auth-signature": sig,
        };
        if (token) headers["authorization"] = `Token${token}`;
        return headers;
    }

    static copyAppVersion = "3.1.1"

    static copyAppVersionCode = "85"

    static maxRateLimitWaitSeconds = 60

    static clientRestrictionPatterns = [
        /更新最新\s*app/i, /破解版本/, /破解版/, /正版/, /等待\s*1\s*小[時时]/, /client restriction/i
    ]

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

    get imageHeaders() {
        return {
            "User-Agent": `COPY/${CopyManga.copyAppVersion}`,
        };
    }

    static defaultCopyRegion = "0"

    static defaultImageQuality = "1500"

    static defaultApiUrl = 'api.copy202602.com'

    static defaultDetailApiUrl = 'mapi.elfgjfghkk.club'

    static searchApi = "/api/kb/web/searchb/comics"

    get deviceinfo() {
        let info = this.loadData("_deviceinfo");
        if (!info) {
            info = CopyManga.generateDeviceInfo();
            this.saveData("_deviceinfo", info);
        }
        return info;
    }

    get device() {
        let dev = this.loadData("_device");
        if (!dev) {
            dev = CopyManga.generateDevice();
            this.saveData("_device", dev);
        }
        return dev;
    }

    get pseudoid() {
        let pid = this.loadData("_pseudoid");
        if (!pid) {
            pid = CopyManga.generatePseudoid();
            this.saveData("_pseudoid", pid);
        }
        return pid;
    }

    static generateDeviceInfo() {
        return `${randomInt(1000000, 9999999)}V-${randomInt(1000, 9999)}`;
    }

    static generateDevice() {
        function randCharA() {
            return String.fromCharCode(65 + randomInt(0, 25));
        }
        function randDigit() {
            return String.fromCharCode(48 + randomInt(0, 9));
        }
        return (
            randCharA() +
            randCharA() +
            randDigit() +
            randCharA() + "." +
            randDigit() +
            randDigit() +
            randDigit() +
            randDigit() +
            randDigit() +
            randDigit() + "." +
            randDigit() +
            randDigit() +
            randDigit()
        );
    }

    static generatePseudoid() {
        const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
        let pseudoid = '';
        for (let i = 0; i < 16; i++) {
            pseudoid += chars.charAt(randomInt(0, chars.length - 1));
        }
        return pseudoid;
    }

    clearDeviceInfo() {
        this.invalidateSession();
        this.deleteData("_deviceinfo");
        this.deleteData("_device");
        this.deleteData("_pseudoid");
    }

    deviceIdentity() {
        return { deviceinfo: this.deviceinfo, device: this.device, pseudoid: this.pseudoid };
    }

    get accountStamp() {
        const raw = this.loadSetting('sub_accounts') || '[]';
        let count = 0;
        try { const parsed = JSON.parse(raw); if (Array.isArray(parsed)) count = parsed.length; } catch {}
        const identities = [];
        for (let i = 1; i <= count; i++) {
            const token = this.loadData('account_token_' + i);
            const binding = this.loadData('account_binding_' + i);
            identities.push([token, binding]);
            if (token || binding) this._observedSlots = Math.max(this._observedSlots || 0, i);
        }
        return Convert.hexEncode(Convert.sha256(Convert.encodeUtf8(JSON.stringify([raw, identities]))));
    }

    knownSlotCount(includeConfigured = false) {
        const saved = this.loadData('_sub_account_max_slot');
        const known = Math.max(Number.isSafeInteger(saved) ? saved : 0, this._observedSlots || 0);
        if (!includeConfigured) return known;
        let list;
        try { list = JSON.parse(this.loadSetting('sub_accounts') || '[]'); } catch {}
        let count = Math.max(known, Array.isArray(list) ? list.length : 0);
        // Pre-tracking installs may still have a contiguous tail after the
        // configured list shrank. The host exposes lookups, not key enumeration.
        while (this.loadData('account_token_' + (count + 1)) != null ||
            this.loadData('account_binding_' + (count + 1)) != null) count++;
        return count;
    }

    subAccounts() {
        let list;
        try { list = JSON.parse(this.loadSetting('sub_accounts') || '[]'); } catch {}
        if (!Array.isArray(list) || !list.every(account => typeof account?.name === 'string')) {
            throw '附属账号列表格式错误，请检查设置';
        }
        return list;
    }

    // Bind a successful login to its username without storing another username or password.
    accountProof(username, token) {
        return Convert.hmacString(Convert.encodeUtf8(token), Convert.encodeUtf8(username), 'sha256');
    }

    // Cache invalidation only. Never use these digests to select credentials.
    cacheOwner(username, token) {
        return {
            name: typeof username === 'string' && username
                ? Convert.hexEncode(Convert.sha256(Convert.encodeUtf8(username))) : null,
            credential: this.accountProof('favorite-owner', token),
        };
    }

    rememberMain(username, token) {
        // Plus saves account[0] *after* the JS login callback returns.
        this._mainOwner = token ? this.cacheOwner(username, token) : null;
    }

    mainOwner(token) {
        if (!token) return null;
        if (this._mainOwner === undefined) {
            const account = this.loadData('account');
            this.rememberMain(Array.isArray(account) ? account[0] : null, token);
        }
        const current = this.cacheOwner(null, token);
        return this._mainOwner?.credential === current.credential ? this._mainOwner : current;
    }

    selectAccount(ctx, folder) {
        if (String(folder) !== '0') ctx.guard.accounts = true;
        this.checkContext(ctx);
        if (String(folder) === '0') return ctx;
        const slot = Number(folder);
        const account = this.subAccounts()[slot - 1];
        if (!Number.isSafeInteger(slot) || slot < 1 || !account || String(slot) !== String(folder)) {
            throw CopyManga.failure('account', '附属账号不存在，请刷新文件夹');
        }
        const token = this.loadData('account_token_' + slot);
        if (token && (!account.username || typeof account.username !== 'string' ||
            this.loadData('account_binding_' + slot) !== this.accountProof(account.username, token))) {
            throw CopyManga.failure('binding', `附属号 ${slot} 归属未确认，请重新登录附属账号`);
        }
        return { ...ctx, slot, token, owner: token ? this.cacheOwner(account.username, token) : null };
    }

    accountsForRead(ctx) {
        const accounts = ctx.token ? [ctx] : [];
        for (let slot = 1, n = this.subAccounts().length; slot <= n; slot++) {
            try {
                const selected = this.selectAccount(ctx, slot);
                if (selected.token) accounts.push(selected);
            } catch (error) {
                if (error.kind !== 'binding') throw error;
                UI.showMessage(error.message);
            }
        }
        ctx.favoriteScope.owners = accounts.map(account => account.owner);
        return accounts;
    }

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
        this._clearFavorites();
        this.refreshAppApi().catch(message => UI.showMessage(message));
    }

    account = {
        login: (username, password) => {
            this.invalidateSession();
            return this.withDeviceContext(async ctx => {
                const token = await this.loginToken(ctx, username, password);
                this.checkContext(ctx);
                this.saveData('account_token_0', token);
                this.rememberMain?.(username, token);
                this.invalidateSession(ctx);
                return 'ok';
            });
        },
        logout: () => {
            this.invalidateSession();
            this.deleteData('account_token_0');
            this.rememberMain?.(null, null);
        },
        registerWebsite: null
    }

    async loginToken(ctx, username, password) {
        const salt = randomInt(1000, 9999);
        const encoded = Convert.encodeBase64(Convert.encodeUtf8(password + '-' + salt));
        const data = await this.request(ctx, 'login', '/api/v3/login', {
            form: { username, password: encoded, salt, authorization: 'Token ' }
        });
        const token = data.results?.token;
        CopyManga.requireShape(typeof token === 'string' && !!token.trim() && !/[\r\n]/.test(token));
        return token;
    }

    async changeFavorite(ctx, comicId, isAdding) {
        if (!ctx.token) throw '未登录';
        this.checkDestination(ctx, 'api');
        const path = await this.detailPath(ctx, comicId);
        const data = await this.request(ctx, 'detail', path, { replay: true });
        const uuid = data.results?.comic?.uuid;
        CopyManga.requireShape(typeof uuid === 'string' && !!uuid.trim());
        this.checkContext(ctx);
        this.invalidateComic?.(ctx, comicId);
        try {
            await this.request(ctx, 'api', '/api/v3/member/collect/comic', {
                replay: true, form: {
                    comic_id: uuid, is_collect: isAdding ? 1 : 0, authorization: 'Token ' + ctx.token,
                },
            });
        } finally {
            // Cleanup must neither turn a confirmed write into failure nor mask
            // the original error when its outcome is unknown.
            try { this.invalidateComic?.(ctx, comicId); } catch {}
        }
        return 'ok';
    }

    async singleFavorites(ctx, page) {
        const ordering = this.loadSetting('favorites_ordering') || '-datetime_updated';
        ctx.guard.ordering = ordering;
        return CopyManga.comicPage(await this.favoritePage(ctx, page, ordering));
    }

    async favoritePage(ctx, page, ordering, replay = true) {
        if (!ctx.token) throw '未登录';
        const path = '/api/v3/member/collect/comics?' + CopyManga.pageParams(page) +
            '&free_type=1&ordering=' + encodeURIComponent(ordering);
        const data = await this.request(ctx, 'api', path, { replay, page: true });
        CopyManga.requireShape(data.results.list.every(item => {
            const comic = item.comic ?? item;
            return comic.path_word && comic.name;
        }));
        return data.results;
    }

    static pageSizes = { comics: 30, comments: 20, chapters: 100 }

    static pageParams(page, kind = 'comics') {
        const size = CopyManga.pageSizes[kind];
        return `limit=${size}&offset=${(page - 1) * size}`;
    }

    static pageCount(total, kind = 'comics') {
        return Math.max(1, Math.ceil(total / CopyManga.pageSizes[kind]));
    }

    static comicCard(item, mode = 'list') {
        const comic = item?.comic ?? item;
        CopyManga.requireShape(comic?.path_word && comic.name);
        const authors = Array.isArray(comic.author) ? comic.author : [];
        const author = authors[0]?.name ?? null;
        const card = {
            id: comic.path_word, title: comic.name, subTitle: author, cover: comic.cover,
            tags: (comic.theme ?? []).map(tag => tag.name),
        };
        if (mode === 'home') return card;
        if (mode === 'category' && item.sort != null) {
            const arrow = item.rise_sort > 0 ? '▲' : item.rise_sort < 0 ? '▽' : '-';
            const byline = authors.length > 1 ? `${author} 等${authors.length}位` : author;
            card.description = `${item.sort} ${arrow}\n${byline}\n🔥${(item.popular / 10000).toFixed(1)}W`;
        } else {
            card.description = comic.datetime_updated;
        }
        return card;
    }

    static comicPage({ list, total }, mode = 'list') {
        return {
            comics: list.map(item => CopyManga.comicCard(item, mode)),
            maxPage: CopyManga.pageCount(total),
        };
    }

    /// explore pages
    explore = [
        {
            title: "拷贝漫画M",
            type: "singlePageWithMultiPart",
            load: () => this.withDeviceContext(async ctx => {
                const data = await this.request(ctx, 'api', '/api/v3/h5/homeIndex2');

                const parseComic = item => CopyManga.comicCard(item, 'home');
                let res = {}
                res["推荐"] = data["results"]["recComics"]["list"].map(parseComic)
                res["热门"] = data["results"]["hotComics"].map(parseComic)
                res["最新"] = data["results"]["newComics"].map(parseComic)
                res["完结"] = data["results"]["finishComics"]["list"].map(parseComic)
                res["今日排行"] = data["results"]["rankDayComics"]["list"].map(parseComic)
                res["本周排行"] = data["results"]["rankWeekComics"]["list"].map(parseComic)
                res["本月排行"] = data["results"]["rankMonthComics"]["list"].map(parseComic)

                if (Object.values(res).every(list => list.length === 0)) {
                    throw CopyManga.failure('emptyHome', '首页所有栏目均为空，请检查节点或稍后重试');
                }
                return res
            })
        }
    ]

    static category_param_dict = {
        "全部": "",
        "愛情": "aiqing",
        "歡樂向": "huanlexiang",
        "冒險": "maoxian",
        "奇幻": "qihuan",
        "百合": "baihe",
        "校园": "xiaoyuan",
        "科幻": "kehuan",
        "東方": "dongfang",
        "耽美": "danmei",
        "生活": "shenghuo",
        "格鬥": "gedou",
        "轻小说": "qingxiaoshuo",
        "悬疑": "xuanyi",
        "其他": "qita",
        "神鬼": "shengui",
        "职场": "zhichang",
        "TL": "teenslove",
        "萌系": "mengxi",
        "治愈": "zhiyu",
        "長條": "changtiao",
        "四格": "sige",
        "节操": "jiecao",
        "舰娘": "jianniang",
        "竞技": "jingji",
        "搞笑": "gaoxiao",
        "伪娘": "weiniang",
        "热血": "rexue",
        "励志": "lizhi",
        "性转换": "xingzhuanhuan",
        "彩色": "COLOR",
        "後宮": "hougong",
        "美食": "meishi",
        "侦探": "zhentan",
        "AA": "aa",
        "音乐舞蹈": "yinyuewudao",
        "魔幻": "mohuan",
        "战争": "zhanzheng",
        "历史": "lishi",
        "异世界": "yishijie",
        "惊悚": "jingsong",
        "机战": "jizhan",
        "都市": "dushi",
        "穿越": "chuanyue",
        "恐怖": "kongbu",
        "C100": "comiket100",
        "重生": "chongsheng",
        "C99": "comiket99",
        "C101": "comiket101",
        "C97": "comiket97",
        "C96": "comiket96",
        "生存": "shengcun",
        "宅系": "zhaixi",
        "武侠": "wuxia",
        "C98": "C98",
        "C95": "comiket95",
        "FATE": "fate",
        "转生": "zhuansheng",
        "無修正": "Uncensored",
        "仙侠": "xianxia",
        "LoveLive": "loveLive"
    }

    category = {
        title: "拷贝漫画M",
        parts: [
            {
                name: "拷贝漫画M",
                type: "fixed",
                categories: ["排行"],
                categoryParams: ["ranking"],
                itemType: "category"
            },
            {
                name: "主题",
                type: "fixed",
                categories: Object.keys(CopyManga.category_param_dict),
                categoryParams: Object.values(CopyManga.category_param_dict),
                itemType: "category"
            }
        ]
    }

    categoryComics = {
        load: (category, param, options, page) => this.withDeviceContext(async ctx => {
            let category_url;
            // 分类-排行
            if (category === "排行" || param === "ranking") {
                category_url = `/api/v3/ranks?${CopyManga.pageParams(page)}&_update=true&type=1&audience_type=${options[0]}&date_type=${options[1]}`
            } else {
                // 分类-主题
                if (category !== undefined && category !== null) {
                    // 若传入category，则转化为对应param
                    param = CopyManga.category_param_dict[category] || "";
                }
                options = options.map(e => e.replace("*", "-"))
                category_url = `/api/v3/comics?${CopyManga.pageParams(page)}&ordering=${options[1]}&theme=${param}&top=${options[0]}`
            }

            const data = await this.request(ctx, 'api', category_url, { page: true });

            return CopyManga.comicPage(data.results, 'category');
        }),
        optionList: [
            {
                options: [
                    "-全部",
                    "japan-日漫",
                    "korea-韩漫",
                    "west-美漫",
                    "finish-已完结"
                ],
                notShowWhen: null,
                showWhen: Object.keys(CopyManga.category_param_dict)
            },
            {
                options: [
                    "*datetime_updated-时间倒序",
                    "datetime_updated-时间正序",
                    "*popular-热度倒序",
                    "popular-热度正序",
                ],
                notShowWhen: null,
                showWhen: Object.keys(CopyManga.category_param_dict)
            },
            {
                options: [
                    "male-男频",
                    "female-女频"
                ],
                notShowWhen: null,
                showWhen: ["排行"]
            },
            {
                options: [
                    "day-上升最快",
                    "week-最近7天",
                    "month-最近30天",
                    "total-總榜單"
                ],
                notShowWhen: null,
                showWhen: ["排行"]
            }
        ]
    }

    search = {
        load: (keyword, options, page) => this.withDeviceContext(async ctx => {
            ctx.guard.search = true;
            let author;
            if (keyword.startsWith("作者:")) {
                author = keyword.substring("作者:".length).trim();
            }
            let path;
            let endpoint = 'api';
            const params = CopyManga.pageParams(page);
            if (author && this.author_path_word_dict?.[author]) {
                path = '/api/v3/comics?' + params + '&ordering=-datetime_updated&author=' +
                    encodeURIComponent(this.author_path_word_dict[author]);
            } else {
                if (ctx.search === 'webAPI') endpoint = 'webSearch';
                const base = endpoint === 'webSearch' ? await this.refreshSearchApi(ctx) : '/api/v3/search/comic';
                path = base + '?' + params + '&q=' + encodeURIComponent(keyword) +
                    '&q_type=' + encodeURIComponent(options?.[0] || '');
            }
            const data = await this.request(ctx, endpoint, path, { page: true });

            return CopyManga.comicPage(data.results, 'list');
        }),
        optionList: [
            {
                type: "select",
                options: [
                    "-全部",
                    "name-名称",
                    "author-作者",
                    "local-汉化组"
                ],
                label: "搜索选项"
            }
        ]
    }

    favorites = {
        multiFolder: true,
        singleFolderForSingleComic: true,
        loadFolders: comicId => this.withDeviceContext(async ctx => {
            ctx.guard.accounts = true;
            const folders = new Map([['-1', '全部'], ['0', '主号']]);
            this.subAccounts().forEach((account, i) => folders.set(String(i + 1), account.name));
            const favorited = comicId ? await this._checkFavoriteAccounts(comicId, ctx, true) : [];
            return { folders, favorited };
        }),
        addOrDelFavorite: (comicId, folderId, isAdding) => this.withDeviceContext(ctx => {
            if (String(folderId) === '-1') throw "无法收藏到'全部'";
            return this.changeFavorite(this.selectAccount(ctx, folderId), comicId, isAdding);
        }),
        loadComics: (page, folder) => this.withDeviceContext(ctx => {
            if (String(folder) === '-1') return this._loadAllFavorites(ctx, page);
            return this.singleFavorites(this.selectAccount(ctx, folder), page);
        })
    }

    async favoriteStatus(ctx, id) {
        return (await this._checkFavoriteAccounts(id, ctx)).length > 0;
    }

    _clearFavorites() {
        this._mergeState = null;
        this._favoriteScope = null;
    }

    // Only the current session owns a cache. No token or password in cache keys.
    observeFavorites(ctx) {
        ctx.owner = this.mainOwner(ctx.token);
        const stamp = JSON.stringify([ctx.version, ctx.route, ctx.accounts, ctx.device, ctx.deviceinfo, ctx.pseudoid,
            ctx.owner]);
        if (this._favoriteScope?.stamp !== stamp) {
            this._clearFavorites();
            this._favoriteScope = {
                stamp, owners: [], readers: new Map(), pending: new Map(), results: new Map(),
            };
        }
        ctx.favoriteScope = this._favoriteScope;
    }

    invalidateComic(ctx, comicId) {
        // Both the writer and cache participants were identified before their
        // requests. Completion requires no storage reads, even after re-login.
        const scope = this._favoriteScope;
        if (!scope) return;
        if (scope !== ctx.favoriteScope && !scope.owners.some(owner =>
            owner.name && ctx.owner.name ? owner.name === ctx.owner.name
                : owner.credential === ctx.owner.credential)) return;

        this._mergeState = null;
        const epoch = scope.readers.get(comicId);
        if (epoch) epoch.invalidated = true;
        scope.readers.delete(comicId);
        scope.pending.delete(comicId);
        scope.results.delete(comicId);
    }

    // A detail can still be loading its directory after a partial query, expiry
    // or eviction. Its lifetime is independent of both the cache and the fetch.
    trackFavoriteRead(ctx, comicId) {
        const readers = ctx.favoriteScope.readers;
        let epoch = readers.get(comicId);
        if (!epoch) {
            epoch = { active: 0, invalidated: false };
            readers.set(comicId, epoch);
        }
        epoch.active++;
        ctx.guard.query = epoch;
        ctx.guard.releaseQuery = () => {
            if (--epoch.active === 0 && readers.get(comicId) === epoch) readers.delete(comicId);
        };
    }

    async _checkFavoriteAccounts(comicId, ctx, replay = false) {
        if (!ctx) return this.withDeviceContext(current => this._checkFavoriteAccounts(comicId, current));
        const scope = ctx.favoriteScope;
        ctx.guard.favorites = scope;
        ctx.guard.accounts = true;
        this.checkContext(ctx);
        this.trackFavoriteRead(ctx, comicId);
        const cached = scope.results.get(comicId);
        if (cached && Date.now() < cached.until) {
            return cached.slots.slice();
        }
        scope.results.delete(comicId);

        let entry = scope.pending.get(comicId);
        if (!entry) {
            entry = {};
            entry.work = this.queryAccounts(ctx, comicId).then(({ slots, complete }) => {
                this.checkContext(ctx);
                if (complete) {
                    if (scope.results.size >= 128) scope.results.delete(scope.results.keys().next().value);
                    entry.slots = slots;
                    entry.until = Date.now() + 10000;
                    scope.results.set(comicId, entry);
                }
                return slots;
            }).finally(() => {
                if (scope.pending.get(comicId) === entry) scope.pending.delete(comicId);
                delete entry.work;
            });
            scope.pending.set(comicId, entry);
        }
        try {
            const slots = await entry.work;
            this.checkContext(ctx);
            return slots.slice();
        } catch (error) {
            // Only the folder callback is allowed to ask for a host replay.
            this.checkContext(ctx);
            if (replay && error.kind === 'auth' && ctx.token) {
                throw CopyManga.failure('auth', 'Login expired');
            }
            throw error;
        }
    }

    async queryAccounts(ctx, comicId) {
        const slots = [];
        let complete = true;
        for (const account of this.accountsForRead(ctx)) {
            try {
                const data = await this.request(account, 'detail',
                    '/api/v3/comic2/' + encodeURIComponent(comicId) + '/query');
                CopyManga.requireShape(Object.prototype.hasOwnProperty.call(data.results, 'collect'));
                if (data.results.collect != null) slots.push(String(account.slot));
            } catch (error) {
                complete = false;
                if (account.slot && error.kind === 'auth') UI.showMessage(error.message);
                else if (!CopyManga.optionalFailure(error)) throw error;
            }
        }
        return { slots, complete };
    }

    async _loadAllFavorites(ctx, page) {
        CopyManga.requireShape(Number.isSafeInteger(page) && page > 0);
        ctx.guard.accounts = true;
        ctx.guard.favorites = ctx.favoriteScope;
        this.checkContext(ctx);
        let state = this._mergeState;
        // Page one is the host's refresh signal. Concurrent copies share one refresh.
        if (!state || (page === 1 && !state.pending.has(1))) {
            const accounts = this.accountsForRead(ctx);
            if (!accounts.length) throw '没有可用账号，请先登录';
            state = {
                streams: accounts.map(({ slot }) => ({ slot, page: 0, list: [], index: 0, done: false, uuids: new Set(), repeats: 0 })),
                comics: [], seen: new Set(), pending: new Map(), tail: Promise.resolve(),
            };
            this._mergeState = state;
        }
        ctx.guard.merge = state;
        if (state.pending.has(page)) return state.pending.get(page);

        // Only one operation advances the streams. A failed operation also rejects
        // already queued reads; it never triggers another request on their behalf.
        const result = state.tail.then(() => this.mergePage(ctx, state, page)).finally(() => {
            state.pending.delete(page);
            if (!state.pending.size) state.tail = Promise.resolve();
        });
        state.pending.set(page, result);
        state.tail = result;
        return result;
    }

    async fillStream(ctx, stream) {
        const account = this.selectAccount(ctx, stream.slot);
        const page = stream.page + 1;
        let data;
        try {
            data = await this.favoritePage(account, page, '-datetime_updated', false);
        } catch (error) {
            if (stream.slot && error.kind === 'auth' && page === 1) {
                UI.showMessage(error.message);
                stream.done = true;
                stream.unavailable = true;
                return;
            }
            throw error;
        }
        this.checkContext(ctx);
        const { total, list } = data;
        const size = CopyManga.pageSizes.comics;
        const offset = (page - 1) * size;
        // Never advance past a missing chunk or chase a growing/invalid total.
        CopyManga.requireShape((page === 1 || total === stream.total) &&
            list.length === Math.min(size, total - offset));
        const comics = list.map(item => item.comic ?? item);
        CopyManga.requireShape(comics.every(comic => typeof comic.uuid === 'string' && comic.uuid.trim()));
        // A whole duplicate page is legal. Bound pathological non-progress even
        // when the server claims an enormous total and ignores the offset.
        const before = stream.uuids.size;
        for (const comic of comics) stream.uuids.add(comic.uuid);
        const repeats = stream.uuids.size === before ? stream.repeats + 1 : 0;
        if (repeats >= 3 && offset + size < total) {
            throw CopyManga.failure('page', '收藏列表重复返回无新增内容的页面，请刷新后重试');
        }
        Object.assign(stream, { list: comics, index: 0, page, total, repeats, done: total === 0 });
    }

    async mergePage(ctx, state, page) {
        this.checkContext(ctx);
        const size = CopyManga.pageSizes.comics;
        const end = page * size;
        // Work on private cursors until the entire requested page and lookahead
        // succeed. Previously returned pages remain usable after a mid-page error.
        const streams = state.streams.map(stream => ({ ...stream, uuids: new Set(stream.uuids) }));
        const added = new Map();
        while (state.comics.length + added.size <= end) {
            let best = null;
            for (const stream of streams) {
                if (!stream.done && stream.index === stream.list.length) {
                    await this.fillStream(ctx, stream);
                    this.checkContext(ctx);
                }
                if (stream.done) continue;
                const head = stream.list[stream.index];
                // Streams are ordered by slot. Equal times keep slot order and
                // the original order inside each account, including page boundaries.
                const date = head.datetime_updated || '';
                if (!best || date > best.date) best = { stream, head, date };
            }
            if (!best) break;
            const { stream, head } = best;
            stream.index++;
            if (stream.index === stream.list.length && stream.page >= CopyManga.pageCount(stream.total)) {
                stream.done = true;
            }
            if (!state.seen.has(head.uuid) && !added.has(head.uuid)) {
                added.set(head.uuid, CopyManga.comicCard(head));
            }
        }
        this.checkContext(ctx);
        if (streams.every(stream => stream.unavailable)) throw '没有可用的收藏账号，请重新登录';
        state.streams = streams;
        for (const [uuid, comic] of added) {
            state.seen.add(uuid);
            state.comics.push(comic);
        }
        // With one unique lookahead item, ceil(known / size) advertises a real
        // next page. At exhaustion it becomes the exact deduplicated count.
        return {
            comics: state.comics.slice(end - size, end).map(card => ({ ...card, tags: card.tags.slice() })),
            maxPage: CopyManga.pageCount(state.comics.length),
        };
    }

    static chapterGroups(groups) {
        const entries = groups && typeof groups === 'object' && !Array.isArray(groups)
            ? Object.values(groups) : [];
        if (!entries.length || entries.some(group =>
            typeof group?.path_word !== 'string' || !group.path_word.trim() || !group.name)) {
            throw 'Invalid chapter groups';
        }

        CopyManga.requireShape(new Set(entries.map(group => group.name)).size === entries.length);
        return entries;
    }

    async loadGroups(ctx, id, entries) {
        const directory = { error: null };
        const resultsByGroup = entries.map(() => new Map());
        let next = 0;
        const worker = async () => {
            while (!directory.error && next < entries.length) {
                const index = next++;
                const path = '/api/v3/comic/' + encodeURIComponent(id) + '/group/' +
                    encodeURIComponent(entries[index].path_word) + '/chapters?';
                const chapters = resultsByGroup[index];
                const size = CopyManga.pageSizes.chapters;
                let expected;
                let pages = 1;
                for (let page = 1; page <= pages && !directory.error; page++) {
                    const url = path + CopyManga.pageParams(page, 'chapters') + '&platform=1';
                    // Validate and consume before the shared queue releases its permit.
                    const consumePage = ({ total, list }) => {
                        if (page === 1) {
                            expected = total;
                            pages = CopyManga.pageCount(total, 'chapters');
                        }
                        const offset = (page - 1) * size;
                        CopyManga.requireShape(total === expected && list.length === Math.min(size, expected - offset));
                        for (const chapter of list) {
                            CopyManga.requireShape(typeof chapter.uuid === 'string' && chapter.uuid.trim() &&
                                chapter.name && !chapters.has(chapter.uuid));
                            chapters.set(chapter.uuid, chapter.name);
                        }
                        if (page === pages) CopyManga.requireShape(chapters.size === expected);
                    };
                    await this.request(ctx, 'detail', url, { page: true, directory, consumePage });
                }
            }
        };
        await Promise.all([worker(), worker()]);
        return new Map(entries.map((group, i) => [group.name, resultsByGroup[i]]));
    }

    static qualityUrl(url, quality) {
        const suffix = url.search(/[?#]/);
        const path = suffix < 0 ? url : url.slice(0, suffix);
        if (/^[a-z][\w+.-]*:/i.test(path) && !/^https?:\/\//i.test(path)) return url;
        if (/^(?:https?:)?\/\/[^/]*$/i.test(path)) return url;
        return path.replace(/([./])[ch]\d+x\.(?:jpe?g|png|webp|gif|avif)$/i,
            (_, delimiter) => delimiter + 'c' + quality + 'x.webp') + url.slice(path.length);
    }

    chapterImages({ contents, words }) {
        CopyManga.requireShape(Array.isArray(contents) && contents.length &&
            contents.every(item => typeof item?.url === 'string' && item.url));
        const quality = this.imageQuality;
        const images = contents.map(item => CopyManga.qualityUrl(item.url, quality));
        if (words == null) return images;
        if (!Array.isArray(words) || words.length !== images.length ||
            !words.every(n => Number.isInteger(n) && n >= 0 && n < images.length) ||
            new Set(words).size !== images.length) {
            UI.showMessage('章节图片排序数据异常，已按原顺序显示');
            return images;
        }
        const sorted = images.slice();
        words.forEach((position, i) => { sorted[position] = images[i]; });
        return sorted;
    }

    comic = {
        loadInfo: (id) => this.withDeviceContext(async ctx => {
            const path = await this.detailPath(ctx, id);
            const { results: data } = await this.request(ctx, 'detail', path);
            const comicData = data.comic;
            CopyManga.requireShape(comicData?.uuid && comicData.name && comicData.status?.display &&
                Array.isArray(comicData.author) && comicData.author.every(a => a?.name) && Array.isArray(comicData.theme));
            const groups = CopyManga.chapterGroups(data.groups);
            // A failed primary response must not create a private query. Resolve
            // query restrictions before submitting any directory pages.
            const isFavorite = await this.favoriteStatus(ctx, id);
            const chapters = await this.loadGroups(ctx, id, groups);
            this.checkContext(ctx);

            let title = comicData.name;
            let cover = comicData.cover;
            let authors = comicData.author.map(e => e.name);
            // author_path_word_dict长度限制为最大100
            if (!this.author_path_word_dict || Object.keys(this.author_path_word_dict).length > 100) {
                this.author_path_word_dict = {};
            }
            // 储存author对应的path_word
            comicData.author.forEach(e => (this.author_path_word_dict[e.name] = e.path_word));
            let tags = comicData.theme.map(e => e?.name).filter(name => name !== undefined && name !== null);
            let updateTime = comicData.datetime_updated ? comicData.datetime_updated : "";
            let description = comicData.brief;
            let status = comicData.status.display;

            return {
                title: title,
                cover: cover,
                description: description,
                tags: {
                    "作者": authors,
                    "更新": [updateTime],
                    "标签": tags,
                    "状态": [status],
                },
                chapters: chapters,
                isFavorite,
                subId: comicData.uuid
            }
        }),
        loadEp: (comicId, epId) => this.withDeviceContext(async ctx => {
            const maxAttempts = 3;
            for (let attempt = 1; attempt <= maxAttempts; attempt++) {
                let data;
                try {
                    const path = '/api/v3/comic/' + encodeURIComponent(comicId) + '/chapter/' +
                        encodeURIComponent(epId) + '?platform=1';
                    data = await this.request(ctx, 'detail', path, { chapter: true });
                } catch (error) {
                    if (error.kind !== 'rate' || !error.seconds) throw error;
                    if (attempt === maxAttempts) {
                        throw CopyManga.failure('rate', 'Rate limit retry exhausted after 3 attempts: 读章仍受限');
                    }
                    await new Promise(resolve => setTimeout(resolve, error.seconds * 1000));
                    continue;
                }
                return { images: this.chapterImages(data.results.chapter || {}) };
            }
        }),
        onImageLoad: (url, comicId, epId) => {
            return {
                headers: this.imageHeaders,
            };
        },
        onThumbnailLoad: (url) => {
            return {
                headers: this.imageHeaders,
            };
        },
        loadComments: (comicId, subId, page, replyTo) => this.withDeviceContext(async ctx => {
            let url = `/api/v3/comments?comic_id=${encodeURIComponent(subId)}&${CopyManga.pageParams(page, 'comments')}`;
            if (replyTo) {
                url = url + `&reply_id=${encodeURIComponent(replyTo)}&_update=true`;
            }
            const data = await this.request(ctx, 'api', url, { page: true });
            let total = data.results.total;

            return {
                comments: data.results.list.map(e => {
                    CopyManga.requireShape(typeof e.comment === 'string' && typeof e.user_name === 'string');
                    return {
                        userName: replyTo ? `${e.user_name}  👉  ${e.parent_user_name}` : e.user_name, // 拷贝的回复页并没有楼中楼（所有回复都在一个response中），但会显示谁回复了谁。所以加上👉显示。
                        avatar: e.user_avatar,
                        content: e.comment,
                        time: e.create_at,
                        replyCount: e.count,
                        id: e.id,
                    }
                }),
                maxPage: CopyManga.pageCount(total, 'comments'),
            }
        }),
        sendComment: (comicId, subId, content, replyTo) => this.withDeviceContext(async ctx => {
            if (!ctx.token) throw '未登录';
            await this.request(ctx, 'api', '/api/v3/member/comment', {
                replay: true, form: { comic_id: subId, comment: content, reply_id: replyTo ?? '' },
            });
            return 'ok';
        }),
        loadChapterComments: (comicId, epId, page, replyTo) => this.withDeviceContext(async ctx => {
            let url = `/api/v3/roasts?chapter_id=${encodeURIComponent(epId)}&${CopyManga.pageParams(page, 'comments')}`;
            const data = await this.request(ctx, 'api', url, { page: true });
            let total = data.results.total;

            return {
                comments: data.results.list.map(e => {
                    CopyManga.requireShape(typeof e.comment === 'string' && typeof e.user_name === 'string');
                    return {
                        userName: e.user_name,
                        avatar: e.user_avatar,
                        content: e.comment,
                        time: e.create_at,
                        replyCount: null,
                        id: null,
                    }
                }),
                maxPage: CopyManga.pageCount(total, 'comments'),
            }
        }),
        sendChapterComment: (comicId, epId, content, replyTo) => this.withDeviceContext(async ctx => {
            if (!ctx.token) throw '未登录';
            await this.request(ctx, 'api', '/api/v3/member/roast', {
                replay: true, form: { chapter_id: epId, roast: content },
            });
            return 'ok';
        }),
        onClickTag: (namespace, tag) => {
            if (namespace === "标签") {
                return {
                    // 'search' or 'category'
                    action: 'category',
                    keyword: `${tag}`,
                    // {string?} only for category action
                    param: null,
                }
            }
            if (namespace === "作者") {
                return {
                    // 'search' or 'category'
                    action: 'search',
                    keyword: `${namespace}:${tag}`,
                    // {string?} only for category action
                    param: null,
                }
            }
            throw "未支持此类Tag检索"
        }
    }

    settings = {
        help: {
            title: "使用帮助",
            type: "callback",
            buttonText: "查看帮助",
            callback: () => {
                UI.showDialog("拷贝漫画多账号帮助",
`这是专门用于多账号浏览的拷贝漫画源版本。
主要用于解决拷贝单账号收藏数最多1000的缺点。
本源与单账号版使用独立的 key，可以共存，账号与历史记录分别保存。

• 主账号：通过APP标准登录入口登录，用于评论、看漫画
• 附属账号：在下方"附属账号列表"中配置，仅用于收藏合并

收藏排序说明：
受限于拷贝API，排序方式（收藏时间/阅读时间）只对单个账号收藏生效。
"全部"视图固定按更新时间排序。

附属账号配置格式：
[{"name":"显示名","username":"用户名","password":"密码"}]
密码以明文存储于设置中，请注意安全。`, [{text: "知道了", callback: () => {}}]);
            }
        },
        favorites_ordering: {
            title: "收藏排序方式",
            type: "select",
            options: [
                {
                    value: '-datetime_updated',
                    text: '更新时间'
                },
                {
                    value: '-datetime_modifier',
                    text: '收藏时间'
                },
                {
                    value: '-datetime_browse',
                    text: '阅读时间'
                }
            ],
            default: '-datetime_updated',
        },
        region: {
            title: "CDN线路",
            type: "select",
            options: [
                {
                    value: "1",
                    text: '大陆线路'
                },
                {
                    value: "0",
                    text: '海外线路'
                },
            ],
            default: CopyManga.defaultCopyRegion,
        },
        image_quality: {
            title: "图片质量",
            type: "select",
            options: [
                {
                    value: '800',
                    text: '低 (800)'
                },
                {
                    value: '1200',
                    text: '中 (1200)'
                },
                {
                    value: '1500',
                    text: '高 (1500)'
                }
            ],
            default: CopyManga.defaultImageQuality,
        },
        search_api: {
            title: "搜索方式",
            type: "select",
            options: [
                {
                    value: 'baseAPI',
                    text: '基础API'
                },
                {
                    value: 'webAPI',
                    text: '网页端API'
                }
            ],
            default: 'baseAPI'
        },
        base_url: {
            title: "自定义 API 地址",
            type: "input",
            validator: CopyManga.apiHostPattern.source,
            default: CopyManga.defaultApiUrl,
        },
        clear_device_info: {
            title: "清除设备信息",
            type: "callback",
            buttonText: "清除信息",
            callback: async () => {
                this.clearDeviceInfo();
                UI.showMessage("已清除设备信息");
            }
        },
        refresh_api_url: {
            title: "刷新推荐 API 节点",
            type: "callback",
            buttonText: "刷新节点",
            callback: async () => {
                const pending = this.refreshAppApi();
                const seq = this._refreshAppApiSeq;
                const before = this.routeStamp();
                const startVersion = this._sessionVersion;
                let host;
                let failure;
                try {
                    host = await pending;
                } catch (error) {
                    // A failed discovery must not lock the user into an explicit preference.
                    if (startVersion !== this._sessionVersion || before !== this.routeStamp()) return;
                    if (!this.prefersRecommendedApi) throw error;
                    failure = error;
                }
                if (seq !== this._refreshAppApiSeq) return;

                const version = this._sessionVersion;
                const route = this.routeStamp();
                const currentDialog = () => seq === this._refreshAppApiSeq &&
                    version === this._sessionVersion && route === this.routeStamp();
                const custom = this.customApiHost;
                const current = this.apiHost;
                if (this.prefersRecommendedApi) {
                    const status = host ? "已使用推荐节点" : failure || "刷新推荐 API 节点失败";
                    const target = custom || CopyManga.defaultApiUrl;
                    UI.showDialog(
                        "推荐 API 节点",
                        `${status}\n当前节点：${current}\n切回节点：${target}`,
                        [
                            { text: "关闭", style: "text", callback: () => {} },
                            {
                                text: custom ? "切回自定义节点" : "恢复默认节点",
                                style: "filled",
                                callback: () => {
                                    if (!currentDialog()) return;
                                    this.deleteData("_prefer_recommended_api");
                                    this.invalidateSession();
                                    UI.showMessage('账号节点：' + this.accountApiUrl);
                                }
                            }
                        ]
                    );
                    return;
                }

                if (!host) {
                    UI.showMessage(`刷新推荐 API 节点失败，当前节点：${current}`);
                    return;
                }

                if (!custom) {
                    UI.showMessage('公开节点：' + current + '\n账号节点：' + CopyManga.defaultApiUrl);
                    return;
                }

                UI.showDialog(
                    "推荐 API 节点",
                    `当前节点：${current}\n推荐节点：${host}`,
                    [
                        { text: "保留当前节点", style: "text", callback: () => {} },
                        {
                            text: "使用推荐节点",
                            style: "filled",
                            callback: () => {
                                if (!currentDialog()) return;
                                this.saveData("_prefer_recommended_api", true);
                                this.invalidateSession();
                                UI.showMessage(`已使用推荐节点：${this.apiHost}`);
                            }
                        }
                    ]
                );
            }
        },
        sub_accounts: {
            title: "附属账号列表",
            type: "input",
            default: "[{\"name\":\"小号1\",\"username\":\"用户名1\",\"password\":\"密码1\"}]",
            description: "仅用于收藏合并。主账号请通过APP标准登录入口登录"
        },
        login_sub_accounts: {
            title: "登录附属账号",
            type: "callback",
            buttonText: "登录所有附属账号",
            callback: async () => {
                this.invalidateSession();
                let ok = 0;
                let count = 0;
                let limited = false;
                const failed = [];
                const failures = () => failed.length ? '，认证失败的附属号：' + failed.join('、') : '';
                try {
                    await this.withDeviceContext(async ctx => {
                        ctx.guard.accounts = true;
                        const accounts = this.subAccounts();
                        count = accounts.length;
                        for (let i = 0; i < count; i++) {
                            const { username, password } = accounts[i];
                            if (typeof username !== 'string' || !username || typeof password !== 'string') {
                                throw '请检查附属号 ' + (i + 1) + ' 的登录信息';
                            }
                            if (i > 0) {
                                await new Promise(resolve => setTimeout(resolve, 500));
                                this.checkContext(ctx);
                            }
                            let token;
                            try {
                                token = await this.loginToken(ctx, username, password);
                            } catch (error) {
                                if (error.kind === 'auth') {
                                    this.checkContext(ctx);
                                    failed.push(i + 1);
                                    continue;
                                }
                                if (CopyManga.isAccessLimit(error)) {
                                    limited = true;
                                    throw error;
                                }
                                throw '附属号 ' + (i + 1) + '：' + (error.kind ? error.message : '登录失败');
                            }
                            this.checkContext(ctx);
                            const proof = this.accountProof(username, token);
                            this.saveData('_sub_account_max_slot', Math.max(this.knownSlotCount(), i + 1));
                            this.saveData('account_binding_' + (i + 1), proof);
                            this.saveData('account_token_' + (i + 1), token);
                            this.invalidateSession(ctx);
                            ok++;
                        }
                        UI.showMessage(`附属账号登录: ${ok}/${count} 成功${failures()}`);
                    });
                } catch (message) {
                    UI.showMessage(`附属账号登录${limited ? "受限" : "已停止"}（已成功 ${ok}/${count}）：${message}${failures()}`);
                }
            }
        },
        clear_sub_accounts: {
            title: "清除附属账号",
            type: "callback",
            buttonText: "清除所有附属账号TOKEN",
            callback: () => {
                this.invalidateSession();
                const count = this.knownSlotCount(true);
                for (let slot = 1; slot <= count; slot++) {
                    this.deleteData('account_token_' + slot);
                    this.deleteData('account_binding_' + slot);
                }
                this.deleteData('_sub_account_max_slot');
                this._observedSlots = 0;
                UI.showMessage("已清除所有附属账号TOKEN");
            }
        },
    }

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
