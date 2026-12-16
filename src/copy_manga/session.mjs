export class Session {
    invalidateSession(ctx) {
        this._sessionVersion = (this._sessionVersion || 0) + 1;
        this._clearFavorites?.();
        if (ctx) {
            ctx.version = this._sessionVersion;
            ctx.main = this.loadData($COPY_mainKey);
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
        const token = this.loadData($COPY_mainKey);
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
            ctx.main !== this.loadData($COPY_mainKey) ||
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
}

export class Account {
    account = {
        login: (username, password) => {
            this.invalidateSession();
            return this.withDeviceContext(async ctx => {
                const token = await this.loginToken(ctx, username, password);
                this.checkContext(ctx);
                this.saveData($COPY_mainKey, token);
                this.rememberMain?.(username, token);
                this.invalidateSession(ctx);
                return 'ok';
            });
        },
        logout: () => {
            this.invalidateSession();
            this.deleteData($COPY_mainKey);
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
}

export class ImageHeaders {
    get imageHeaders() {
        return {
            "User-Agent": `COPY/${CopyManga.copyAppVersion}`,
        };
    }
}

export class Device {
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
}
