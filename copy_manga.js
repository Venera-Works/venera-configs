class CopyManga extends ComicSource {

    name = "拷贝漫画"

    key = "copy_manga"

    version = "1.5.0"

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/Venera-Works/venera-configs@main/copy_manga.js"

    async getReqID(identity = null, state = null) {
        if (this.copyRegion === "0") {
            return "";
        }
        const reqIdUrl = "https://marketing.aiacgn.com/api/v2/adopr/query3/?format=json&ident=200100001";
        let response;
        try {
            response = await Network.get(reqIdUrl, this.buildHeaders(identity));
        } catch (e) {
            return "";
        }
        if (response.status === 210) {
            if (state) state.aborted = true;
            CopyManga.parse210Response(response.body);
        }
        if (response.status !== 200) return "";
        try {
            return JSON.parse(response.body).results.request_id || "";
        } catch (e) {
            return "";
        }
    }

    get headers() {
        return this.buildHeaders();
    }

    buildHeaders(identity = null) {
        let token = identity ? identity.token : this.loadData("token");
        let secret = "Z2dteHpxa2pqcndtYnB0YXN0bHNsYjIwMjUuMDUuMjI="

        let now = new Date(Date.now());
        let ts = Math.floor(now.getTime() / 1000).toString()

        if (!token) {
            token = "";
        } else {
            token = " " + token;
        }

        let sig = Convert.hmacString(
            Convert.decodeBase64(secret),
            Convert.encodeUtf8(ts),
            "sha256"
        )

        let headers = {
            "User-Agent": `COPY/${CopyManga.copyAppVersion}`,
            "deviceinfo": identity ? identity.deviceinfo : this.deviceinfo,
            "platform": "1",
            "referer": `com.copymanga.app-${CopyManga.copyAppVersion}`,
            "version": CopyManga.copyAppVersion,
            "device": identity ? identity.device : this.device,
            "pseudoid": identity ? identity.pseudoid : this.pseudoid,
            "Accept": "*/*",
            "region": this.copyRegion,
            "umstring": "b4c89ca4104ea9a97750314d791520ac",
            "webp": "1",
            "versionCode": "85",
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

    static maxErrorDisplayLength = 200

    static clientRestrictionPatterns = [
        /更新最新\s*app/i, /破解版本/, /破解版/, /正版/, /等待\s*1\s*小[時时]/, /client restriction/i
    ]

    static parse210Response(body, { allowWait = false, fallback } = {}) {
        if (!body || (typeof body === "string" && !body.trim())) {
            throw fallback || "Unknown 210 response from server (empty body)";
        }
        let data;
        try {
            data = typeof body === "string" ? JSON.parse(body) : body;
        } catch (e) {
            throw fallback || "Unknown 210 response from server (malformed response)";
        }

        // 两个字段可能同时存在，优先识别明确的客户端限制。
        const messages = [data?.message, data?.results?.detail]
            .filter(value => typeof value === "string" && value.trim())
            .map(value => value.trim());
        if (!messages.length) throw fallback || "Unknown 210 response from server";
        const restriction = messages.find(msg => CopyManga.clientRestrictionPatterns.some(pattern => pattern.test(msg)));
        const waitPattern = /Expected available in\s+(\d+)\s+seconds?/i;
        const fullMsg = restriction || messages.find(msg => waitPattern.test(msg)) || messages[0];
        // 宿主会按异常文本触发重新登录和重放，210 文案不能携带认证过期标记。
        const safeMsg = fullMsg.replace(/login\s+expired/gi, "session-expired");
        const displayMsg = safeMsg.length > CopyManga.maxErrorDisplayLength
            ? safeMsg.slice(0, CopyManga.maxErrorDisplayLength - 3) + "..."
            : safeMsg;
        if (restriction) throw `Client restriction: ${displayMsg}`;
        if (fallback) throw fallback;

        const match = fullMsg.match(waitPattern);
        if (!match) throw `Unknown 210 response: ${displayMsg}`;
        const seconds = Number(match[1]);
        if (seconds > CopyManga.maxRateLimitWaitSeconds) {
            throw `Rate limit too long (${seconds} seconds): ${displayMsg}`;
        }
        if (!allowWait || seconds < 1) throw `Rate limit: ${displayMsg}`;
        return { seconds, displayMsg };
    }

    async networkGet(url, headers, fallback) {
        const res = await Network.get(url, headers);
        if (res.status === 210) CopyManga.parse210Response(res.body, { fallback });
        return res;
    }

    async networkPost(url, headers, data, fallback) {
        const res = await Network.post(url, headers, data);
        if (res.status === 210) CopyManga.parse210Response(res.body, { fallback });
        return res;
    }

    get imageHeaders() {
        return {
            "User-Agent": `COPY/${CopyManga.copyAppVersion}`,
        };
    }
    // static defaultCopyPlatform = "2"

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

    // get copyVersion() {
    //     return this.loadSetting('version')
    // }

    // get copyPlatform()
    // return this.loadSetting('platform')
    // }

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
        this.deleteData("_deviceinfo");
        this.deleteData("_device");
        this.deleteData("_pseudoid");
    }

    static createDeviceIdentity() {
        return {
            deviceinfo: CopyManga.generateDeviceInfo(),
            device: CopyManga.generateDevice(),
            pseudoid: CopyManga.generatePseudoid(),
        };
    }

    hasPersistedDeviceInfo() {
        return ["_deviceinfo", "_device", "_pseudoid"].some(key => this.loadData(key) != null);
    }

    async withDeviceContext(fn) {
        if (this.loadSetting("auto_clear_device_info") !== true) {
            return fn(null);
        }
        if (this.hasPersistedDeviceInfo()) {
            this.clearDeviceInfo();
        }
        // 同一次操作固定设备和登录凭据，构建请求头时只更新签名和时间。
        return fn({ ...CopyManga.createDeviceIdentity(), token: this.loadData("token") });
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

    get detailApiUrl() {
        const host = this.loadData("_detail_api_host");
        return `https://${CopyManga.isValidApiHost(host) ? host : CopyManga.defaultDetailApiUrl}`;
    }

    get copyRegion() {
        return this.loadSetting('region') || this.defaultCopyRegion
    }

    get imageQuality() {
        return this.loadSetting('image_quality') || this.defaultImageQuality
    }

    init() {
        const cachedHost = this.loadData("_recommended_api_host");
        this._runtimeBaseUrl = CopyManga.isValidApiHost(cachedHost) ? cachedHost : null;
        // 用于储存 { 作者名 : 英文参数 }
        this.author_path_word_dict = {}
        this.refreshSearchApi()
        this.refreshAppApi()
    }

    /// account
    /// set this to null to desable account feature
    account = {
        /// login func
        login: (account, pwd) => this.withDeviceContext(async identity => {
            let salt = randomInt(1000, 9999)
            let base64 = Convert.encodeBase64(Convert.encodeUtf8(`${pwd}-${salt}`))
            let res = await this.networkPost(
                `${this.apiUrl}/api/v3/login`,
                {
                    ...this.buildHeaders(identity),
                    "Content-Type": "application/x-www-form-urlencoded;charset=utf-8"
                },
                `username=${account}&password=${base64}\n&salt=${salt}&authorization=Token+`
            );
            if (res.status === 200) {
                let data = JSON.parse(res.body)
                let token = data.results.token
                this.saveData('token', token)
                return "ok"
            } else {
                throw `Invalid Status Code ${res.status}`
            }
        }),
        // callback when user log out
        logout: () => {
            this.deleteData('token')
        },
        registerWebsite: null
    }

    /// explore pages
    explore = [
        {
            title: "拷贝漫画",
            type: "singlePageWithMultiPart",
            load: () => this.withDeviceContext(async identity => {
                let dataStr = await this.networkGet(
                    `${this.apiUrl}/api/v3/h5/homeIndex2`,
                    this.buildHeaders(identity)
                )

                if (dataStr.status !== 200) {
                    throw `Invalid status code: ${dataStr.status}`
                }

                let data = JSON.parse(dataStr.body)

                function parseComic(comic) {
                    if (comic["comic"] !== null && comic["comic"] !== undefined) {
                        comic = comic["comic"]
                    }
                    let tags = []
                    if (comic["theme"] !== null && comic["theme"] !== undefined) {
                        tags = comic["theme"].map(t => t["name"])
                    }
                    let author = null

                    if (Array.isArray(comic["author"]) && comic["author"].length > 0) {
                        author = comic["author"][0]["name"]
                    }

                    return {
                        id: comic["path_word"],
                        title: comic["name"],
                        subTitle: author,
                        cover: comic["cover"],
                        tags: tags
                    }
                }

                let res = {}
                res["推荐"] = data["results"]["recComics"]["list"].map(parseComic)
                res["热门"] = data["results"]["hotComics"].map(parseComic)
                res["最新"] = data["results"]["newComics"].map(parseComic)
                res["完结"] = data["results"]["finishComics"]["list"].map(parseComic)
                res["今日排行"] = data["results"]["rankDayComics"]["list"].map(parseComic)
                res["本周排行"] = data["results"]["rankWeekComics"]["list"].map(parseComic)
                res["本月排行"] = data["results"]["rankMonthComics"]["list"].map(parseComic)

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
        title: "拷贝漫画",
        parts: [
            {
                name: "拷贝漫画",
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
        load: (category, param, options, page) => this.withDeviceContext(async identity => {
            let category_url;
            // 分类-排行
            if (category === "排行" || param === "ranking") {
                category_url = `${this.apiUrl}/api/v3/ranks?limit=30&offset=${(page - 1) * 30}&_update=true&type=1&audience_type=${options[0]}&date_type=${options[1]}`
            } else {
                // 分类-主题
                if (category !== undefined && category !== null) {
                    // 若传入category，则转化为对应param
                    param = CopyManga.category_param_dict[category] || "";
                }
                options = options.map(e => e.replace("*", "-"))
                category_url = `${this.apiUrl}/api/v3/comics?limit=30&offset=${(page - 1) * 30}&ordering=${options[1]}&theme=${param}&top=${options[0]}`
            }


            let res = await this.networkGet(
                category_url,
                this.buildHeaders(identity)
            )
            if (res.status !== 200) {
                throw `Invalid status code: ${res.status}`
            }

            let data = JSON.parse(res.body)

            function parseComic(comic) {
                //判断是否是漫画排名格式
                let sort = null
                let popular = 0
                let rise_sort = 0;
                if (comic["sort"] !== null && comic["sort"] !== undefined) {
                    sort = comic["sort"]
                    rise_sort = comic["rise_sort"]
                    popular = comic["popular"]
                }

                if (comic["comic"] !== null && comic["comic"] !== undefined) {
                    comic = comic["comic"]
                }
                let tags = []
                if (comic["theme"] !== null && comic["theme"] !== undefined) {
                    tags = comic["theme"].map(t => t["name"])
                }
                let author = null
                let author_num = 0
                if (Array.isArray(comic["author"]) && comic["author"].length > 0) {
                    author = comic["author"][0]["name"]
                    author_num = comic["author"].length
                }

                //如果是漫画排名，则描述为 排名(+升降箭头)+作者+人气
                if (sort !== null) {
                    return {
                        id: comic["path_word"],
                        title: comic["name"],
                        subTitle: author,
                        cover: comic["cover"],
                        tags: tags,
                        description: `${sort} ${rise_sort > 0 ? '▲' : rise_sort < 0 ? '▽' : '-'}\n` +
                            `${author_num > 1 ? `${author} 等${author_num}位` : author}\n` +
                            `🔥${(popular / 10000).toFixed(1)}W`
                    }
                    //正常情况的描述为更新时间
                } else {
                    return {
                        id: comic["path_word"],
                        title: comic["name"],
                        subTitle: author,
                        cover: comic["cover"],
                        tags: tags,
                        description: comic["datetime_updated"]
                    }
                }
            }

            return {
                comics: data["results"]["list"].map(parseComic),
                maxPage: (data["results"]["total"] - (data["results"]["total"] % 21)) / 21 + 1
            }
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
        load: (keyword, options, page) => this.withDeviceContext(async identity => {
            let author;
            if (keyword.startsWith("作者:")) {
                author = keyword.substring("作者:".length).trim();
            }
            let res;
            // 通过onClickTag传入时有"作者:"前缀，处理这种情况
            if (author && author in this.author_path_word_dict) {
                let path_word = encodeURIComponent(this.author_path_word_dict[author]);
                res = await this.networkGet(
                    `${this.apiUrl}/api/v3/comics?limit=30&offset=${(page - 1) * 30}&ordering=-datetime_updated&author=${path_word}`,
                    this.buildHeaders(identity)
                )
            }
            // 一般的搜索情况
            else {
                let q_type = "";
                if (options && options[0]) {
                    q_type = options[0];
                }
                keyword = encodeURIComponent(keyword)
                let search_url = this.loadSetting('search_api') === "webAPI"
                    ? `${this.apiUrl}${CopyManga.searchApi}`
                    : `${this.apiUrl}/api/v3/search/comic`
                res = await this.networkGet(
                    `${search_url}?limit=30&offset=${(page - 1) * 30}&q=${keyword}&q_type=${q_type}`,
                    this.buildHeaders(identity)
                )
            }
            if (res.status !== 200) {
                throw `Invalid status code: ${res.status}`
            }

            let data = JSON.parse(res.body)

            function parseComic(comic) {
                if (comic["comic"] !== null && comic["comic"] !== undefined) {
                    comic = comic["comic"]
                }
                let tags = []
                if (comic["theme"] !== null && comic["theme"] !== undefined) {
                    tags = comic["theme"].map(t => t["name"])
                }
                let author = null

                if (Array.isArray(comic["author"]) && comic["author"].length > 0) {
                    author = comic["author"][0]["name"]
                }

                return {
                    id: comic["path_word"],
                    title: comic["name"],
                    subTitle: author,
                    cover: comic["cover"],
                    tags: tags,
                    description: comic["datetime_updated"]
                }
            }

            return {
                comics: data["results"]["list"].map(parseComic),
                maxPage: (data["results"]["total"] - (data["results"]["total"] % 21)) / 21 + 1
            }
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
        multiFolder: false,
        addOrDelFavorite: (comicId, folderId, isAdding) => this.withDeviceContext(async identity => {
            let is_collect = isAdding ? 1 : 0
            let token = identity ? identity.token : this.loadData("token");
            let reqId = await this.getReqID(identity);
            let comicData = await this.networkGet(
                `${this.detailApiUrl}/api/v3/comic2/${comicId}?in_mainland=true&request_id=${reqId}`,
                this.buildHeaders(identity)
            )
            if (comicData.status !== 200) {
                throw `Invalid status code: ${comicData.status}`
            }
            let comic_id = JSON.parse(comicData.body).results.comic.uuid
            let res = await this.networkPost(
                `${this.apiUrl}/api/v3/member/collect/comic`,
                {
                    ...this.buildHeaders(identity),
                    "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
                },
                `comic_id=${comic_id}&is_collect=${is_collect}&authorization=Token+${token}`
            )
            if (res.status === 401) {
                throw `Login expired`;
            }
            if (res.status !== 200) {
                throw `Invalid status code: ${res.status}`
            }
            return "ok"
        }),
        loadComics: (page, folder) => this.withDeviceContext(async identity => {
            let ordering = this.loadSetting('favorites_ordering') || '-datetime_updated';
            var res = await this.networkGet(
                `${this.apiUrl}/api/v3/member/collect/comics?limit=30&offset=${(page - 1) * 30}&free_type=1&ordering=${ordering}`,
                this.buildHeaders(identity)
            )

            if (res.status === 401) {
                throw `Login expired`
            }

            if (res.status !== 200) {
                throw `Invalid status code: ${res.status}`
            }

            let data = JSON.parse(res.body)

            function parseComic(comic) {
                if (comic["comic"] !== null && comic["comic"] !== undefined) {
                    comic = comic["comic"]
                }
                let tags = []
                if (comic["theme"] !== null && comic["theme"] !== undefined) {
                    tags = comic["theme"].map(t => t["name"])
                }
                let author = null

                if (Array.isArray(comic["author"]) && comic["author"].length > 0) {
                    author = comic["author"][0]["name"]
                }

                return {
                    id: comic["path_word"],
                    title: comic["name"],
                    subTitle: author,
                    cover: comic["cover"],
                    tags: tags,
                    description: comic["datetime_updated"]
                }
            }

            return {
                comics: data["results"]["list"].map(parseComic),
                maxPage: (data["results"]["total"] - (data["results"]["total"] % 21)) / 21 + 1
            }
        })
    }

    comic = {
        loadInfo: (id) => this.withDeviceContext(async identity => {
            let getChapters = async (id, groups) => {
                if (!groups || typeof groups !== "object" || Array.isArray(groups)) {
                    throw "Invalid chapter groups";
                }
                const keys = Object.keys(groups);
                if (!keys.length || keys.some(key => {
                    const path = groups[key]?.path_word;
                    return typeof path !== "string" || !path.trim();
                })) {
                    throw "Invalid chapter groups";
                }
                const state = { aborted: false };
                const result = {};
                const fetchGroup = async group => {
                    const eps = new Map();
                    let total = 1;
                    try {
                        const path = groups[group].path_word;
                        for (let offset = 0; offset < total; offset += 100) {
                            if (state.aborted) return eps;
                            const reqId = await this.getReqID(identity, state);
                            if (state.aborted) return eps;
                            const res = await Network.get(
                                `${this.detailApiUrl}/api/v3/comic/${id}/group/${path}/chapters?limit=100&offset=${offset}&platform=1`,
                                this.buildHeaders(identity)
                            );
                            if (state.aborted) return eps;
                            if (res.status !== 200) {
                                state.aborted = true;
                                if (res.status === 210) CopyManga.parse210Response(res.body);
                                throw `Invalid status code: ${res.status}`;
                            }
                            const data = JSON.parse(res.body).results;
                            if (offset === 0) total = data.total;
                            for (const chapter of data.list) {
                                eps.set(chapter.uuid, chapter.name);
                            }
                        }
                    } catch (err) {
                        // 在分组内同步中止，避免等待 Promise.all 传递异常时其他分组继续翻页。
                        state.aborted = true;
                        throw err;
                    }
                    return eps;
                };
                await Promise.all(keys.map(async group => {
                    result[group] = await fetchGroup(group);
                }));
                if (this.isAppVersionAfter("1.3.0")) {
                    // 支持多分组
                    let sortedResult = new Map();
                    for (let key of keys) {
                        let name = groups[key]["name"];
                        sortedResult.set(name, result[key]);
                    }
                    return sortedResult;
                } else {
                    // 合并所有分组
                    let merged = new Map();
                    for (let key of keys) {
                        for (let [k, v] of result[key]) {
                            merged.set(k, v);
                        }
                    }
                    return merged;
                }
            }

            let getFavoriteStatus = async (id) => {
                let res = await this.networkGet(`${this.detailApiUrl}/api/v3/comic2/${id}/query`, this.buildHeaders(identity));
                if (res.status !== 200) {
                    throw `Invalid status code: ${res.status}`;
                }
                return JSON.parse(res.body).results.collect != null;
            }
            let reqId = await this.getReqID(identity);
            let results = await Promise.all([
                this.networkGet(
                    `${this.detailApiUrl}/api/v3/comic2/${id}?in_mainland=true&request_id=${reqId}`,
                    this.buildHeaders(identity)
                ),
                getFavoriteStatus.bind(this)(id)
            ])

            if (results[0].status !== 200) {
                throw `Invalid status code: ${results[0].status}`;
            }

            let data = JSON.parse(results[0].body).results;
            let comicData = data.comic;

            let title = comicData.name;
            let cover = comicData.cover;
            let authors = comicData.author.map(e => e.name);
            // author_path_word_dict长度限制为最大100
            if (Object.keys(this.author_path_word_dict).length > 100) {
                this.author_path_word_dict = {};
            }
            // 储存author对应的path_word
            comicData.author.forEach(e => (this.author_path_word_dict[e.name] = e.path_word));
            let tags = comicData.theme.map(e => e?.name).filter(name => name !== undefined && name !== null);
            let updateTime = comicData.datetime_updated ? comicData.datetime_updated : "";
            let description = comicData.brief;
            let chapters = await getChapters(id, data.groups);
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
                isFavorite: results[1],
                subId: comicData.uuid
            }
        }),
        loadEp: (comicId, epId) => this.withDeviceContext(async identity => {
            const maxAttempts = 3;
            for (let attempt = 1; attempt <= maxAttempts; attempt++) {
                let reqId = await this.getReqID(identity);
                const res = await Network.get(
                    `${this.detailApiUrl}/api/v3/comic/${comicId}/chapter/${epId}?platform=1`,
                    this.buildHeaders(identity)
                );

                if (res.status === 210) {
                    const { seconds, displayMsg } = CopyManga.parse210Response(res.body, { allowWait: true });
                    if (attempt === maxAttempts) {
                        throw `Rate limit retry exhausted after ${maxAttempts} attempts: ${displayMsg}`;
                    }
                    await new Promise(resolve => setTimeout(resolve, seconds * 1000));
                    continue;
                }

                if (res.status !== 200) {
                    throw `Invalid status code: ${res.status}`;
                }

                let data = JSON.parse(res.body);
                // Handle image link sorting
                let imagesUrls = data.results.chapter.contents.map((e) => e.url);
                let orders = Array.isArray(data.results.chapter.words)
                    ? data.results.chapter.words
                    : imagesUrls.map((_, i) => i);

                // Replace origin images urls to selected quality images urls
                let hdImagesUrls = imagesUrls.map((url) =>
                    url.replace(/([./])[ch]\d+x\.[a-zA-Z]+$/, `$1c${this.imageQuality}x.webp`)
                )

                let images = new Array(hdImagesUrls.length).fill(""); // Initialize an array with the same length as imagesUrls

                // Arrange images according to orders
                for (let i = 0; i < hdImagesUrls.length; i++) {
                    images[orders[i]] = hdImagesUrls[i];
                }

                return {
                    images: images,
                };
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
        loadComments: (comicId, subId, page, replyTo) => this.withDeviceContext(async identity => {
            let url = `${this.apiUrl}/api/v3/comments?comic_id=${subId}&limit=20&offset=${(page - 1) * 20}`;
            if (replyTo) {
                url = url + `&reply_id=${replyTo}&_update=true`;
            }
            let res = await this.networkGet(
                url,
                this.buildHeaders(identity),
                "210：注冊用戶一天可以發5條評論"
            );

            if (res.status !== 200) {
                throw `Invalid status code: ${res.status}`;
            }

            let data = JSON.parse(res.body);

            let total = data.results.total;

            return {
                comments: data.results.list.map(e => {
                    return {
                        userName: replyTo ? `${e.user_name}  👉  ${e.parent_user_name}` : e.user_name, // 拷贝的回复页并没有楼中楼（所有回复都在一个response中），但会显示谁回复了谁。所以加上👉显示。
                        avatar: e.user_avatar,
                        content: e.comment,
                        time: e.create_at,
                        replyCount: e.count,
                        id: e.id,
                    }
                }),
                maxPage: (total - (total % 20)) / 20 + 1,
            }
        }),
        sendComment: (comicId, subId, content, replyTo) => this.withDeviceContext(async identity => {
            let token = identity ? identity.token : this.loadData("token");
            if (!token) {
                throw "未登录"
            }
            if (!replyTo) {
                replyTo = '';
            }
            let res = await this.networkPost(
                `${this.apiUrl}/api/v3/member/comment`,
                {
                    ...this.buildHeaders(identity),
                    "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
                },
                `comic_id=${subId}&comment=${encodeURIComponent(content)}&reply_id=${replyTo}`,
            );

            if (res.status === 401) {
                throw `Login expired`;
            }

            if (res.status !== 200) {
                throw `Invalid status code: ${res.status}`;
            } else {
                return "ok"
            }
        }),
        loadChapterComments: (comicId, epId, page, replyTo) => this.withDeviceContext(async identity => {
            let url = `${this.apiUrl}/api/v3/roasts?chapter_id=${epId}&limit=20&offset=${(page - 1) * 20}`;
            let res = await this.networkGet(
                url,
                this.buildHeaders(identity),
            );

            if (res.status !== 200) {
                throw `Invalid status code: ${res.status}`;
            }

            let data = JSON.parse(res.body);

            let total = data.results.total;

            return {
                comments: data.results.list.map(e => {
                    return {
                        userName: e.user_name,
                        avatar: e.user_avatar,
                        content: e.comment,
                        time: e.create_at,
                        replyCount: null,
                        id: null,
                    }
                }),
                maxPage: (total - (total % 20)) / 20 + 1,
            }
        }),
        sendChapterComment: (comicId, epId, content, replyTo) => this.withDeviceContext(async identity => {
            let token = identity ? identity.token : this.loadData("token");
            if (!token) {
                throw "未登录"
            }
            let res = await this.networkPost(
                `${this.apiUrl}/api/v3/member/roast`,
                {
                    ...this.buildHeaders(identity),
                    "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
                },
                `chapter_id=${epId}&roast=${encodeURIComponent(content)}`,
                "210:评论过于频繁或评论内容过短过长"
            );

            if (res.status === 401) {
                throw `Login expired`;
            }

            if (res.status !== 200) {
                throw `Invalid status code: ${res.status}`;
            } else {
                return "ok"
            }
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
                const host = await pending;
                if (seq !== this._refreshAppApiSeq) return;

                const custom = this.customApiHost;
                const current = this.apiHost;
                if (custom && this.prefersRecommendedApi) {
                    const status = host ? "已使用推荐节点" : "刷新推荐 API 节点失败";
                    UI.showDialog(
                        "推荐 API 节点",
                        `${status}\n当前节点：${current}\n自定义节点：${custom}`,
                        [
                            { text: "关闭", style: "text", callback: () => {} },
                            {
                                text: "切回自定义节点",
                                style: "filled",
                                callback: () => {
                                    if (seq !== this._refreshAppApiSeq) return;
                                    this.deleteData("_prefer_recommended_api");
                                    UI.showMessage(`当前节点：${this.apiHost}`);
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
                    UI.showMessage(`已使用推荐节点：${current}`);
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
                                if (seq !== this._refreshAppApiSeq) return;
                                this.saveData("_prefer_recommended_api", true);
                                UI.showMessage(`已使用推荐节点：${this.apiHost}`);
                            }
                        }
                    ]
                );
            }
        },
        auto_clear_device_info: {
            title: "每次操作使用临时设备信息",
            type: "switch",
            default: false
        },
        // version: {
        //     title: "拷贝版本（重启APP生效）",
        //     type: "input",
        //     default: CopyManga.defaultCopyVersion,
        // },
        // platform: {
        //     title: "平台代号（重启APP生效）",
        //     type: "input",
        //     validator: '^\\d+(?:\\.\\d+)*$',
        //     default: CopyManga.defaultCopyPlatform,
        // },
    }

    /**
     * Check if the current app version is after the target version
     * @param target {string} target version
     * @returns {boolean} true if the current app version is after the target version
     */
    isAppVersionAfter(target) {
        let current = APP.version
        let targetArr = target.split('.')
        let currentArr = current.split('.')
        for (let i = 0; i < 3; i++) {
            if (parseInt(currentArr[i]) < parseInt(targetArr[i])) {
                return false
            }
        }
        return true
    }

    async refreshSearchApi() {
        try {
            const res = await fetch("https://www.copy20.com/search");
            if (res.status !== 200) return null;
            const match = (await res.text()).match(/const countApi = "([^"]+)"/);
            if (match) {
                CopyManga.searchApi = match[1];
            }
        } catch (e) {
            return null;
        }
    }

    async refreshAppApi() {
        const seq = (this._refreshAppApiSeq || 0) + 1;
        this._refreshAppApiSeq = seq;
        try {
            const url = "https://api.copy202602.com/api/v3/system/network2?platform=1";
            const res = await this.withDeviceContext(identity =>
                fetch(url, { headers: this.buildHeaders(identity) })
            );
            if (res.status !== 200) return null;
            const data = await res.json();
            const host = data?.results?.api?.[0]?.[0];
            if (seq !== this._refreshAppApiSeq || !CopyManga.isValidApiHost(host)) return null;
            if (host !== this._runtimeBaseUrl) {
                this.saveData("_recommended_api_host", host);
                this._runtimeBaseUrl = host;
            }
            return host;
        } catch (e) {
            return null;
        }
    }
}
