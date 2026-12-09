// The inline <head> script of index.html and the theme helpers of main.tsx must agree for every stored record
// and every system setting. Same shape as token-retry.test.js: the real helpers are cut out of main.tsx.
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {stripTypeScriptTypes} = require('./strip-types');

const source = readFileSync(path.join(__dirname, 'main.tsx'), 'utf8');
const html = readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const start = source.indexOf('// THEME-START');
const end = source.indexOf('// THEME-END');
if (start === -1 || end === -1 || end < start) throw new Error('main.tsx layout changed: THEME-START .. THEME-END not found');
const region = stripTypeScriptTypes(source.slice(start, end));
const {isDarkTheme, readThemePref, themeTitleKey} = new Function(`${region}\nreturn { isDarkTheme, readThemePref, themeTitleKey };`)();
const boot = html.match(/<script id="theme-boot">([\s\S]*?)<\/script>/)[1];
const key = source.match(/const APP_CONFIG_KEY = '([^']+)'/)[1];

const runBoot = (raw, sys) => {
    const classes = new Set();
    const dataset = {};
    const store = {getItem: k => (k === key ? raw : null)};
    const win = {matchMedia: () => ({matches: sys})};
    const doc = {documentElement: {classList: {toggle: (c, on) => (on ? classes.add(c) : classes.delete(c))}, dataset}};
    new Function('localStorage', 'window', 'document', boot)(store, win, doc);
    return {dark: classes.has('dark'), mode: dataset.themeMode};
};

describe('theme boot script = main.tsx', () => {
    const records = [
        null, '', '{}', '{"theme":"light"}', '{"theme":"dark"}', '{"theme":"system"}', '{"theme":"junk"}', '{"theme":1}', 'not json', '[]',
        '{"theme":"dark","locale":"ru","google":{"clientId":"x"}}',
    ];
    for (const raw of records) {
        for (const sys of [false, true]) {
            test(`record ${JSON.stringify(raw)}, system ${sys ? 'dark' : 'light'}`, () => {
                const mode = readThemePref(raw);
                expect(runBoot(raw, sys)).toEqual({dark: isDarkTheme(mode, sys), mode});
            });
        }
    }

    test('a storage that throws gives system', () => {
        const classes = new Set();
        const dataset = {};
        const store = {getItem: () => { throw new Error('blocked'); }};
        const doc = {documentElement: {classList: {toggle: (c, on) => (on ? classes.add(c) : classes.delete(c))}, dataset}};
        new Function('localStorage', 'window', 'document', boot)(store, {matchMedia: () => ({matches: true})}, doc);
        expect(dataset.themeMode).toBe('system');
        expect(classes.has('dark')).toBe(true);
    });

    test('the record key is the one the app saves under', () => {
        expect(key).toBe('gsd.config.v1');
        expect(boot).toContain(`'${key}'`);
    });
});

describe('theme helpers', () => {
    test('isDarkTheme', () => {
        expect(isDarkTheme('light', true)).toBe(false);
        expect(isDarkTheme('dark', false)).toBe(true);
        expect(isDarkTheme('system', true)).toBe(true);
        expect(isDarkTheme('system', false)).toBe(false);
    });
    test('title keys name the mode in use and the system look', () => {
        expect(themeTitleKey('light', true)).toBe('header.theme.light');
        expect(themeTitleKey('dark', false)).toBe('header.theme.dark');
        expect(themeTitleKey('system', true)).toBe('header.theme.systemDark');
        expect(themeTitleKey('system', false)).toBe('header.theme.systemLight');
    });
});
