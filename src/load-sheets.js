// Loads the real Sheets helpers of main.tsx (kept single-file on purpose) for the tests, with an injected fetch.
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {stripTypeScriptTypes} = require('./strip-types');

const source = readFileSync(path.join(__dirname, 'main.tsx'), 'utf8');
// From the fetch wrapper (gf) through createGoogleDS: every Sheets helper and the retry wrapper.
const start = source.indexOf('const gf = async');
const end = source.indexOf('// SVG ICONS');
if (start === -1 || end === -1 || end < start) throw new Error('main.tsx layout changed: gf .. createGoogleDS not found');
const region = stripTypeScriptTypes(source.slice(start, source.lastIndexOf('// ====', end)));

const loadSheets = (fetch) => new Function(
    'fetch', 'dbg', 'jp', 'nid', 'sr', 'surl', 'now', 'uid', 'em', 'SHEETS_API', 'USERINFO', 'DEFAULT_SHEET', 'SHEET_HEADERS',
    `${region}\nreturn { withTokenRetry, createGoogleDS, es };`,
)(
    fetch, () => {}, (s, f) => { try { return JSON.parse(s); } catch { return f; } }, v => v, (t, c) => `${t}!${c}`,
    id => `https://docs.google.com/spreadsheets/d/${id}/edit`, () => '2026-10-25T00:00:00.000Z', () => 'uid-1',
    e => (e instanceof Error ? e.message : String(e)), 'https://sheets.test/v4', 'https://userinfo.test', 'Records',
    ['id', 'text', 'createdAt', 'updatedAt'],
);

module.exports = {loadSheets};
