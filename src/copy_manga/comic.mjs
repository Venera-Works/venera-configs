export class Comic {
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
}
