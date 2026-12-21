const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const Decimal = require(path.join(root, 'src/js/break_infinity.js'));
const context = vm.createContext({ Decimal, window: {} });
const game = fs.readFileSync(path.join(root, 'src/js/game.js'), 'utf8');
// Load the economy functions without starting the browser game loop.
vm.runInContext(game.slice(0, game.indexOf('function getSkillsForPlanet(')), context);
const run = code => vm.runInContext(code, context);
const equal = (expression, expected) => {
  assert.ok(run(expression).eq(new Decimal(expected)), expression);
};

run(`state.linkGateBuilt = true;
  state.wood = D(100000);
  state.planetStates = {
    1: { linkGateBuilt: true, wood: D(50000), stone: D(0) },
    2: { linkGateBuilt: true, wood: D(20000), stone: D(0) }
  };`);
equal('getAvailableResource(0, "wood")', 107000);
equal('getAvailableResource(1, "wood")', 62000);
assert.equal(run('spendResource(0, "wood", 107001)'), false);
equal('state.wood', 100000);
assert.equal(run('spendResource(0, "wood", 106000)'), true);
equal('state.wood', 0);
equal('state.planetStates[1].wood', 45000);
equal('state.planetStates[2].wood', 19000);

run('state.linkShareRate = 1');
equal('getAvailableResource(0, "wood")', 64000);
assert.equal(run('spendResource(0, "wood", 64000)'), true);
equal('state.planetStates[1].wood', 0);
equal('state.planetStates[2].wood', 0);

run(`state.linkShareRate = 0.1;
  state.wood = D(0);
  state.planetStates[1].wood = D("1e400");
  state.planetStates[2].wood = D(0);`);
equal('getAvailableResource(0, "wood")', '1e399');
assert.equal(run('spendResource(0, "wood", D("1e399"))'), true);
equal('state.planetStates[1].wood', '9e399');

run('state.linkGateBuilt = false; state.wood = D(5)');
equal('getAvailableResource(0, "wood")', 5);
assert.equal(run('spendResource(0, "wood", 6)'), false);

const storageContext = vm.createContext({
  Decimal,
  window: { addEventListener() {} },
  document: { addEventListener() {}, getElementById() { return null; } }
});
vm.runInContext(fs.readFileSync(path.join(root, 'src/js/storage.js'), 'utf8'), storageContext);
storageContext.oldSave = {
  version: 12,
  state: {
    planetIndex: 0, linkGateBuilt: true, wood: 900, stone: 600,
    linkNetwork: { wood: 900, stone: 600 },
    planetStates: { 1: { linkGateBuilt: true }, 2: { linkGateBuilt: true } }
  }
};
const migrated = vm.runInContext('migrateSave(oldSave)', storageContext);
assert.equal(migrated.version, 13);
assert.ok(new Decimal(migrated.state.wood).eq(300));
assert.ok(new Decimal(migrated.state.planetStates[1].wood).eq(300));
assert.ok(new Decimal(migrated.state.planetStates[2].stone).eq(200));
assert.equal(migrated.state.linkShareRate, 0.10);
console.log('Link stockpile tests passed.');
