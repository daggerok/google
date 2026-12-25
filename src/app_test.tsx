// The whole app in a DOM (happy-dom) on a fake Sheets API with made-up records. Run by `bun test` only: jest has no
// TSX transform here, and its default pattern does not match the `_test` name.
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test} from 'bun:test';
import {GlobalRegistrator} from '@happy-dom/global-registrator';
import {fakeSheetsApi} from './fake-sheets.js';

const HEAD = ['id', 'text', 'createdAt', 'updatedAt'];
const CONFIG = 'gsd.config.v1';
const rec = (id: string) => [id.toLowerCase(), id, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'];
const native = {fetch: globalThis.fetch, Response: globalThis.Response, Headers: globalThis.Headers};
const pause = (ms: number) => new Promise(ok => setTimeout(ok, ms));
const until = async (what: string, ok: () => unknown) => {
    for (let i = 0; i < 200; i++) {
        if (ok()) return;
        await pause(10);
    }
    throw new Error(`timeout: ${what}\n${document.body.textContent?.slice(-600)}`);
};
const all = <T extends Element = HTMLElement>(sel: string) => Array.from(document.querySelectorAll<T>(sel));
const button = (text: string) => all<HTMLButtonElement>('button').filter(b => b.textContent?.trim() === text).at(-1)!;
const trash = (id: string) => document.querySelector<HTMLButtonElement>(`[data-delete="${id}"]`);
const confirmButton = () => document.querySelector<HTMLButtonElement>('dialog [data-confirm]');
const type = async (field: string, text: string) => {
    const input = document.querySelector<HTMLInputElement>(`[data-field="${field}"]`)!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    for (let i = 1; i <= text.length; i++) {
        set.call(input, text.slice(0, i));
        input.dispatchEvent(new Event('input', {bubbles: true}));
        await pause(15);
    }
};

let api: ReturnType<typeof fakeSheetsApi>;
let run = 0;
// An app of an earlier test may still be loading its sheet: its token leads it to its own API, not to the current one
const apis = new Map<string, ReturnType<typeof fakeSheetsApi>>();
const texts = (tab: string) => api.tabs[tab].slice(1).map((r: string[]) => r[1]);
const local = () => JSON.parse(localStorage.getItem('gsd.test.records') ?? '[]').map((r: { text: string }) => r.text);
const start = async (backend: 'google' | 'local', settingsTab: 'google' | 'local', tabs: Record<string, string[][]>, localTexts: string[] = []) => {
    api = fakeSheetsApi(tabs);
    apis.set(`Bearer tok${++run}`, api);
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
        const own = apis.get(new Headers(init?.headers).get('Authorization') ?? '');
        if (!own) throw new Error(`no token in the request: ${url}`);
        await pause(5);
        return own.fetch(url, init);
    }) as typeof fetch;
    localStorage.setItem('gsd.test.records', JSON.stringify(localTexts.map(x => {
        const [id, text, createdAt, updatedAt] = rec(x);
        return {id, text, createdAt, updatedAt};
    })));
    localStorage.setItem(CONFIG, JSON.stringify({
        preferredBackend: backend, localStorageKey: 'gsd.test.records', settingsOpen: true, settingsTab,
        google: {clientId: 'demo-client', spreadsheetId: 'sid', sheetName: 'Records', lastAccountEmail: 'demo@example.com'},
    }));
    document.body.innerHTML = '<div id="root"></div>';
    await import(`./main.tsx?run=${run}`);
    await until('the app is up', () => document.querySelector('.settings-wrap'));
    if (backend === 'google') await until('the sheet is loaded', () => trash('a') && !trash('a')!.disabled);
};

const roots: { unmount: () => void }[] = [];
beforeAll(async () => {
    GlobalRegistrator.register({url: 'http://localhost/'});
    Object.assign(globalThis, native);
    (window as any).google = {accounts: {oauth2: {
        initTokenClient: (c: any) => ({requestAccessToken: () => c.callback({access_token: `tok${run}`})}),
        revoke: () => {},
    }}};
    // After the DOM is there: react-dom looks for it when it loads
    const client = {...await import('react-dom/client')};
    const createRoot: typeof client.createRoot = (...args) => {
        const root = client.createRoot(...args);
        roots.push(root);
        return root;
    };
    mock.module('react-dom/client', () => ({...client, createRoot, default: {...client, createRoot}}));
});
// React work left from a test would run after the DOM is gone and fail the whole run ("window is not defined")
afterEach(async () => {
    expect(roots.length).toBe(1);
    roots.pop()!.unmount();
    await pause(20);
});
beforeEach(() => localStorage.removeItem(CONFIG));
afterAll(async () => {
    await GlobalRegistrator.unregister();
    Object.assign(globalThis, native);
});

describe('GO-1: a delete removes one record, after a question', () => {
    for (const backend of ['google', 'local'] as const) test(`double click on the trash icon, ${backend}`, async () => {
        await start(backend, backend, {Records: [HEAD, ...['A', 'B', 'C'].map(rec)]}, ['A', 'B', 'C']);
        await until('rows', () => trash('a'));
        const stored = () => backend === 'google' ? texts('Records') : local();
        trash('a')!.click();
        trash('a')!.click();
        await until('question', confirmButton);
        expect(document.querySelector('dialog')!.textContent).toContain('A');
        expect(stored()).toEqual(['A', 'B', 'C']);
        confirmButton()!.dispatchEvent(new MouseEvent('click', {bubbles: true, detail: 2}));
        await pause(50);
        expect(stored()).toEqual(['A', 'B', 'C']);
        confirmButton()!.click();
        await until('A is gone', () => !trash('a'));
        expect(stored()).toEqual(['B', 'C']);
        expect(confirmButton()).toBeNull();
    });

    test('cancel deletes nothing, and the trash icons are off while a delete runs', async () => {
        await start('google', 'google', {Records: [HEAD, ...['A', 'B', 'C'].map(rec)]});
        trash('a')!.click();
        await until('question', confirmButton);
        button('Cancel').click();
        await until('closed', () => !confirmButton());
        expect(texts('Records')).toEqual(['A', 'B', 'C']);
        trash('a')!.click();
        await until('question', confirmButton);
        confirmButton()!.click();
        await until('busy', () => trash('b')!.disabled);
        await until('done', () => !trash('a') && !trash('b')!.disabled);
        expect(texts('Records')).toEqual(['B', 'C']);
    });
});

describe('GO-2: typing in the settings never changes a spreadsheet', () => {
    const tabs = () => ({Records: [HEAD, rec('A')], Bud: [['Month', 'Rent', 'Food', 'Total'], ['Jan', '1', '2', '3']]});

    test('a tab name typed letter by letter writes nothing, attach creates one tab', async () => {
        await start('google', 'google', tabs());
        await type('sheetName', 'Budget');
        await type('spreadsheetId', 'another-document');
        await pause(100);
        expect(api.writes).toEqual([]);
        expect(JSON.parse(localStorage.getItem(CONFIG)!).google).toMatchObject({spreadsheetId: 'sid', sheetName: 'Records'});
        await type('spreadsheetId', 'sid');
        button('Attach spreadsheet').click();
        await until('attached', () => JSON.parse(localStorage.getItem(CONFIG)!).google.sheetName === 'Budget');
        expect(Object.keys(api.tabs)).toEqual(['Records', 'Bud', 'Budget']);
        expect(api.tabs.Bud).toEqual(tabs().Bud);
    });

    test('attaching a tab with other data is refused, the old tab stays in use', async () => {
        await start('google', 'google', tabs());
        await type('sheetName', 'Bud');
        button('Attach spreadsheet').click();
        await until('error', () => document.body.textContent!.includes('The first row of tab "Bud" holds other data'));
        expect(api.writes).toEqual([]);
        expect(JSON.parse(localStorage.getItem(CONFIG)!).google.sheetName).toBe('Records');
    });

    test('Connect in local mode neither shows nor touches the remembered sheet', async () => {
        await start('local', 'google', {Bud: tabs().Bud}, ['L']);
        button('Connect').click();
        await until('connected', () => button('Disconnect'));
        await pause(400);
        expect(api.writes).toEqual([]);
        expect(trash('l')).not.toBeNull();
    });
});

describe('GO-3: "Clear all records" clears the storage of its own tab, after a question', () => {
    test.each([['local', ['A', 'B'], []], ['google', [], ['L']]] as const)('%s tab while Google is active', async (tab, sheetLeft, localLeft) => {
        await start('google', tab, {Records: [HEAD, rec('A'), rec('B')]}, ['L']);
        button('Clear all records').click();
        await until('question', confirmButton);
        const question = document.querySelector('dialog')!.textContent!;
        expect(question).toContain(tab === 'local' ? 'key gsd.test.records' : 'tab Records');
        expect(question).toContain(tab === 'local' ? 'Records: 1' : 'Records: 2');
        expect([texts('Records'), local()]).toEqual([['A', 'B'], ['L']]);
        confirmButton()!.click();
        await until('cleared', () => (tab === 'local' ? local() : texts('Records')).length === 0);
        await pause(50);
        expect([texts('Records'), local()]).toEqual([[...sheetLeft], [...localLeft]]);
        // The list is read again after the clear, then the screen follows
        await until('the screen shows the right storage', () => Boolean(trash('a')) === (tab === 'local'));
    });
});

describe('GO-7: an edit on the desktop keeps the line breaks', () => {
    test('Enter saves the text with its lines, Shift+Enter does not save', async () => {
        await start('local', 'local', {Records: [HEAD]}, ['milk\nbread']);
        await until('edit button', () => document.querySelector('td button[data-tip="Edit"]'));
        document.querySelector<HTMLButtonElement>('td button[data-tip="Edit"]')!.click();
        await until('editor', () => document.querySelector('td textarea'));
        const editor = document.querySelector<HTMLTextAreaElement>('td textarea')!;
        expect(editor.value).toBe('milk\nbread');
        const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
        set.call(editor, 'milk\nbread!');
        editor.dispatchEvent(new Event('input', {bubbles: true}));
        await pause(20);
        editor.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', shiftKey: true, bubbles: true}));
        await pause(20);
        expect(local()).toEqual(['milk\nbread']);
        editor.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
        await until('saved', () => local()[0] === 'milk\nbread!');
    });
});

describe('GO-6: a column filter keeps the focus while typing', () => {
    test.each(['Text', 'Created'])('%s filter of the desktop table', async column => {
        await start('local', 'local', {Records: [HEAD]}, ['A', 'B']);
        await until('rows', () => trash('a'));
        const input = document.querySelector<HTMLInputElement>(`th input[title="Filter by ${column}"]`)!;
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        input.focus();
        for (const value of ['2', '20', '202']) {
            set.call(input, value);
            input.dispatchEvent(new Event('input', {bubbles: true}));
            await pause(15);
            expect(input.isConnected).toBe(true);
            expect(document.activeElement).toBe(input);
            expect(input.value).toBe(value);
        }
    });
});
