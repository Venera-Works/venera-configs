export const bindings = {
    name: '"拷贝漫画M"',
    mainKey: "'account_token_0'",
    initAccounts: 'this._clearFavorites();',
};

export class DeviceContext {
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
}

export class Favorites {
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
}

export const help = () => ({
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
});

export const accountSettings = () => ({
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
});
