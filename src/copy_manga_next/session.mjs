export class Session {
    invalidateSession(ctx) {
        this._sessionVersion = (this._sessionVersion || 0) + 1;
        this._clearFavorites?.();
        if (ctx) {
            ctx.version = this._sessionVersion;
            ctx.main = this.loadData($COPY_mainKey);
            ctx.route = this.routeStamp();
        }
    }

    routeStamp() {
        return JSON.stringify([this.apiUrl, this.copyRegion, this.temporaryDevice]);
    }

    sessionContext() {
        const device = this.deviceIdentity();
        const token = this.loadData($COPY_mainKey);
        return {
            ...device, guard: {}, main: token, token, version: this._sessionVersion || 0,
            tapString: device.tapString || this.tapString,
            api: this.apiUrl, region: this.copyRegion, route: this.routeStamp(),
        };
    }

    checkContext(ctx) {
        if (ctx.guard.limit) throw ctx.guard.limit;
        if (ctx.guard.query?.invalidated || ctx.version !== (this._sessionVersion || 0) ||
            ctx.route !== this.routeStamp() || ctx.main !== this.loadData($COPY_mainKey) ||
            ctx.api !== this.apiUrl || ctx.region !== this.copyRegion ||
            (!this.temporaryDevice && (ctx.device !== this.loadData('_device') ||
                ctx.deviceinfo !== this.loadData('_deviceinfo') || ctx.pseudoid !== this.loadData('_pseudoid') ||
                ctx.tapString !== this.tapString))) {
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
            if (error?.kind === 'auth' && ctx) {
                try { this.checkContext(ctx); } catch (stale) { throw stale.message; }
            }
            if (error?.kind) throw error.message;
            if (typeof error === 'string') throw error;
            throw '响应结构异常，请稍后重试';
        }
    }

    static formatDate(date) {
        return date.getFullYear() + '.' +
            String(date.getMonth() + 1).padStart(2, '0') + '.' +
            String(date.getDate()).padStart(2, '0');
    }

    static formatBodyDateTime(date) {
        const pad = (n, size = 2) => String(n).padStart(size, '0');
        return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' +
            pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds()) + '.' +
            pad(date.getMilliseconds(), 3) + 'Z';
    }

    static generateTapString() {
        const chars = '0123456789abcdef';
        let value = '';
        for (let i = 0; i < 32; i++) value += chars.charAt(randomInt(0, chars.length - 1));
        return value;
    }

    get headers() {
        return this.buildHeaders(this.sessionContext());
    }

    // Wire shape captured from the official Android 3.1.1 (85) client:
    // user-agent, source, x-auth-signature, deviceinfo, webp, dt,
    // [authorization], content-type, versioncode, platform, referer,
    // x-auth-timestamp, accept, accept-language, version, region, device,
    // pseudoid, umstring.
    buildHeaders(ctx, token = ctx.token) {
        let now = new Date(Date.now());
        let ts = Math.floor(now.getTime() / 1000).toString();
        // Recovered from the 3.1.1 snapshot (stub_c65d0):
        // X-Auth-Signature = lowercase hex HMAC-SHA256(key = utf8(tapString), message = utf8(ts)).
        // tapString is the session-stable 32-hex value that is also appended to POST bodies.
        let sig = Convert.hmacString(
            Convert.encodeUtf8(ctx.tapString),
            Convert.encodeUtf8(ts),
            "sha256"
        );

        const headers = {
            "user-agent": `COPY/${CopyManga.copyAppVersion}`,
            "source": "copyApp",
            "x-auth-signature": sig,
            "deviceinfo": ctx.deviceinfo,
            "webp": "1",
            "dt": CopyManga.formatDate(now),
        };
        if (token) headers["authorization"] = "Token " + token;
        Object.assign(headers, {
            "content-type": "application/x-www-form-urlencoded",
            "versioncode": CopyManga.copyAppVersionCode,
            "platform": "3",
            "referer": `com.copymanga.app-${CopyManga.copyAppVersion}`,
            "x-auth-timestamp": ts,
            "accept": "application/json",
            "accept-language": "",
            "version": CopyManga.copyAppVersion,
            "region": ctx.region,
            "device": ctx.device,
            "pseudoid": ctx.pseudoid,
            "umstring": "b4c89ca4104ea9a97750314d791520ac",
        });
        return headers;
    }

    // Every official POST is a urlencoded form that first carries the endpoint's
    // own fields, followed by this fixed common-parameter tail. The field order
    // and spelling (pseudoID / umString / deviceInfo / androidId / buildTime) are
    // copied from the captured /api/v3/member/collect/comic body.
    commonFormParams(ctx, token = ctx.token, now = new Date(Date.now())) {
        return {
            platform: "3",
            authorization: "Token " + (token || ""),
            version: CopyManga.copyAppVersion,
            source: "copyApp",
            region: ctx.region,
            webp: "1",
            userAgent: `COPY/${CopyManga.copyAppVersion}`,
            isGoogle: "false",
            pseudoID: ctx.pseudoid,
            dt: CopyManga.formatBodyDateTime(now),
            tapString: ctx.tapString,
            umString: "b4c89ca4104ea9a97750314d791520ac",
            buildTime: CopyManga.copyAppBuildTime,
            versionCode: CopyManga.copyAppVersionCode,
            androidId: ctx.device,
            referer: `com.copymanga.app-${CopyManga.copyAppVersion}`,
            deviceInfo: ctx.deviceinfo,
        };
    }
}

export class Account {
    account = {
        login: (username, password) => {
            this.invalidateSession();
            return this.withDeviceContext(async ctx => {
                const info = await this.loginToken(ctx, username, password);
                this.checkContext(ctx);
                this.saveData($COPY_mainKey, info.token);
                if (info.userId) this.saveData("_user_id", info.userId);
                else this.deleteData("_user_id");
                this.invalidateSession(ctx);
                return 'ok';
            });
        },
        logout: () => {
            this.invalidateSession();
            this.deleteData($COPY_mainKey);
            this.deleteData("_user_id");
        },
        registerWebsite: null
    }

    async loginToken(ctx, username, password) {
        const salt = randomInt(1000, 9999);
        const encoded = Convert.encodeBase64(Convert.encodeUtf8(password + '-' + salt));
        const data = await this.request(ctx, 'login', '/api/v3/login', {
            form: { username, password: encoded, salt }
        });
        const token = data.results?.token;
        CopyManga.requireShape(typeof token === 'string' && !!token.trim() && !/[\r\n]/.test(token));
        return {
            token,
            userId: typeof data.results?.user_id === 'string' ? data.results.user_id : null,
        };
    }

    async changeFavorite(ctx, comicId, isAdding) {
        if (!ctx.token) throw '未登录';
        this.checkDestination(ctx, 'api');
        // The official app writes straight from the loaded detail page. Reuse
        // the uuid learned in loadInfo and only fall back to a detail request
        // when the favorite was toggled without opening the comic first.
        let uuid = this._comicUuidCache?.[comicId];
        if (!uuid) {
            const rid = await this.resolveRequestId(ctx);
            const path = this.detailPath(ctx, comicId, rid);
            const data = await this.request(ctx, 'detail', path, { replay: true });
            uuid = data.results?.comic?.uuid;
        }
        CopyManga.requireShape(typeof uuid === 'string' && !!uuid.trim());
        this.checkContext(ctx);
        this.invalidateComic?.(ctx, comicId);
        try {
            await this.request(ctx, 'api', '/api/v3/member/collect/comic', {
                replay: true, form: { comic_id: uuid, is_collect: isAdding ? 1 : 0 },
            });
        } finally {
            try { this.invalidateComic?.(ctx, comicId); } catch {}
        }
        return 'ok';
    }

    async singleFavorites(ctx, page) {
        const ordering = this.loadSetting('favorites_ordering') || '-datetime_modifier';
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
            "user-agent": "Dart/3.1 (dart:io)",
            "referer": `com.copymanga.app-${CopyManga.copyAppVersion}`,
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

    get tapString() {
        const saved = this.loadData("_tap_string");
        if (typeof saved === 'string' && /^[0-9a-f]{32}$/.test(saved)) return saved;
        return CopyManga.tapString;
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
            randCharA() + randCharA() + randDigit() + randCharA() + "." +
            randDigit() + randDigit() + randDigit() + randDigit() + randDigit() + randDigit() + "." +
            randDigit() + randDigit() + randDigit()
        );
    }

    static generatePseudoid() {
        const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
        let pseudoid = '';
        for (let i = 0; i < 16; i++) pseudoid += chars.charAt(randomInt(0, chars.length - 1));
        return pseudoid;
    }

    clearDeviceInfo() {
        this.invalidateSession();
        this.deleteData("_deviceinfo");
        this.deleteData("_device");
        this.deleteData("_pseudoid");
        this.deleteData("_tap_string");
    }
}
