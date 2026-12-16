export class MergedFavorites {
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
}
