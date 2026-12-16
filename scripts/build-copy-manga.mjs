// node scripts/build-copy-manga.mjs [--check]
import { readFileSync, writeFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { Metadata, Limits, Defaults, Categories } from '../src/copy_manga/protocol.mjs';
import { Session, Account, ImageHeaders, Device } from '../src/copy_manga/session.mjs';
import { RequestId, Transport, Routing, Refresh } from '../src/copy_manga/transport.mjs';
import { Explore, Catalog } from '../src/copy_manga/catalog.mjs';
import { Comic } from '../src/copy_manga/comic.mjs';
import { Settings } from '../src/copy_manga/settings.mjs';
import * as single from '../src/copy_manga/single.mjs';
import { MergedFavorites } from '../src/copy_manga/merge.mjs';
import * as multi from '../src/copy_manga/multi.mjs';
import { Metadata as NextMetadata, Limits as NextLimits, Defaults as NextDefaults, Categories as NextCategories } from '../src/copy_manga_next/protocol.mjs';
import { Session as NextSession, Account as NextAccount, ImageHeaders as NextImageHeaders, Device as NextDevice } from '../src/copy_manga_next/session.mjs';
import { RequestId as NextRequestId, Transport as NextTransport, Routing as NextRouting, Refresh as NextRefresh } from '../src/copy_manga_next/transport.mjs';
import { Explore as NextExplore, Catalog as NextCatalog } from '../src/copy_manga_next/catalog.mjs';
import { Comic as NextComic } from '../src/copy_manga_next/comic.mjs';
import { Settings as NextSettings } from '../src/copy_manga_next/settings.mjs';
import * as nextSingle from '../src/copy_manga_next/single.mjs';

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--check')) {
    throw new Error('Usage: node scripts/build-copy-manga.mjs [--check]');
}
const checkOnly = args.includes('--check');
const root = new URL('../', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', root), 'utf8'));
const banner = '// Generated from src/copy_manga/ by node scripts/build-copy-manga.mjs. Do not edit.';
const nextBanner = '// Generated from src/copy_manga_next/ by node scripts/build-copy-manga.mjs. Do not edit.';
const nextFragments = [
    NextMetadata, NextRequestId, NextSession, NextLimits, NextTransport, NextImageHeaders, NextDefaults,
    NextDevice, nextSingle.DeviceContext, NextRouting, NextAccount, NextExplore, NextCategories, NextCatalog,
    nextSingle.Favorites, NextComic, NextSettings, NextRefresh,
];

// The modules are syntax-checked JS templates. Never instantiate them here.
// Function#toString preserves the original class members, comments and literals.
// Fragments use the indentation of their destination in the final class.
function body(fragment) {
    const text = Function.prototype.toString.call(fragment).replace(/\r\n?/g, '\n');
    return text.slice(text.indexOf('{') + 1, text.lastIndexOf('}')).replace(/^\n|\n$/g, '');
}

// Reserve $COPY_ for template markers. Ordinary text such as $token stays literal.
function generate(key, variant, parts = null) {
    const fileName = key + '.js';
    const entries = index.filter(entry => entry.key === key || entry.fileName === fileName);
    const [entry] = entries;
    if (entries.length !== 1 || entry.key !== key || entry.fileName !== fileName ||
        typeof entry.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(entry.version)) {
        throw new Error(`index.json: expected one matching key, fileName and x.y.z version for ${key}`);
    }

    const fragments = parts || [
        Metadata, RequestId, Session, Limits, Transport, ImageHeaders, Defaults,
        Device, variant.DeviceContext, Routing, Account, Explore, Categories, Catalog,
        variant.Favorites, ...(variant === multi ? [MergedFavorites] : []), Comic, Settings, Refresh,
    ];
    const template = fragments.map(body).join('\n\n');
    const blocks = {
        help: variant.help ? body(variant.help) : '',
        accountSettings: body(variant.accountSettings),
        initAccounts: variant.bindings.initAccounts,
    };
    const members = template
        .replace(/^( +)\$COPY_(help|accountSettings|initAccounts),?\n/gm,
            (_, indent, name) => {
                const block = blocks[name];
                if (!block) return '';
                return (name === 'initAccounts' ? indent : '') + block + '\n';
            });
    const values = {
        ...variant.bindings, key: JSON.stringify(key), fileName, version: JSON.stringify(entry.version),
    };
    const rendered = members.replace(/\$COPY_(\w+)/g, (_, slot) => {
        if (!Object.hasOwn(values, slot)) throw new Error(`${fileName}: unknown template slot $COPY_${slot}`);
        return values[slot];
    });
    const code = `${parts ? nextBanner : banner}\nclass CopyManga extends ComicSource {\n\n${rendered}\n}\n`;
    const versions = [...code.matchAll(/^\s*version\s*=\s*"([^"]+)"/gm)];
    if (versions.length !== 1 || versions[0][1] !== entry.version) {
        throw new Error(`${fileName}: expected version = "${entry.version}" from index.json`);
    }
    // Compile as a plain host script without evaluating the source.
    new Script(code, { filename: fileName });
    return { fileName, version: entry.version, expected: Buffer.from(code) };
}

function check(path, { fileName, version, expected }) {
    const actual = readFileSync(path);
    if (actual.equals(expected)) return;
    let offset = 0;
    while (offset < actual.length && offset < expected.length && actual[offset] === expected[offset]) offset++;
    const line = expected.toString('utf8', 0, offset).split('\n').length;
    const diskVersion = actual.toString().match(/^\s*version\s*=\s*["']([^"']+)["']/m)?.[1];
    const reasons = [];
    if (actual.includes(13)) reasons.push('CR detected, expected LF');
    if (diskVersion !== version) reasons.push('expected version ' + version + ', got ' + (diskVersion ?? 'none'));
    if (!reasons.length) reasons.push('content differs');
    throw new Error(fileName + ': ' + reasons.join(', ') +
        ' (first difference at line ' + line + ', byte ' + offset + '). Run node scripts/build-copy-manga.mjs');
}

// Validate both entries before overwriting either source.
const outputs = [
    generate('copy_manga', single),
    generate('copy_manga_multi_accounts', multi),
    generate('copy_manga_next', nextSingle, nextFragments),
];
for (const output of outputs) {
    const { fileName, expected } = output;
    const path = new URL(fileName, root);
    if (checkOnly) {
        try {
            check(path, output);
        } catch (error) {
            console.error(error.message);
            process.exitCode = 1;
            continue;
        }
    } else {
        writeFileSync(path, expected);
    }
    console.log((checkOnly ? 'Checked ' : 'Generated ') + fileName + ' (' + expected.length + ' bytes)');
}
