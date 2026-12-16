import { host, loginData, response } from './harness.mjs';

export const api = 'https://api.copy202602.com/api/v3/';
export const detail = 'https://mapi.elfgjfghkk.club/api/v3/';
export const book = {
    path_word: 'sample', uuid: 'uid', name: '样本', cover: 'cover',
    author: [{ name: '作者甲', path_word: 'author/a' }, { name: '乙', path_word: 'b' }],
    theme: [{ name: '奇幻' }], datetime_updated: '2025-01-01',
    brief: '简介', status: { display: '连载' },
};
export const groups = {
    main: { path_word: 'main', name: '正文' }, extra: { path_word: 'extra', name: '番外' },
};
export const info = response({ comic: book, groups });
export const collected = response({ collect: {} });
export const groupPage = (uuid, total = 1) => response({ total, list: [{ uuid, name: '章' + uuid }] });
export const episode = words => response({ chapter: {
    words, contents: [{ url: 'a.c800x.jpg' }, { url: 'b/h100x.png' }, { url: 'raw.jpg' }],
} });
export const wait = seconds => ({
    status: 210, body: JSON.stringify({ results: { detail: `Expected available in ${seconds} seconds` } }),
});
export const restricted = {
    status: 210,
    body: JSON.stringify({ message: 'Expected available in 3 seconds',
        results: { detail: '更新最新 APP Login expired ' + 'x'.repeat(220) } }),
};
const card = { id: 'sample', title: '样本', subTitle: '作者甲', tags: ['奇幻'], cover: 'cover' };
export const item = { ...card, description: '2025-01-01' };
const listing = response({ list: [{ comic: book }], total: 1 });
const result = { comics: [item], maxPage: 1 };
const shelf = { list: [{ comic: book }] };
const comments = response({ total: 1, list: [{
    user_name: '甲', parent_user_name: '乙', user_avatar: 'avatar', comment: '内容',
    create_at: 'today', count: 2, id: 'c',
}] });
const comment = { userName: '甲', avatar: 'avatar', content: '内容', time: 'today', replyCount: 2, id: 'c' };
export const mainChapters = ['1', ...Array.from({ length: 99 }, (_, i) => 'middle-' + i), '2'];
export const detailMocks = [info, collected,
    response({ total: 101, list: mainChapters.slice(0, 100).map(uuid => ({ uuid, name: '章' + uuid })) }),
    groupPage('3'), groupPage('2', 101)];
const groupUrl = (name, offset) =>
    detail + `comic/sample/group/${name}/chapters?limit=100&offset=${offset}&platform=1`;
const imageHeaders = { headers: { 'User-Agent': 'COPY/3.1.1' } };

// Independent expected values for the baseline. Parity also compares the actual wire trace.
export const cases = [
    {
        name: '探索', run: s => s.explore[0].load(),
        mock: [response({ recComics: shelf, hotComics: [book], newComics: [book],
            finishComics: shelf, rankDayComics: shelf, rankWeekComics: shelf, rankMonthComics: shelf })],
        urls: [api + 'h5/homeIndex2'],
        expected: Object.fromEntries(['推荐', '热门', '最新', '完结', '今日排行', '本周排行', '本月排行']
            .map(name => [name, [card]])),
    },
    {
        name: '分类', run: s => s.categoryComics.load('奇幻', null, ['japan', '*popular'], 2),
        mock: [listing], urls: [api + 'comics?limit=30&offset=30&ordering=-popular&theme=qihuan&top=japan'],
        expected: result,
    },
    {
        name: '排行', run: s => s.categoryComics.load('排行', null, ['male', 'week'], 1),
        mock: [response({ list: [{ comic: book, sort: 3, rise_sort: 1, popular: 125000 }], total: 1 })],
        urls: [api + 'ranks?limit=30&offset=0&_update=true&type=1&audience_type=male&date_type=week'],
        expected: { comics: [{ ...card, description: '3 ▲\n作者甲 等2位\n🔥12.5W' }], maxPage: 1 },
    },
    ...['baseAPI', 'webAPI'].map(search_api => ({
        name: search_api, settings: { search_api }, run: s => s.search.load('a &b', ['name'], 2),
        mock: search_api === 'webAPI' ? [response({}, 503), listing] : [listing], expected: result,
        urls: [...(search_api === 'webAPI' ? ['https://www.copy20.com/search'] : []),
            (search_api === 'baseAPI' ? api + 'search/comic' : 'https://api.copy202602.com/api/kb/web/searchb/comics')
            + '?limit=30&offset=30&q=a%20%26b&q_type=name'],
    })),
    {
        name: '详情、多分组跨页及作者检索',
        run: async s => {
            const detail = await s.comic.loadInfo('sample');
            const action = s.comic.onClickTag('作者', '作者甲');
            return [detail, action, await s.search.load(action.keyword, [], 1)];
        },
        mock: [...detailMocks, listing],
        urls: [detail + 'comic2/sample?in_mainland=true&request_id=', detail + 'comic2/sample/query',
            groupUrl('main', 0), groupUrl('extra', 0), groupUrl('main', 100),
            api + 'comics?limit=30&offset=0&ordering=-datetime_updated&author=author%2Fa'],
        expected: [{
            title: '样本', cover: 'cover', description: '简介', isFavorite: true, subId: 'uid',
            tags: { 作者: ['作者甲', '乙'], 更新: ['2025-01-01'], 标签: ['奇幻'], 状态: ['连载'] },
            chapters: new Map([['正文', new Map(mainChapters.map(id => [id, '章' + id]))], ['番外', new Map([['3', '章3']])]]),
        }, { action: 'search', keyword: '作者:作者甲', param: null }, result],
    },
    {
        name: '签名图片路径与未知后缀', run: s => s.comic.loadEp('a', 'b'),
        urls: [detail + 'comic/a/chapter/b?platform=1'],
        mock: [response({ chapter: { contents: [
            { url: 'https://img.example/a.h900x.jpg?sig=+/=&x=1#keep' },
            { url: '//img.example/c800x.webp#page' }, { url: 'raw?path=/c800x.png' },
            { url: 'path.c300x.bin' }, { url: 'https://img.c400x.jpg' }, { url: 'data:x/c123x.png' },
        ] } })],
        expected: { images: ['https://img.example/a.c1500x.webp?sig=+/=&x=1#keep',
            '//img.example/c1500x.webp#page', 'raw?path=/c800x.png', 'path.c300x.bin',
            'https://img.c400x.jpg', 'data:x/c123x.png'] },
    },
    ...[true, false].map(reorder => ({
        name: reorder ? '读章乱序' : '缺 words 原序', settings: { image_quality: '1200' },
        run: s => s.comic.loadEp('sample', 'ep'), mock: [episode(reorder ? [2, 0, 1] : undefined)],
        urls: [detail + 'comic/sample/chapter/ep?platform=1'],
        expected: { images: reorder ? ['b/c1200x.webp', 'raw.jpg', 'a.c1200x.webp']
            : ['a.c1200x.webp', 'b/c1200x.webp', 'raw.jpg'] },
    })),
    {
        name: '图片与缩略图', run: s => [s.comic.onImageLoad('a', 'sample', 'ep'), s.comic.onThumbnailLoad('b')],
        mock: [], urls: [], expected: [imageHeaders, imageHeaders],
    },
    {
        name: '评论与回复', run: async s => [await s.comic.loadComments('sample', 'uid', 1),
            await s.comic.loadComments('sample', 'uid', 2, 'c'), await s.comic.loadChapterComments('sample', 'ep', 1)],
        mock: [comments, comments, comments],
        urls: [api + 'comments?comic_id=uid&limit=20&offset=0',
            api + 'comments?comic_id=uid&limit=20&offset=20&reply_id=c&_update=true',
            api + 'roasts?chapter_id=ep&limit=20&offset=0'],
        expected: [comment, { ...comment, userName: '甲  👉  乙' }, { ...comment, replyCount: null, id: null }]
            .map(value => ({ comments: [value], maxPage: 1 })),
    },
    {
        name: '发送评论', run: async s => [await s.comic.sendComment('sample', 'uid', 'a+b', 'c'),
            await s.comic.sendChapterComment('sample', 'ep', 'a&b')],
        mock: [response({}), response({})], expected: ['ok', 'ok'],
        urls: [api + 'member/comment', api + 'member/roast'],
        bodies: ['comic_id=uid&comment=a%2Bb&reply_id=c', 'chapter_id=ep&roast=a%26b'],
    },
];

export async function observe(t, key, scenario) {
    const { source, requests, delays } = host(t, key, {
        data: loginData(key), settings: scenario.settings, mock: scenario.mock,
    });
    // init() normally creates this cache and starts two independent refreshes.
    source.author_path_word_dict = {};
    const output = structuredClone(await scenario.run(source));
    return { output, requests, delays };
}
