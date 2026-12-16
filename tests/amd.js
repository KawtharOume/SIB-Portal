// Loads a SuiteScript AMD module in Node, with stand-ins for its dependencies.
const fs = require('fs');
const path = require('path');
module.exports = function load(file, mocks) {
  let out;
  const define = (deps, factory) => {
    out = factory(...deps.map(d => mocks[d] || mocks[d.replace('./', '')] || {}));
  };
  new Function('define', fs.readFileSync(path.join(__dirname, '..', file), 'utf8'))(define);
  return out;
};
