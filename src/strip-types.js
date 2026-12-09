// Strips TypeScript types from a snippet of main.tsx for the tests.
// Bun does not implement node:module stripTypeScriptTypes, so it uses Bun.Transpiler; Node and jest use the node API.
const nodeModule = require('node:module');

const stripTypeScriptTypes = (code) => {
    if (typeof nodeModule.stripTypeScriptTypes === 'function') return nodeModule.stripTypeScriptTypes(code);
    return new Bun.Transpiler({loader: 'ts'}).transformSync(code);
};

module.exports = {stripTypeScriptTypes};
