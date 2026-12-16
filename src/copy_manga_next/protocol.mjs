export class Metadata {
    name = $COPY_name

    key = $COPY_key

    version = $COPY_version

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/Venera-Works/venera-configs@main/$COPY_fileName"
}

export class Limits {
    static copyAppVersion = "3.1.1"

    static copyAppVersionCode = "85"

    static copyAppBuildTime = "2025.05.22"

    static maxRateLimitWaitSeconds = 60

    static clientRestrictionPatterns = [
        /更新最新\s*app/i, /破解版本/, /破解版/, /正版/, /等待\s*1\s*小[時时]/, /client restriction/i
    ]
}

export class Defaults {
    static defaultCopyRegion = "1"

    static defaultImageQuality = "1500"

    // api.copy202601.com is the list host currently returned by the official
    // network2 discovery endpoint; api.copy202602.com remains the bootstrap host.
    static defaultApiUrl = 'api.copy202601.com'

    static discoveryApiUrl = 'api.copy202602.com'

    static searchApi = "/api/v3/search/comic"

    // App-level signing token shared by the 3.1.1 build (the Kuaishou SDK
    // Ks-PkgId suffix captured from the official client). The HMAC key is
    // utf8(tapString); this is what the server recomputes for X-Auth-Signature.
    static tapString = "3af08590311032efe0660550a0563a53"
}

export class Categories {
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
}
