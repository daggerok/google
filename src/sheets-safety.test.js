// The app may change only its own tab and only the row the user picked: the real helpers of main.tsx on a fake Sheets API.
const {loadSheets} = require('./load-sheets');
const {fakeSheetsApi} = require('./fake-sheets');

const HEAD = ['id', 'text', 'createdAt', 'updatedAt'];
const setup = (tabs) => {
    const api = fakeSheetsApi(tabs);
    const {es, createGoogleDS} = loadSheets(api.fetch);
    return {...api, es, ds: createGoogleDS({current: 'tok'}, 'sid', 'Records', async () => 'tok')};
};
const texts = (rows) => rows.slice(1).map(r => r[1]);

describe('es: a tab gets the headers only when its first row is free', () => {
    test('a tab with another first row is refused and nothing is written', async () => {
        const first = ['Month', 'Rent', 'Food', 'Total'];
        const {es, tabs, writes} = setup({Bud: [[...first], ['Jan', '1', '2', '3']]});
        await expect(es('tok', 'sid', 'Bud')).rejects.toMatchObject({code: 'foreign-headers', tab: 'Bud'});
        expect(tabs.Bud[0]).toEqual(first);
        expect(writes).toEqual([]);
    });

    test('one foreign cell among empty ones is enough to refuse', async () => {
        const {es, writes} = setup({Bud: [['', '', 'notes']]});
        await expect(es('tok', 'sid', 'Bud')).rejects.toMatchObject({code: 'foreign-headers'});
        expect(writes).toEqual([]);
    });

    test('our headers are left alone, without a write', async () => {
        const {es, writes} = setup({Records: [[...HEAD], ['a', 'A', '', '']]});
        await es('tok', 'sid', 'Records');
        expect(writes).toEqual([]);
    });

    test.each([['empty', []], ['partly ours', [['ID', 'text']]]])('a tab with %s headers gets all four', async (_, rows) => {
        const {es, tabs} = setup({Records: rows});
        await es('tok', 'sid', 'Records');
        expect(tabs.Records).toEqual([HEAD]);
    });

    test('a missing tab is created with the headers, the others stay', async () => {
        const {es, tabs} = setup({Other: [['x']]});
        await es('tok', 'sid', 'Budget');
        expect(tabs).toEqual({Other: [['x']], Budget: [HEAD]});
    });
});

describe('a row without an id is changed only while it holds the text the user saw', () => {
    const rows = () => ({Records: [[...HEAD], ['', 'A'], ['', 'B'], ['', 'C'], ['', 'D']]});

    test('delete A, then delete B from the old list: C is not lost', async () => {
        const {ds, tabs} = setup(rows());
        const [a, b] = await ds.list();
        await ds.remove(a.id, a.text);
        await expect(ds.remove(b.id, b.text)).rejects.toMatchObject({code: 'row-changed'});
        expect(texts(tabs.Records)).toEqual(['B', 'C', 'D']);
    });

    test('an edit from the old list does not overwrite the row that moved up', async () => {
        const {ds, tabs} = setup(rows());
        const [a, b] = await ds.list();
        await ds.remove(a.id, a.text);
        await expect(ds.update(b.id, 'B2', b.text)).rejects.toMatchObject({code: 'row-changed'});
        expect(texts(tabs.Records)).toEqual(['B', 'C', 'D']);
    });

    const copied = () => ({Records: [[...HEAD], ['a', 'A'], ['b', 'B'], ['a', 'A copy']]});

    test('a row copied by hand gets an id of its own, and deleting it keeps the original', async () => {
        const {ds, tabs} = setup(copied());
        const [a, , copy] = await ds.list();
        expect([a.id, copy.id]).toEqual(['a', 'row-4']);
        await ds.remove(copy.id, copy.text);
        expect(texts(tabs.Records)).toEqual(['A', 'B']);
    });

    test('an edit of the copy does not touch the original', async () => {
        const {ds, tabs} = setup(copied());
        const [, , copy] = await ds.list();
        await ds.update(copy.id, 'C', copy.text);
        expect(texts(tabs.Records)).toEqual(['A', 'B', 'C']);
    });

    test('a copy that moved is refused, not mistaken for another row', async () => {
        const {ds, tabs} = setup({Records: [[...HEAD], ['b', 'B'], ['a', 'A'], ['a', 'A copy'], ['', 'D']]});
        const [b, , copy] = await ds.list();
        await ds.remove(b.id, b.text);
        await expect(ds.remove(copy.id, copy.text)).rejects.toMatchObject({code: 'row-changed'});
        expect(texts(tabs.Records)).toEqual(['A', 'A copy', 'D']);
    });

    test('a row with an id is found by the id wherever it moved', async () => {
        const {ds, tabs} = setup({Records: [[...HEAD], ['a', 'A'], ['b', 'B'], ['c', 'C']]});
        await ds.remove('a', 'A');
        await ds.remove('b', 'B');
        expect(texts(tabs.Records)).toEqual(['C']);
    });
});
