export class Explore {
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
            title: $COPY_name,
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
}

export class Catalog {
    category = {
        title: $COPY_name,
        parts: [
            {
                name: $COPY_name,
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
}
