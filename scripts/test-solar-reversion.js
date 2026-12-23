const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const Decimal = require(path.join(root, 'src/js/break_infinity.js'));
const game = fs.readFileSync(path.join(root, 'src/js/game.js'), 'utf8');
const dialog = { open: false, shown: 0, showModal() { this.open = true; this.shown++; } };
const context = vm.createContext({
  Decimal,
  window: { addEventListener() {}, alert() {} },
  document: { addEventListener() {}, getElementById(id) { return id === 'earthVictoryDialog' ? dialog : null; } }
});
// Load game definitions without starting the browser loop.
vm.runInContext(game.slice(0, game.indexOf('const loadedExistingSave = loadGame();')), context);
const run = code => vm.runInContext(code, context);
run(`render = () => {}; renderArkPlanet = () => {}; saveGame = () => {}; log = () => {};
  state.solarReversions = 8;
  state.planetIndex = 8;
  state.highestUnlockedPlanet = 8;
  state.establishedPlanets = 9;
  state.arkUpgrades.startingWorkers = 2;
  state.echoes = D(25);
  state.planetEchoes = PLANETS.map(() => 1);
  solarReversion();`);
assert.equal(run('state.solarReversions'), 9);
assert.equal(run('state.earthSaved'), false);
assert.equal(dialog.shown, 0);
assert.equal(run('state.planetIndex'), 0);
assert.equal(run('state.highestUnlockedPlanet'), 0);
assert.equal(run('state.establishedPlanets'), 0);
assert.equal(run('state.arkUpgrades.startingWorkers'), 2);
assert.ok(run('state.echoes.eq(25)'));
assert.equal(run('canSolarReversion()'), false);
run('state.planetEchoes = PLANETS.map(() => 1); solarReversion()');
assert.equal(run('state.solarReversions'), 10);
assert.equal(run('state.earthSaved'), true);
assert.equal(dialog.shown, 1);
dialog.open = false;
run('state.planetEchoes = PLANETS.map(() => 1); solarReversion()');
assert.equal(run('state.solarReversions'), 11);
assert.equal(run('state.earthSaved'), true);
assert.equal(dialog.shown, 1);
console.log('Solar reversion tests passed.');
