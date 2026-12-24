// In-memory Google Sheets API for the tests: tabs are arrays of rows (row 1 = headers). No network, no real account.
const json = (body, status = 200) => new Response(JSON.stringify(body), {status});

const fakeSheetsApi = (tabs, sid = 'sid') => {
    const order = Object.keys(tabs);
    const writes = [];
    const fetch = async (url, init = {}) => {
        const u = decodeURIComponent(String(url));
        const method = init.method || 'GET';
        if (u.includes('userinfo')) return json({email: 'demo@example.com'});
        const path = u.split(`/spreadsheets/${sid}`)[1];
        if (path === undefined) return json({error: {message: `unexpected ${method} ${u}`}}, 404);
        const body = init.body ? JSON.parse(init.body) : null;
        if (method !== 'GET') writes.push(`${method} ${path}`);
        if (path === ':batchUpdate') {
            for (const r of body.requests) {
                if (r.addSheet) {
                    const {title} = r.addSheet.properties;
                    if (tabs[title]) return json({error: {message: 'already exists'}}, 400);
                    tabs[title] = [];
                    order.push(title);
                }
                if (r.deleteDimension) {
                    const {sheetId, startIndex, endIndex} = r.deleteDimension.range;
                    tabs[order[sheetId]].splice(startIndex, endIndex - startIndex);
                }
            }
            return json({});
        }
        const m = path.match(/^\/values\/'?([^'!]+)'?!([A-Z])(\d*):([A-Z])(\d*)(:clear|:append)?/);
        if (!m) return json({sheets: order.map((title, sheetId) => ({properties: {sheetId, title}}))});
        const [, tab, c1, r1, c2, r2, op] = m;
        const rows = tabs[tab];
        if (!rows) return json({error: {message: `no tab ${tab}`}}, 400);
        const [from, to] = [c1.charCodeAt(0) - 65, c2.charCodeAt(0) - 65];
        const first = Number(r1 || 1) - 1;
        const last = r2 ? Number(r2) : rows.length;
        if (op === ':append') rows.push(...body.values);
        else if (op === ':clear') rows.splice(first);
        else if (method === 'PUT') {
            const row = rows[first] ?? (rows[first] = []);
            body.values[0].forEach((v, i) => { row[from + i] = v; });
        } else return json({values: rows.slice(first, last).map(r => Array.from(r, v => v ?? '').slice(from, to + 1))});
        return json({});
    };
    return {fetch, tabs, writes};
};

module.exports = {fakeSheetsApi};
