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

run(`state.tribute = D(100);
  state.planetStates[1].tribute = D(500);
  state.planetStates[2].tribute = D(200);`);
equal('getAvailableResource(0, "aevon")', 100);
run('state.linkGateBuilt = true');
equal('getAvailableResource(0, "aevon")', 170);
assert.equal(run('spendResource(0, "aevon", 160)'), true);
equal('state.tribute', 0);
equal('state.planetStates[1].tribute', 450);
equal('state.planetStates[2].tribute', 190);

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
assert.equal(migrated.version, 16);
assert.ok(new Decimal(migrated.state.wood).eq(300));
assert.ok(new Decimal(migrated.state.planetStates[1].wood).eq(300));
assert.ok(new Decimal(migrated.state.planetStates[2].stone).eq(200));
assert.equal(migrated.state.linkShareRate, 0.10);
storageContext.oldAevonSave = {
  version: 13,
  state: {
    planetIndex: 1, tribute: 12345, prosperityProductionTimer: 321,
    planetStates: { 0: { linkGateBuilt: true }, 1: { linkGateBuilt: true } }
  }
};
const aevonSave = vm.runInContext('migrateSave(oldAevonSave)', storageContext);
assert.ok(new Decimal(aevonSave.state.tribute).eq(12345));
assert.ok(new Decimal(aevonSave.state.planetStates[0].tribute).eq(0));
assert.ok(new Decimal(aevonSave.state.planetStates[1].tribute).eq(12345));
assert.equal(aevonSave.state.planetStates[1].prosperityProductionTimer, 321);
storageContext.oldPlanetUpgrades = {
  version: 14,
  state: {
    planetIndex: 1, xp: 125, prosperityUpgrades: { biomassAccel: 3, mineralAccel: 2, production: 4 },
    planetStates: { 0: {}, 1: {} }
  }
};
const localSave = vm.runInContext('migrateSave(oldPlanetUpgrades)', storageContext);
assert.equal(localSave.version, 16);
assert.equal(localSave.state.planetUpgrades.biomassAccel, 3);
assert.equal(localSave.state.planetStates[0].planetUpgrades.mineralAccel, 2);
assert.equal(localSave.state.xp, 125);
assert.equal(localSave.state.planetStates[0].xp, 0);
assert.equal(localSave.state.prosperityUpgrades.production, 4);

vm.runInContext(game.slice(game.indexOf('function isPlanetResourceUpgrade('), game.indexOf('function installAevonChainUI(')), context);
vm.runInContext(game.slice(game.indexOf('function getArkUpgradeLevel('), game.indexOf('function getArkUpgradeCost(')), context);
vm.runInContext(game.slice(game.indexOf('function getAevonConduitMultiplier('), game.indexOf('function installArkUpgradeUI(')), context);
run('state.aevonChainPurchased = [0, 0, 0, 0, 0, 0, 0]');
equal('getAevonChainCost(0).aevon', 1);
run('state.aevonChainPurchased[0] = 1');
equal('getAevonChainCost(0).aevon', 8);
equal('getAevonChainCost(1).aevon', 50);
run(`state.planetUpgrades = { biomassAccel: 3, mineralAccel: 0 };
  state.xp = 50;
  state.planetStates[1].xp = 900;
  state.linkGateBuilt = true;
  state.aevonChain = [5, 5, 0, 0, 0, 0, 0];
  state.aevonChainPurchased = [5, 5, 0, 0, 0, 0, 0];
  state.aevonChainProgress = [0, 0, 0, 0, 0, 0, 0];
  state.aevonChain.push(0);
  state.aevonChainPurchased.push(0);
  state.aevonChainProgress.push(0);
  state.frontline.established = true;
  state.tribute = D(0);
  state.prosperityUpgrades.production = 0;
  simulateAevonChain(state, 5);`);
assert.equal(run('getAevonChainMilestone(0)'), 1.5);
equal('state.tribute', 37.5);
assert.equal(run('state.aevonChain[0]'), 12);
assert.equal(run('state.aevonChainProgress[1]'), 0.5);
assert.equal(run('getResourceGainMultiplier("wood")'), 1.3);
assert.equal(run('getResourceGainMultiplier("wood", { planetUpgrades: {} })'), 1);
equal('getAvailableResource(0, "xp")', 50);
assert.equal(run('formatPrice(1000)'), '1K');
assert.equal(run('formatPrice("1e15")'), '1.0e15');
for (const [value, expected] of [
  [0, '0'], [999, '999'], [1000, '1K'], [10000, '10K'], [100000, '100K'],
  [1234567, '1.23M'], ['1e9', '1B'], ['1e12', '1T'], ['1e14', '100T'],
  ['1e15', '1.0e15'], ['1e16', '1.0e16'], ['1e300', '1.0e300'], [-1200, '-1.2K']
]) {
  context.notationValue = value;
  assert.equal(run('formatTiered(notationValue)'), expected);
}
assert.equal(run('formatTiered(1.25, 2)'), '1.25');
assert.equal(run('formatDec("1e12")'), '1T');
assert.equal(run('formatAevon("1e12")'), '1T');

vm.runInContext(game.slice(game.indexOf('function createGatherer('), game.indexOf('function getBaseBoostMultiplier(')), context);
run(`function render() {} function saveGame() {} function log() {}
  state.linkGateBuilt = false;
  state.frontline.established = true;
  state.tribute = D(20);
  state.gatherers = Array.from({ length: 12 }, () => createGatherer('wood'));
  buyUpgradedGatherer();`);
equal('state.tribute', 10);
assert.equal(run('state.gatherers.length'), 3);
assert.equal(run('state.gatherers.filter(g => g.upgraded).length'), 1);
run('buyUpgradedGatherer()');
assert.equal(run('state.gatherers.length'), 3);
equal('state.tribute', 10);
console.log('Link stockpile tests passed.');
