const PLANETS = [
  "Planet I: Verdant Drift",
  "Planet II: Basalt Crown",
  "Planet III: Cinder Reach",
  "Planet IV: Aether Spire",
  "Planet V: Obsidian Halo",
  "Planet VI: Luminous Expanse",
  "Planet VII: Shattered Meridian",
  "Planet VIII: Umbral Garden",
  "Planet IX: Celestial Forge"
];

// 4-step base durations in seconds: Walk (3s), Gather (4s), Return (3s), Turn-in (0s)
const BASE_STEPS = [3, 4, 3, 0];
const STEP_NAMES = ["Walking to node", "Gathering", "Returning to base", "Turning in"];

// Offline progress is capped so long absences cannot create huge resource spikes.
const OFFLINE_CAP_SECONDS = 8 * 60 * 60;
const MIN_OFFLINE_SECONDS = 5;
const OFFLINE_STEP_SECONDS = 1;

// Sprite cap: players can keep building Front Liners (counts/progress/combat still
// use every unit), but only this many graphics are drawn on each scene.
const MAX_FRONTLINER_GRAPHICS = 100;

// Tier 0 makes Aevon directly. Higher tiers create structures every five seconds.
const AEVON_CHAIN_TIERS = [
  { name: 'Inversion Chamber', rate: 1, aevon: 5, biomass: 1, minerals: 1, output: 'Produces 1 Aevon per second per chamber.' },
  { name: 'Temporal Foundry', rate: 0.2, aevon: 50, biomass: 5, minerals: 2, output: 'Creates 1 Inversion Chamber every 5 seconds per foundry.' },
  { name: 'Chrono-Assembly', rate: 0.2, aevon: 500, biomass: 10, minerals: 5, output: 'Creates 1 Temporal Foundry every 5 seconds per assembly.' },
  { name: 'Entropy Harvester', rate: 0.2, aevon: 5000, biomass: 25, minerals: 10, output: 'Creates 1 Chrono-Assembly every 5 seconds per harvester.' },
  { name: 'Phase-Shift Spire', rate: 0.2, aevon: 50000, biomass: 50, minerals: 25, output: 'Creates 1 Entropy Harvester every 5 seconds per spire.' },
  { name: 'Aevon Singularity', rate: 0.2, aevon: 500000, biomass: 100, minerals: 50, output: 'Creates 1 Phase-Shift Spire every 5 seconds per singularity.' },
  { name: 'Solar Rewinder', rate: 0.2, aevon: 5000000, biomass: 250, minerals: 100, output: 'Creates 1 Aevon Singularity every 5 seconds per rewinder.' }
];

// Tier 6 planetary revert: base cost, overpay payout, and explicit concave
// multiplier curves. For mult(s) = 1 + CAP * s / (s + SCALE), marginal log-gain
// strictly decreases with s, so lifting a lagging planet always beats stacking
// more Bound Echoes on an already strong planet (soft "weakest link" bonus).
const REVERT_BASE_AEVON = D('1e9');
const REVERT_BASE_BIOMASS = D('1e9');
const REVERT_BASE_MINERALS = D('1e9');
const REVERT_PLANET_COST_EXPONENT = 2; // (planetIndex + 1)^2
const REVERT_PAYOUT_LOG_FACTOR = 3;    // floor(1 + 3 * log10(spend / baseAevon))
const LOCAL_ECHO_CAP = 4;       // max x5 local Aevon per planet
const LOCAL_ECHO_SCALE = 4;     // s=1 -> x1.8, s=2 -> x2.33, s=4 -> x3
const GLOBAL_ECHO_CAP = 1;      // max x2 per planet, x512 across 9 planets
const GLOBAL_ECHO_SCALE = 3;    // s=1 -> x1.25
const SOLAR_REVERSION_AEVON_PER_WIPED = 0.10; // +10% global Aevon per wiped Bound Echo
const SOLAR_REVERSION_COST_COMPRESSION = 0.7; // Tier 6 base cost x0.7 per Solar Reversion
const SUN_TO_PROXIMA_MASS = 8.2;               // lore: the Sun is 8.2x Proxima Centauri's mass
const SOLAR_REVERSIONS_TO_SAVE_EARTH = 10;     // 9 reversions cover 8.2x; the 10th saves Earth
const REVERT_COMMITMENTS = { min: 1, '2x': 2, '5x': 5, '10x': 10, all: null };

// Ark upgrades are bought with Echoes and survive every planet and Solar Reversion.
const ARK_UPGRADE_DEFS = {
  startingWorkers: { name: 'Landing Crew', max: 5, baseCost: 3, stepCost: 3, effect: '+1 starting gatherer on new planets' },
  prefabQuarry: { name: 'Prefab Quarry', max: 1, baseCost: 5, stepCost: 0, effect: 'Start planets with Quarry unlocked' },
  standingAutomation: { name: 'Standing Automation', max: 2, baseCost: 6, stepCost: 6, effect: 'Lv1: keep Auto-Gatherer • Lv2: keep Auto-Frontliner' },
  rapidDeployment: { name: 'Rapid Deployment', max: 5, baseCost: 4, stepCost: 4, effect: 'x0.85 build times on all planets' },
  aevonduit: { name: 'Aevon Conduit', max: 8, baseCost: 10, growth: 2, effect: '+50% global Aevon production' }
};

const state = {
  planetIndex: 0,
  highestUnlockedPlanet: 0,
  planetStates: {},
  wood: D(99),
  stone: D(0),
  xp: 0,
  tribute: D(0),
  establishedPlanets: 0,
  prosperityProductionTimer: 0, // seconds toward this planet's next colony payout
  // Link Gates: each planet keeps its own local stockpile. Linked planets can spend
  // a throttled share of remote stockpiles (stockpile access only, not income).
  linkShareRate: 0.10,
  prosperityUpgrades: {
    production: 0,
    gathererInflation: 0,
    frontlinerInflation: 0
  },
  planetUpgrades: { biomassAccel: 0, mineralAccel: 0 },
  bases: 1,
  baseCost: 300,
  gathererCost: 30,
  workerBuild: {
    active: false,
    elapsed: 0,
    duration: 20,
    type: "wood"
  },
  workerBuildSpeedLevel: 0,
  quarryBuilt: false,
  quarryCost: 80,
  splitStone: false,
  fighters: 0,
  frontliners: [],
  frontlinerBuild: {
    active: false,
    elapsed: 0,
    duration: 20
  },
  frontlinerBuildSpeedLevel: 0,
  arkUpgrades: {
    startingWorkers: 0,
    prefabQuarry: 0,
    standingAutomation: 0,
    rapidDeployment: 0,
    aevonduit: 0
  },
  fighting: false,
  conquered: false,
  enemyMaxHp: 120,
  enemyHp: 120,
  enemyDps: 3,
  tributeTimer: 0, // seconds toward 60s payout (prosperity)
  autoGathererOwned: false,
  autoGatherer: false,
  autoFrontlinerOwned: false,
  autoFrontliner: false,
  research: 0,
  researchTarget: 3,
  linkGateBuilt: false,
  skills: {
    logistics: 0,
    industry: 0,
    combat: 0
  },
  frontline: {
    stage: 0, // 0 atmosphere, 1 water, 2 life, 3 establish ready, 4 established
    progress: 0,
    established: false,
    deployed: false,
    checkpoint: 0 // 0-3 checkpoints purchased in the current phase
  },
  gatherers: [],
  // Base tap boost (doubles gatherer speed for a short burst)
  baseBoostSeconds: 0,
  // Manual miners spawned by tapping resource nodes (separate from auto gatherers)
  manualMiners: [],
  manualMinerCarryLevel: 0,
  humanCarryLevel: 0,
  // Established planets can build these facilities to compound Aevon production.
  // Purchased levels are tracked separately so free auto-created levels do not raise costs.
  aevonChain: AEVON_CHAIN_TIERS.map(() => 0),
  aevonChainProgress: AEVON_CHAIN_TIERS.map(() => 0),
  aevonChainPurchased: AEVON_CHAIN_TIERS.map(() => 0),
  // Tier 6/7 prestige state. Bound Echoes are per planet; spendable Echoes and
  // Solar Reversions persist across every planet and solar-system reset.
  planetEchoes: PLANETS.map(() => 0),
  echoes: D(0),
  solarReversions: 0,
  wipedEchoes: 0,
  earthSaved: false,
  revertCommitment: 'min'
};

window.SYMBIARK_DEFAULT_STATE = JSON.parse(JSON.stringify(state));

const DEFAULT_PLANET_SKILLS = { logistics: 0, industry: 0, combat: 0 };

function clonePlanetSkills(skills) {
  return { ...DEFAULT_PLANET_SKILLS, ...(skills || {}) };
}

function Dec() {
  return (typeof Decimal !== 'undefined' && Decimal) || globalThis.Decimal;
}
function D(value) {
  const DecClass = Dec();
  if (value && typeof value === 'object' && typeof value.toNumber === 'function' && DecClass && value instanceof DecClass) return value;
  if (value === null || value === undefined || value === '') return new DecClass(0);
  try { return new DecClass(value); } catch (_) { return new DecClass(0); }
}
function decMax0(v) {
  const d = D(v);
  return d.lt(0) ? new Dec()(0) : d;
}
function decFloorNum(v) { return decMax0(v).floor().toNumber(); }
// Keep display formatting separate from the Decimal values used in game math.
// Whole quantities are the default. Rates and multipliers can request decimals.
function formatTiered(value, decimals = 0) {
  const number = D(value);
  const negative = number.lt(0);
  const amount = negative ? number.abs() : number;
  const sign = negative ? '-' : '';
  if (amount.lt(1000)) {
    const n = amount.toNumber();
    const rounded = decimals ? Number(n.toFixed(decimals)) : Math.floor(n);
    if (rounded < 1000) return sign + String(rounded);
    return sign + '1K';
  }
  if (amount.gte('1e15')) {
    let exponent = amount.exponent;
    let mantissa = Math.abs(amount.mantissa).toFixed(1);
    if (Number(mantissa) >= 10) { mantissa = '1.0'; exponent++; }
    return `${sign}${mantissa}e${exponent}`;
  }
  const [scale, suffix] = amount.gte('1e12') ? ['1e12', 'T']
    : amount.gte('1e9') ? ['1e9', 'B'] : amount.gte('1e6') ? ['1e6', 'M'] : ['1e3', 'K'];
  // Truncate compact values so a displayed price never rounds into the next tier.
  const scaled = amount.div(scale).toNumber();
  const compact = Math.floor(scaled * 100 + 1e-9) / 100;
  return sign + String(compact) + suffix;
}
function formatDec(value) { return formatTiered(decMax0(value)); }
function formatPrice(value) { return formatTiered(decMax0(value)); }
function formatAevon(value) { return formatTiered(decMax0(value)); }

function normalizeResourceState(target) {
  if (!target || typeof target !== 'object') return;
  target.wood = decMax0(target.wood);
  target.stone = decMax0(target.stone);
  target.tribute = decMax0(target.tribute);
  if (target.planetStates && typeof target.planetStates === 'object') {
    Object.values(target.planetStates).forEach(planet => {
      if (!planet || typeof planet !== 'object') return;
      planet.wood = decMax0(planet.wood);
      planet.stone = decMax0(planet.stone);
      planet.tribute = decMax0(planet.tribute);
    });
  }
}

const LINK_SHARE_RATE_STEPS = [0.10, 0.25, 0.50, 0.75, 1.0];

function normalizeLinkShareRate(value) {
  if (value === null || value === undefined || value === '') return 0.10;
  const raw = Number(value);
  if (!Number.isFinite(raw)) return 0.10;
  if (raw <= 0) return 0;
  if (raw <= 1) return Math.max(0, Math.min(1, raw));
  return Math.max(0, Math.min(1, raw / 100));
}

function getLinkShareRate() {
  state.linkShareRate = normalizeLinkShareRate(state.linkShareRate);
  return state.linkShareRate;
}

function getNextLinkShareRate() {
  const current = getLinkShareRate();
  return LINK_SHARE_RATE_STEPS.find((step) => step > current + 0.000001) || null;
}

function getLinkShareUpgradeCost() {
  const next = getNextLinkShareRate();
  if (next === null) return null;
  const scale = Math.pow(2.5, LINK_SHARE_RATE_STEPS.indexOf(next));
  return {
    biomass: Math.ceil(100000 * scale),
    minerals: Math.ceil(100000 * scale),
    rate: next
  };
}

function normalizeLinkNetwork(target) {
  // Divide an old shared pool among linked planets once, preserving the total.
  if (!target || typeof target !== 'object') return { wood: new Decimal(0), stone: new Decimal(0) };
  if (target.linkShareRate === undefined) target.linkShareRate = 0.10;
  else target.linkShareRate = normalizeLinkShareRate(target.linkShareRate);

  const raw = target.linkNetwork && typeof target.linkNetwork === 'object' ? target.linkNetwork : null;
  if (raw && raw.__migratedSplit !== true) {
    const linkedIds = [];
    if (isPlanetLinked(target)) linkedIds.push(target.planetIndex);
    const planets = target.planetStates && typeof target.planetStates === 'object' ? target.planetStates : {};
    Object.entries(planets).forEach(([key, planet]) => {
      const idx = Number(key);
      if (!Number.isInteger(idx) || idx === target.planetIndex) return;
      if (isPlanetLinked(planet)) linkedIds.push(idx);
    });
    const totalWood = decMax0(raw.wood);
    const totalStone = decMax0(raw.stone);
    if (totalWood.gt(0) || totalStone.gt(0)) {
      if (!linkedIds.length) linkedIds.push(target.planetIndex);
      const woodShare = totalWood.div(linkedIds.length).floor();
      const stoneShare = totalStone.div(linkedIds.length).floor();
      linkedIds.forEach((idx, i) => {
        const last = i === linkedIds.length - 1;
        const planet = idx === target.planetIndex ? target : planets[idx];
        if (!planet) return;
        planet.wood = last ? decMax0(totalWood.minus(woodShare.times(i))) : woodShare;
        planet.stone = last ? decMax0(totalStone.minus(stoneShare.times(i))) : stoneShare;
      });
    }
    target.linkNetwork = { wood: new Decimal(0), stone: new Decimal(0), __migratedSplit: true };
  } else if (!raw) {
    target.linkNetwork = { wood: new Decimal(0), stone: new Decimal(0), __migratedSplit: true };
  } else {
    target.linkNetwork.__migratedSplit = true;
  }
  return target.linkNetwork;
}

function isPlanetLinked(planet) {
  return !!(planet && planet.linkGateBuilt);
}

function getActiveLinkNetwork() {
  return isPlanetLinked(state) ? normalizeLinkNetwork(state) : null;
}

function getLinkedPlanetIds() {
  const ids = [];
  if (isPlanetLinked(state)) ids.push(state.planetIndex);
  const planets = state.planetStates && typeof state.planetStates === 'object' ? state.planetStates : {};
  Object.entries(planets).forEach(([key, planet]) => {
    const idx = Number(key);
    if (!Number.isInteger(idx) || idx === state.planetIndex) return;
    if (isPlanetLinked(planet)) ids.push(idx);
  });
  return ids.sort((a, b) => a - b);
}

function getPlanetStateRef(planetId) {
  const idx = Math.max(0, Math.floor(Number(planetId) || 0));
  if (idx === state.planetIndex) return state;
  return state.planetStates?.[idx] || null;
}

function getStockpileKey(resourceType) {
  return resourceType === 'aevon' || resourceType === 'tribute' ? 'tribute'
    : resourceType === 'xp' ? 'xp' : resourceType === 'stone' ? 'stone' : 'wood';
}

function getLocalStockpile(planet, resourceType) {
  const key = getStockpileKey(resourceType);
  return decMax0(planet?.[key]);
}

function setLocalStockpile(planet, resourceType, value) {
  const key = getStockpileKey(resourceType);
  if (!planet || typeof planet !== 'object') return;
  planet[key] = key === 'xp' ? decMax0(value).toNumber() : decMax0(value);
}

function getRemoteLinkedEntries(planetId, resourceType) {
  const ids = getLinkedPlanetIds();
  const self = Math.max(0, Math.floor(Number(planetId) || 0));
  return ids
    .filter((id) => id !== self)
    .map((id) => ({ id, planet: getPlanetStateRef(id) }))
    .filter((entry) => entry.planet && typeof entry.planet === 'object');
}

function getLinkedResourceBreakdown(planetId, resourceType) {
  const planet = getPlanetStateRef(planetId);
  const local = getLocalStockpile(planet, resourceType);
  const rate = getLinkShareRate();
  let linked = new Decimal(0);
  if (resourceType !== 'xp' && isPlanetLinked(planet)) {
    for (const entry of getRemoteLinkedEntries(planetId, resourceType)) {
      linked = linked.plus(getLocalStockpile(entry.planet, resourceType).times(D(rate)));
    }
  }
  return { local, linked, total: local.plus(linked), rate };
}

function getAvailableResource(planetId, resourceType) {
  return getLinkedResourceBreakdown(planetId, resourceType).total;
}

function getResourceAmount(type, planetId = state.planetIndex) {
  return getAvailableResource(planetId, type);
}

function syncLinkedPlanetResources() {
  // No shared pool in throttled mode. Keep saved planet snapshots in sync.
  normalizeLinkNetwork(state);
  const planets = state.planetStates && typeof state.planetStates === 'object' ? state.planetStates : {};
  Object.entries(planets).forEach(([key, planet]) => {
    if (!planet || typeof planet !== 'object') return;
    if (Number(key) === Number(state.planetIndex)) {
      planet.wood = decMax0(state.wood);
      planet.stone = decMax0(state.stone);
    }
  });
}

function addResource(type, amount) {
  const value = decMax0(D(amount).times(getResourceGainMultiplier(type)));
  if (value.lte(0)) return;
  const key = type === 'stone' ? 'stone' : 'wood';
  state[key] = getLocalStockpile(state, key).plus(value);
}

function spendResource(planetId, resourceType, cost) {
  const amount = decMax0(cost);
  if (amount.lte(0)) return true;
  const planet = getPlanetStateRef(planetId);
  if (!planet) return false;
  if (!getAvailableResource(planetId, resourceType).gte(amount)) return false;
  const key = getStockpileKey(resourceType);
  const rate = getLinkShareRate();
  const local = getLocalStockpile(planet, key);
  const localTake = Decimal.min(local, amount);
  let remaining = amount.minus(localTake);
  const deductions = [{ planet, balance: decMax0(local.minus(localTake)) }];
  const remotes = key !== 'xp' && isPlanetLinked(planet) ? getRemoteLinkedEntries(planetId, key) : [];
  for (const entry of remotes) {
    if (remaining.lte(0)) break;
    const remoteStock = getLocalStockpile(entry.planet, key);
    const maxTake = remoteStock.times(D(rate));
    const take = Decimal.min(maxTake, remaining);
    deductions.push({ planet: entry.planet, balance: decMax0(remoteStock.minus(take)) });
    remaining = remaining.minus(take);
  }
  if (remaining.gt(0)) return false;
  deductions.forEach(({ planet: source, balance }) => setLocalStockpile(source, key, balance));
  return true;
}

function spendResources(costWood, costStone) {
  const woodCost = decMax0(costWood);
  const stoneCost = decMax0(costStone);
  if (getAvailableResource(state.planetIndex, 'wood').lt(woodCost)) return false;
  if (getAvailableResource(state.planetIndex, 'stone').lt(stoneCost)) return false;
  if (!spendResource(state.planetIndex, 'wood', woodCost)) return false;
  if (!spendResource(state.planetIndex, 'stone', stoneCost)) {
    // Extremely unlikely (second check passed), but keep state consistent by refunding wood.
    addResource('wood', woodCost);
    return false;
  }
  return true;
}

function addResourceToPlanetState(planet, type, amount) {
  // Adds to that planet's local stockpile only. Link Gates do not pool production.
  const value = decMax0(D(amount).times(getResourceGainMultiplier(type, planet)));
  if (value.lte(0) || !planet || typeof planet !== 'object') return;
  const key = type === 'stone' ? 'stone' : 'wood';
  planet[key] = getLocalStockpile(planet, key).plus(value);
}

function getPlanetResourceAmount(planet, type) {
  return getLocalStockpile(planet, type);
}

function spendPlanetResource(planet, type, amount) {
  const cost = decMax0(amount);
  if (cost.lte(0)) return true;
  if (!planet || typeof planet !== 'object') return false;
  const key = type === 'stone' ? 'stone' : 'wood';
  const local = getLocalStockpile(planet, key);
  if (local.lt(cost)) return false;
  planet[key] = local.minus(cost);
  return true;
}

function getSkillsForPlanet(planetIndex) {
  const idx = Math.max(0, Math.floor(Number(planetIndex) || 0));
  if (idx === state.planetIndex) return state.skills;
  return clonePlanetSkills(state.planetStates?.[idx]?.skills);
}

function log(msg) {
  const box = document.getElementById("logBox");
  const line = document.createElement("div");
  line.textContent = `• ${msg}`;
  box.prepend(line);
  while (box.children.length > 25) {
    box.removeChild(box.lastChild);
  }
}

const TAB_ORDER = ['ark', 'solar-system', 'planet', 'frontline', 'support', 'log'];

function switchTab(tabName) {
  if (tabName === "planet") activateArkSelectedPlanet();
  else captureCurrentPlanetState();
  document.querySelectorAll(".tab-screen").forEach(el => {
    el.classList.toggle("active", el.id === `tab-${tabName}`);
  });
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });
}

function getActiveTabName() {
  const active = document.querySelector('.tab-screen.active');
  return active ? active.id.replace('tab-', '') : TAB_ORDER[0];
}

function cycleTab(dir) {
  const current = getActiveTabName();
  const idx = Math.max(0, TAB_ORDER.indexOf(current));
  const next = (idx + (dir > 0 ? 1 : -1) + TAB_ORDER.length) % TAB_ORDER.length;
  switchTab(TAB_ORDER[next]);
}

const UPGRADE_HOLD_SELECTOR = [
  'button[id^="arkUpgradeBtn_"]', '#skillLogBtn', '#skillIndBtn', '#skillComBtn',
  '#workerSpeedBtn', '#frontlinerSpeedBtn', '#manualCarryBtn', '#humanCarryBtn',
  '#upgradedGathererBtn', '#productionUpgradeBtn', '#gathererInflationUpgradeBtn',
  '#frontlinerInflationUpgradeBtn', '#biomassAccelUpgradeBtn', '#mineralAccelUpgradeBtn',
  '#upgradeLinkShareBtn', 'button[id^="aevonChainBtn"]'
].join(',');

function installSwipeTabNavigation() {
  if (document.documentElement.dataset.swipeTabs === '1') return;
  document.documentElement.dataset.swipeTabs = '1';
  let startX = 0;
  let startY = 0;
  let swipeTouchId = null;

  document.addEventListener('touchstart', (e) => {
    // A finger already holding a resource is excluded. Other fingers can still
    // tap buttons or swipe tabs while that hold remains active.
    for (const t of Array.from(e.changedTouches || [])) {
      if (swipeTouchId !== null) break;
      const target = t.target;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"], .node, [data-hold-resource]')
          || target?.closest?.(UPGRADE_HOLD_SELECTOR)) continue;
      startX = t.clientX;
      startY = t.clientY;
      swipeTouchId = t.identifier;
    }
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (swipeTouchId === null) return;
    const t = Array.from(e.touches).find(touch => touch.identifier === swipeTouchId);
    if (!t) return;
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2 && e.cancelable) e.preventDefault();
  }, { passive: false });

  document.addEventListener('touchend', (e) => {
    if (swipeTouchId === null) return;
    const t = Array.from(e.changedTouches || []).find(touch => touch.identifier === swipeTouchId);
    if (!t) return;
    swipeTouchId = null;
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;
    if (Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    cycleTab(dx < 0 ? 1 : -1);
  }, { passive: true });

  document.addEventListener('touchcancel', (e) => {
    if (swipeTouchId === null) return;
    if (Array.from(e.changedTouches || []).some(touch => touch.identifier === swipeTouchId)) swipeTouchId = null;
  }, { passive: true });
}

function installUpgradeHoldControls() {
  const selector = UPGRADE_HOLD_SELECTOR;
  const suppressedClicks = new WeakMap();
  let hold = null;

  function upgradeButton(target) {
    const button = target?.closest?.(selector);
    return button && !button.disabled ? button : null;
  }

  function clearTimers() {
    if (!hold) return;
    clearTimeout(hold.delay);
    clearInterval(hold.repeat);
  }

  function purchase() {
    if (!hold || hold.button.disabled || !hold.button.isConnected) {
      clearTimers();
      return;
    }
    hold.purchased = true;
    hold.button.click();
    if (hold.button.disabled) clearTimers();
  }

  function start(button, id, x, y) {
    clearTimers();
    hold = { button, id, x, y, purchased: false, canceled: false };
    hold.delay = setTimeout(() => {
      purchase();
      if (hold && !hold.canceled && !hold.button.disabled && hold.button.isConnected) {
        hold.repeat = setInterval(purchase, 100);
      }
    }, 500);
  }

  function cancelMovement() {
    if (!hold || hold.canceled) return;
    hold.canceled = true;
    clearTimers();
  }

  function finish(id, canceled = false) {
    if (!hold || hold.id !== id) return;
    const current = hold;
    clearTimers();
    if (typeof id === 'number') suppressedClicks.set(current.button, performance.now() + 1000);
    if (!canceled && !current.canceled && !current.purchased && !current.button.disabled) {
      current.button.click();
    }
    hold = null;
  }

  document.addEventListener('pointerdown', event => {
    const button = upgradeButton(event.target);
    if (!button || event.button !== 0 || !event.isPrimary) return;
    if (hold) finish(hold.id, true);
    suppressedClicks.delete(button);
    start(button, event.pointerId, event.clientX, event.clientY);
    // Pointer capture keeps the release reliable as button labels update.
    // Native scrolling can still cancel the pointer.
    try { button.setPointerCapture(event.pointerId); } catch (_) { /* unsupported */ }
  }, { passive: true });
  document.addEventListener('pointermove', event => {
    if (!hold || hold.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 10) cancelMovement();
  }, { passive: true });
  document.addEventListener('pointerup', event => {
    if (hold?.id === event.pointerId
        && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 10) cancelMovement();
    finish(event.pointerId);
  }, { passive: true });
  document.addEventListener('pointercancel', event => finish(event.pointerId, true), { passive: true });
  document.addEventListener('lostpointercapture', event => finish(event.pointerId, true));
  document.addEventListener('click', event => {
    const button = event.target?.closest?.(selector);
    if (event.isTrusted && event.detail > 0 && button && (suppressedClicks.get(button) || 0) > performance.now()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressedClicks.delete(button);
    }
  }, true);
  document.addEventListener('contextmenu', event => {
    if (event.target?.closest?.(selector)) event.preventDefault();
  });
  document.addEventListener('keydown', event => {
    const button = upgradeButton(event.target);
    if (!button || ![' ', 'Enter'].includes(event.key)) return;
    event.preventDefault();
    if (event.repeat || hold) return;
    start(button, `key:${event.key}`, 0, 0);
  });
  document.addEventListener('keyup', event => {
    const id = `key:${event.key}`;
    if (hold?.id !== id) return;
    event.preventDefault();
    finish(id);
  });
  window.addEventListener('blur', () => { if (hold) finish(hold.id, true); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && hold) finish(hold.id, true);
  });
}

const ARK_PLANETS = [
  'assets/library/1_Verdant_Drift.png',
  'assets/library/2_Basalt_Crown.png',
  'assets/library/3_Cinder_Reach.png',
  'assets/library/4_Aether_Spire.png',
  'assets/library/5_Obsidian_Halo.png',
  'assets/library/6_Luminous_Expanse.png',
  'assets/library/7_Shattered_Meridian.png',
  'assets/library/8_Umbral_Garden.png',
  'assets/library/9_Celestial_Forge.png'
];
let arkPlanetIndex = 0;

function renderArkPlanet() {
  const img = document.getElementById('arkPlanetImage');
  const maxIndex = Math.max(0, Math.min(ARK_PLANETS.length - 1, Number(state.highestUnlockedPlanet) || 0));
  arkPlanetIndex = Math.max(0, Math.min(maxIndex, arkPlanetIndex));
  if (img && ARK_PLANETS.length) {
    img.src = ARK_PLANETS[arkPlanetIndex];
    img.alt = PLANETS[arkPlanetIndex] || `Planet ${arkPlanetIndex + 1}`;
  }
  const name = document.getElementById('arkSelectedPlanetName');
  if (name) name.textContent = PLANETS[arkPlanetIndex] || `Planet ${arkPlanetIndex + 1}`;
  const left = document.querySelector('.ark-nav-left');
  const right = document.querySelector('.ark-nav-right');
  if (left) left.disabled = arkPlanetIndex <= 0;
  if (right) right.disabled = arkPlanetIndex >= maxIndex;
}

function cycleArkPlanet(dir) {
  const maxIndex = Math.max(0, Math.min(ARK_PLANETS.length - 1, Number(state.highestUnlockedPlanet) || 0));
  arkPlanetIndex = Math.max(0, Math.min(maxIndex, arkPlanetIndex + (dir > 0 ? 1 : -1)));
  renderArkPlanet();
}

const PLANET_STATE_KEYS = [
  'wood', 'stone', 'xp', 'planetUpgrades', 'tribute', 'prosperityProductionTimer', 'bases', 'baseCost', 'gathererCost', 'workerBuild', 'workerBuildSpeedLevel',
  'quarryBuilt', 'quarryCost', 'splitStone', 'fighters', 'frontliners', 'frontlinerBuild',
  'frontlinerBuildSpeedLevel', 'fighting', 'conquered', 'enemyMaxHp', 'enemyHp', 'enemyDps',
  'autoGathererOwned', 'autoGatherer', 'autoFrontlinerOwned', 'autoFrontliner', 'research',
  'researchTarget', 'linkGateBuilt', 'frontline', 'gatherers', 'skills',
  'manualMiners', 'manualMinerCarryLevel', 'humanCarryLevel', 'baseBoostSeconds',
  'aevonChain', 'aevonChainProgress', 'aevonChainPurchased'
];

function captureCurrentPlanetState() {
  if (!state || !Number.isInteger(state.planetIndex)) return;
  if (!state.planetStates || typeof state.planetStates !== 'object') state.planetStates = {};
  syncLinkedPlanetResources();
  const snapshot = {};
  PLANET_STATE_KEYS.forEach(key => { snapshot[key] = JSON.parse(JSON.stringify(state[key])); });
  state.planetStates[state.planetIndex] = snapshot;
}

function createPlanetState(index) {
  const scale = Math.pow(1.8, index);
  const startingWorkers = getArkStartingWorkers();
  return {
    wood: D(99), stone: D(0), xp: 0, planetUpgrades: { biomassAccel: 0, mineralAccel: 0 },
    tribute: D(0), prosperityProductionTimer: 0, bases: 1, baseCost: 300, gathererCost: 30,
    workerBuild: { active: false, elapsed: 0, duration: 20, type: 'wood' },
    workerBuildSpeedLevel: 0, quarryBuilt: getArkUpgradeLevel('prefabQuarry') >= 1,
    quarryCost: 80, splitStone: getArkUpgradeLevel('prefabQuarry') >= 1,
    fighters: 0, frontliners: [], frontlinerBuild: { active: false, elapsed: 0, duration: 20 },
    frontlinerBuildSpeedLevel: 0, fighting: false, conquered: false,
    enemyMaxHp: Math.round(120 * scale), enemyHp: Math.round(120 * scale),
    enemyDps: Math.round(3 * Math.pow(1.4, index)),
    autoGathererOwned: getArkUpgradeLevel('standingAutomation') >= 1, autoGatherer: false,
    autoFrontlinerOwned: getArkUpgradeLevel('standingAutomation') >= 2, autoFrontliner: false,
    research: 0, researchTarget: 3 + index,
    linkGateBuilt: false,
    skills: { ...DEFAULT_PLANET_SKILLS },
    frontline: { stage: 0, progress: 0, established: false, deployed: false, checkpoint: 0 },
    gatherers: Array.from({ length: startingWorkers }, () => createGatherer('wood')),
    manualMiners: [],
    manualMinerCarryLevel: 0,
    humanCarryLevel: 0,
    baseBoostSeconds: 0,
    aevonChain: AEVON_CHAIN_TIERS.map(() => 0),
    aevonChainProgress: AEVON_CHAIN_TIERS.map(() => 0),
    aevonChainPurchased: AEVON_CHAIN_TIERS.map(() => 0)
  };
}

function activatePlanet(index) {
  const target = Math.max(0, Math.min(Number(state.highestUnlockedPlanet) || 0, Math.floor(index)));
  if (target === state.planetIndex) return;
  captureCurrentPlanetState();
  const saved = state.planetStates?.[target];
  const progress = saved ? { ...createPlanetState(target), ...JSON.parse(JSON.stringify(saved)) } : createPlanetState(target);
  Object.assign(state, progress, { planetIndex: target });
  normalizeResourceState(state);
  if (!Array.isArray(state.manualMiners)) state.manualMiners = [];
  state.planetStates[target] = JSON.parse(JSON.stringify(progress));
  normalizePlanetSkills(state);
  normalizeAevonChain(state);
  normalizeAllFrontlineCheckpoints(state);
  normalizeLinkNetwork(state);
  syncLinkedPlanetResources();
  combatAccum = 0;
  arkPlanetIndex = target;
  renderArkPlanet();
  render();
  log(`Entered ${PLANETS[target] || `Deep Sector ${target + 1}`}.`);
  saveGame();
}

function activateArkSelectedPlanet() {
  activatePlanet(arkPlanetIndex);
}

function navigateToSolarPlanet(index) {
  const target = Math.floor(Number(index));
  if (!Number.isFinite(target) || target < 0 || target > state.highestUnlockedPlanet) return;
  arkPlanetIndex = target;
  renderArkPlanet();
  activatePlanet(target);
  switchTab('planet');
}

function getSolarPlanetStatus(index) {
  const unlocked = index <= state.highestUnlockedPlanet;
  const planet = unlocked ? getPlanetStateRef(index) : null;
  return {
    unlocked,
    established: !!planet?.frontline?.established,
    linkGate: !!planet?.linkGateBuilt
  };
}

function renderSolarSystem() {
  const currentName = document.getElementById('solarCurrentPlanetName');
  if (currentName) currentName.textContent = `Currently at ${PLANETS[state.planetIndex] || `Deep Sector ${state.planetIndex + 1}`}`;
  document.querySelectorAll('.solar-system-hotspot').forEach(button => {
    const index = Number(button.dataset.planet);
    const { unlocked, established, linkGate } = getSolarPlanetStatus(index);
    const current = index === state.planetIndex;
    button.disabled = !unlocked;
    button.classList.toggle('is-current', current);
    button.classList.toggle('is-unexplored', !unlocked);
    button.classList.toggle('is-established', established);
    button.classList.toggle('has-link-gate', linkGate);
    const status = !unlocked ? 'Unexplored, locked'
      : linkGate ? 'Link Gate built'
        : established ? 'Established' : 'Unlocked';
    button.title = unlocked
      ? `${PLANETS[index]} — ${status}${current ? ' — Current planet' : ' — Travel here'}`
      : `${PLANETS[index]} — ${status}`;
    button.setAttribute('aria-label', button.title);
    if (current) button.setAttribute('aria-current', 'location');
    else button.removeAttribute('aria-current');
  });
}

function createGatherer(resourceType = "wood") {
  return {
    resource: resourceType,
    step: 0,      // 0: walk, 1: gather, 2: return, 3: turn-in
    elapsed: 0
  };
}

function getNormalGathererCount() {
  return state.gatherers.filter(g => !g.upgraded).length;
}

function buyUpgradedGatherer() {
  if (!state.frontline?.established || getNormalGathererCount() < 10
      || getResourceAmount('aevon').lt(10)) return;
  const selected = state.gatherers.filter(g => !g.upgraded).slice(0, 10);
  if (!spendResource(state.planetIndex, 'aevon', 10)) return;
  const consumed = new Set(selected);
  state.gatherers = state.gatherers.filter(g => !consumed.has(g));
  state.gatherers.push({ ...createGatherer(selected[0].resource), upgraded: true });
  log('Converted 10 gatherers into an Upgraded Gatherer.');
  render();
  saveGame();
}

function getBaseBoostMultiplier() {
  return (Number(state.baseBoostSeconds) || 0) > 0 ? 0.5 : 1;
}

function getStepDurationsForSkills(skills, boostMult = 1) {
  const s = clonePlanetSkills(skills);
  const moveMult = Math.pow(0.9, s.logistics) * boostMult;
  const gatherMult = Math.pow(0.9, s.industry) * boostMult;
  return [
    Math.max(0.25, BASE_STEPS[0] * moveMult),
    Math.max(0.25, BASE_STEPS[1] * gatherMult),
    Math.max(0.25, BASE_STEPS[2] * moveMult),
    Math.max(0, BASE_STEPS[3] * moveMult)
  ];
}

function getStepDurations() {
  return getStepDurationsForSkills(state.skills, getBaseBoostMultiplier());
}

function activateBaseBoost() {
  state.baseBoostSeconds = 5;
  render();
}

let baseBoostKeyHeld = false;
let humanGathererKeyHeld = false;
window.addEventListener('keydown', event => {
  const target = event.target;
  const editing = target?.isContentEditable || /^(TEXTAREA|SELECT)$/.test(target?.tagName || '')
    || (target?.tagName === 'INPUT' && !/^(range|button|checkbox|radio)$/.test(target.type));
  const key = event.key.toLowerCase();
  if ((key !== 'm' && key !== 'n') || event.ctrlKey || event.altKey || event.metaKey || editing) return;
  event.preventDefault();
  if (key === 'n') {
    if (!humanGathererKeyHeld) {
      humanGathererKeyHeld = true;
      spawnManualMiner('wood');
      spawnManualMiner('stone');
    }
    return;
  }
  if (!baseBoostKeyHeld) {
    baseBoostKeyHeld = true;
    activateBaseBoost();
  }
});
window.addEventListener('keyup', event => {
  if (event.key.toLowerCase() === 'm') baseBoostKeyHeld = false;
  if (event.key.toLowerCase() === 'n') humanGathererKeyHeld = false;
});
function releaseGathererKeys() {
  baseBoostKeyHeld = false;
  humanGathererKeyHeld = false;
}
window.addEventListener('blur', releaseGathererKeys);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseGathererKeys();
});

function getManualMinerCarry() {
  const base = 5 + Math.max(0, Math.floor(Number(state.manualMinerCarryLevel) || 0));
  return D(base).times(D(1.25).pow(getHumanCarryLevel()));
}

function getHumanCarryLevel() {
  return Math.max(0, Math.floor(Number(state.humanCarryLevel) || 0));
}

function getHumanCarryCost() {
  const scale = D(2).pow(getHumanCarryLevel());
  return { wood: scale.times(250), stone: scale.times(125) };
}

function upgradeHumanCarry() {
  const cost = getHumanCarryCost();
  if (!spendResources(cost.wood, cost.stone)) return;
  state.humanCarryLevel = getHumanCarryLevel() + 1;
  log('Human Gatherers trained to carry 25% more per trip.');
  render();
  saveGame();
}

function getManualMinerStepDurations() {
  // Manual miners are a quick tap bonus: faster than default gatherers.
  return [1.2, 1.2, 1.2, 0];
}

function getManualMinerCarryUpgradeCost() {
  const level = Math.max(0, Math.floor(Number(state.manualMinerCarryLevel) || 0));
  return { wood: 150 + level * 150, stone: 75 + level * 75 };
}

// Runtime-only hold state. These pointers are not saved; a reload ends any hold.
// Multiple pointers can hold the same resource at once.
const heldResourcePointers = { wood: new Set(), stone: new Set() };

function isResourceHeld(resource) {
  const key = resource === 'stone' ? 'stone' : 'wood';
  return (heldResourcePointers[key]?.size || 0) > 0;
}

function addResourceHold(resource, pointerId) {
  const key = resource === 'stone' ? 'stone' : 'wood';
  heldResourcePointers[key].add(pointerId);
}

function removeResourceHold(resource, pointerId) {
  const key = resource === 'stone' ? 'stone' : 'wood';
  heldResourcePointers[key].delete(pointerId);
}

function canTapMine(resource) {
  if (resource === 'stone' && !state.quarryBuilt) return false;
  return true;
}

function hasActiveManualMiner(resource) {
  return Array.isArray(state.manualMiners) && state.manualMiners.some(miner => miner && miner.resource === resource);
}

function spawnManualMiner(resource) {
  const type = resource === 'stone' ? 'stone' : 'wood';
  if (!canTapMine(type)) return;
  if (!Array.isArray(state.manualMiners)) state.manualMiners = [];
  // Limit to one active manual miner per resource node.
  if (hasActiveManualMiner(type)) return;
  state.manualMiners.push({
    resource: type,
    step: 0,
    elapsed: 0,
    spriteVariant: Math.random() < 0.5 ? 'female' : 'male'
  });
  render();
}

function upgradeManualMinerCarry() {
  const cost = getManualMinerCarryUpgradeCost();
  if (!spendResources(cost.wood, cost.stone)) return;
  state.manualMinerCarryLevel = Math.max(0, Math.floor(Number(state.manualMinerCarryLevel) || 0)) + 1;
  log(`Manual miner carry upgraded. Each tap miner now carries ${formatTiered(getManualMinerCarry())}.`);
  render();
  saveGame();
}

function getCarryAmount() {
  return 1 + state.skills.industry + Math.floor(state.planetIndex * 0.5);
}

function getCarryAmountForPlanet(planetIndex) {
  const skills = getSkillsForPlanet(planetIndex);
  return 1 + skills.industry + Math.floor((Number(planetIndex) || 0) * 0.5);
}

function getRapidDeploymentFactor() {
  return Math.pow(0.85, getArkUpgradeLevel('rapidDeployment'));
}

function getWorkerBuildDurationForPlanet(planet) {
  return Math.max(5, Math.round(20 * Math.pow(0.85, planet.workerBuildSpeedLevel || 0) * getRapidDeploymentFactor()));
}

function getFrontlinerBuildDurationForPlanet(planet) {
  return Math.max(5, Math.round(20 * Math.pow(0.85, planet.frontlinerBuildSpeedLevel || 0) * getRapidDeploymentFactor()));
}

function getFighterCostForPlanet(planet) {
  const level = Math.max(0, Math.floor(Number(state.prosperityUpgrades?.frontlinerInflation) || 0));
  const costGrowth = Math.max(1.02, 1.15 - level * 0.01);
  const fighters = Array.isArray(planet.frontliners) ? planet.frontliners.length : (Number(planet.fighters) || 0);
  return D(costGrowth).pow(fighters).times(25).floor();
}

function simulatePlanetProgress(planet, planetIndex, dt, options = {}) {
  if (!planet || typeof planet !== 'object') return;
  const offline = Boolean(options.offline);
  planet.skills = clonePlanetSkills(planet.skills);
  const durations = getStepDurationsForSkills(planet.skills);
  const boostSeconds = Math.min(dt, Math.max(0, Number(planet.baseBoostSeconds) || 0));
  planet.baseBoostSeconds = Math.max(0, (Number(planet.baseBoostSeconds) || 0) - dt);
  const carry = 1 + planet.skills.industry + Math.floor((Number(planetIndex) || 0) * 0.5);
  planet.gatherers = Array.isArray(planet.gatherers) ? planet.gatherers : [];
  planet.frontliners = Array.isArray(planet.frontliners) ? planet.frontliners : [];
  planet.workerBuild = planet.workerBuild || { active: false, elapsed: 0, duration: 20, type: 'wood' };
  planet.frontlinerBuild = planet.frontlinerBuild || { active: false, elapsed: 0, duration: 20 };
  planet.frontline = planet.frontline || { stage: 0, progress: 0, established: false, deployed: false, checkpoint: 0 };

  for (const g of planet.gatherers) {
    const tripCarry = D(carry).times(g.upgraded ? 15 : 1);
    g.elapsed = (Number(g.elapsed) || 0) + dt + boostSeconds;
    let safety = 0;
    while (safety < 8) {
      const stepDur = durations[g.step] || 0;
      if (stepDur > 0 && g.elapsed < stepDur) break;
      if (stepDur > 0) g.elapsed -= stepDur;
      else g.elapsed = 0;
      if (g.step === 3) {
        if (g.resource === 'stone' && planet.quarryBuilt) addResourceToPlanetState(planet, 'stone', tripCarry);
        else addResourceToPlanetState(planet, 'wood', tripCarry);
        g.step = 0;
      } else {
        g.step = ((Number(g.step) || 0) + 1) % 4;
      }
      safety++;
      if ((durations[g.step] || 0) > 0) break;
    }
  }

  const maxG = (Number(planet.bases) || 1) * 10;
  if (planet.workerBuild.active) {
    planet.workerBuild.elapsed = (Number(planet.workerBuild.elapsed) || 0) + dt;
    if (planet.workerBuild.elapsed >= (Number(planet.workerBuild.duration) || getWorkerBuildDurationForPlanet(planet))) {
      planet.workerBuild.active = false;
      planet.workerBuild.elapsed = 0;
      planet.gatherers.push(createGatherer(planet.workerBuild.type || 'wood'));
      gainXp(2, planet);
    }
  }
  if (planet.autoGatherer && !planet.workerBuild.active && getPlanetResourceAmount(planet, 'wood').gte(D(planet.gathererCost || 30)) && planet.gatherers.length < maxG) {
    spendPlanetResource(planet, 'wood', D(planet.gathererCost || 30));
    const stone = planet.gatherers.filter(x => x.resource === 'stone').length;
    const woodCount = planet.gatherers.length - stone;
    const type = (planet.quarryBuilt && planet.splitStone && stone < woodCount) ? 'stone' : 'wood';
    planet.workerBuild.active = true;
    planet.workerBuild.elapsed = 0;
    planet.workerBuild.type = type;
    planet.workerBuild.duration = getWorkerBuildDurationForPlanet(planet);
    const gathererGrowth = Math.max(1.02, 1.12 - getProsperityUpgradeLevel('gathererInflation') * 0.01);
    planet.gathererCost = D(planet.gathererCost || 30).times(gathererGrowth).floor();
  }

  const fighterCost = getFighterCostForPlanet(planet);
  if (planet.frontlinerBuild.active) {
    planet.frontlinerBuild.elapsed = (Number(planet.frontlinerBuild.elapsed) || 0) + dt;
    if (planet.frontlinerBuild.elapsed >= (Number(planet.frontlinerBuild.duration) || getFrontlinerBuildDurationForPlanet(planet))) {
      planet.frontlinerBuild.active = false;
      planet.frontlinerBuild.elapsed = 0;
      planet.frontliners.push({ phase: (planet.frontline.deployed || planet.frontline.established) ? 'frontline' : 'march_in', x: 50, y: 68, targetX: 62, targetY: 66, bob: Math.random() * Math.PI * 2, flx: -5 - Math.random() * 15, fly: 88 + Math.random() * 10, fldir: 1, flspeed: 7 + Math.random() * 7, flturn: Math.random() * 6 });
      planet.fighters = planet.frontliners.length;
      gainXp(5, planet);
    }
  }
  if (planet.autoFrontliner && !planet.frontlinerBuild.active && planet.quarryBuilt && getPlanetResourceAmount(planet, 'stone').gte(D(fighterCost))) {
    spendPlanetResource(planet, 'stone', D(fighterCost));
    planet.frontlinerBuild.active = true;
    planet.frontlinerBuild.elapsed = 0;
    planet.frontlinerBuild.duration = getFrontlinerBuildDurationForPlanet(planet);
  }

  // Frontline terraforming progress for inactive planets (no visual movement needed).
  addFrontlineProgress(planet.frontline, dt, planet.frontliners.length, true);
  simulateAevonChain(planet, dt, planetIndex);
  tickPlanetAevonPayout(planet, dt, planetIndex);
}

function getFighterAtk() {
  return 4 + state.skills.combat * 3;
}

function getFighterCost() {
  const level = Math.max(0, Math.floor(Number(state.prosperityUpgrades?.frontlinerInflation) || 0));
  const costGrowth = Math.max(1.02, 1.15 - level * 0.01);
  return D(costGrowth).pow(state.fighters).times(25).floor();
}

const PROSPERITY_UPGRADE_DEFS = {
  production: { name: 'Aevon Production', biomass: 100, minerals: 40 },
  gathererInflation: { name: 'Gatherer Supply Contracts', biomass: 80, minerals: 30 },
  frontlinerInflation: { name: 'Front Line Supply Contracts', biomass: 100, minerals: 50 },
  biomassAccel: { name: 'Entropic Biomass Acceleration', aevon: 5, growth: 2 },
  mineralAccel: { name: 'Entropic Mineral Acceleration', aevon: 5, growth: 2 }
};

function getLinkGateCost() {
  return { biomass: 500000, minerals: 500000, aevon: 25, frontliners: 20 };
}

function canBuildLinkGate() {
  const cost = getLinkGateCost();
  return !!state.frontline?.established
    && !state.linkGateBuilt
    && getResourceAmount('aevon').gte(D(cost.aevon))
    && getDeployedFrontlinerCount() >= cost.frontliners
    && getResourceAmount('wood').gte(D(cost.biomass))
    && getResourceAmount('stone').gte(D(cost.minerals));
}

function buildLinkGate() {
  if (!canBuildLinkGate()) return;
  const cost = getLinkGateCost();
  if (!spendResources(cost.biomass, cost.minerals)) return;
  if (!spendResource(state.planetIndex, 'aevon', cost.aevon)) return;
  state.linkGateBuilt = true;
  normalizeLinkNetwork(state);
  syncLinkedPlanetResources();
  log(`Link Gate built on ${PLANETS[state.planetIndex] || 'this planet'}. Linked planets now allow ${Math.round(getLinkShareRate() * 100)}% stockpile access.`);
  render();
  saveGame();
}

function canUpgradeLinkShareRate() {
  if (!state.linkGateBuilt) return false;
  const cost = getLinkShareUpgradeCost();
  return !!cost && getResourceAmount('wood').gte(D(cost.biomass))
    && getResourceAmount('stone').gte(D(cost.minerals));
}

function upgradeLinkShareRate() {
  if (!canUpgradeLinkShareRate()) return;
  const cost = getLinkShareUpgradeCost();
  if (!spendResources(cost.biomass, cost.minerals)) return;
  state.linkShareRate = cost.rate;
  log(`Link Gate access widened to ${Math.round(state.linkShareRate * 100)}% of linked stockpiles.`);
  render();
  saveGame();
}

function isPlanetResourceUpgrade(key) {
  return key === 'biomassAccel' || key === 'mineralAccel';
}

function getProsperityUpgradeLevel(key, planet = state) {
  const upgrades = isPlanetResourceUpgrade(key) ? planet.planetUpgrades : state.prosperityUpgrades;
  return Math.max(0, Math.floor(Number(upgrades?.[key]) || 0));
}

function getResourceGainMultiplier(type, planet = state) {
  const key = type === 'stone' ? 'mineralAccel' : 'biomassAccel';
  return 1 + getProsperityUpgradeLevel(key, planet) * 0.1;
}

function getProsperityUpgradeCost(key) {
  const def = PROSPERITY_UPGRADE_DEFS[key];
  const level = getProsperityUpgradeLevel(key);
  if (typeof def.aevon === 'number') {
    return { aevon: D(def.growth || 2).pow(level).times(def.aevon).ceil() };
  }
  const scale = D(1.65).pow(level);
  return { biomass: scale.times(def.biomass).ceil(), minerals: scale.times(def.minerals).ceil(), frontliners: 5 + level * 5 };
}

function getDeployedFrontlinerCount() {
  return Array.isArray(state.frontliners)
    ? state.frontliners.filter(frontliner => frontliner.phase === 'frontline').length
    : 0;
}

function buyProsperityUpgrade(key) {
  const def = PROSPERITY_UPGRADE_DEFS[key];
  if (!def || !state.frontline?.established) return;
  const cost = getProsperityUpgradeCost(key);
  if (cost.aevon !== undefined) {
    if (!spendResource(state.planetIndex, 'aevon', cost.aevon)) return;
  } else {
    if (getDeployedFrontlinerCount() < cost.frontliners || !spendResources(cost.biomass, cost.minerals)) return;
  }
  const upgrades = isPlanetResourceUpgrade(key)
    ? (state.planetUpgrades ||= { biomassAccel: 0, mineralAccel: 0 })
    : state.prosperityUpgrades;
  upgrades[key] = getProsperityUpgradeLevel(key) + 1;
  log(`${def.name} upgraded to Lv ${formatTiered(upgrades[key])}.`);
  render();
  saveGame();
}

function getAevonChainLevel(index) {
  const i = Math.max(0, Math.min(AEVON_CHAIN_TIERS.length - 1, Math.floor(Number(index) || 0)));
  const levels = Array.isArray(state.aevonChain) ? state.aevonChain : [];
  return Math.max(0, Math.floor(Number(levels[i]) || 0));
}

function getAevonChainPurchasedLevel(index) {
  const i = Math.max(0, Math.min(AEVON_CHAIN_TIERS.length - 1, Math.floor(Number(index) || 0)));
  const purchased = Array.isArray(state.aevonChainPurchased) ? state.aevonChainPurchased : [];
  return Math.max(0, Math.floor(Number(purchased[i]) || 0));
}

function getAevonChainCost(index) {
  const i = Math.max(0, Math.min(AEVON_CHAIN_TIERS.length - 1, Math.floor(Number(index) || 0)));
  const tier = AEVON_CHAIN_TIERS[i];
  // Only player-purchased levels scale the cost. Free auto-created levels do not.
  const purchased = getAevonChainPurchasedLevel(i);
  const scale = D(1.6).pow(purchased);
  return {
    aevon: i === 0 && purchased === 0 ? D(1) : scale.times(tier.aevon).ceil(),
    biomass: scale.times(tier.biomass).ceil(),
    minerals: scale.times(tier.minerals).ceil()
  };
}

function getAevonChainMilestone(index, planet = state) {
  const purchases = Math.max(0, Math.floor(Number(planet.aevonChainPurchased?.[index]) || 0));
  return Math.pow(1.5, Math.floor(purchases / 5));
}

function canBuyAevonChainTier(index) {
  if (!state.frontline?.established) return false;
  const i = Math.max(0, Math.min(AEVON_CHAIN_TIERS.length - 1, Math.floor(Number(index) || 0)));
  if (i > 0 && getAevonChainLevel(i - 1) <= 0) return false;
  const cost = getAevonChainCost(i);
  return getResourceAmount('aevon').gte(D(cost.aevon))
    && getResourceAmount('wood').gte(D(cost.biomass))
    && getResourceAmount('stone').gte(D(cost.minerals));
}

function buyAevonChainTier(index) {
  if (!canBuyAevonChainTier(index)) return;
  const i = Math.max(0, Math.min(AEVON_CHAIN_TIERS.length - 1, Math.floor(Number(index) || 0)));
  const cost = getAevonChainCost(i);
  if (!spendResources(cost.biomass, cost.minerals)) return;
  if (!spendResource(state.planetIndex, 'aevon', cost.aevon)) return;
  if (!Array.isArray(state.aevonChain)) state.aevonChain = AEVON_CHAIN_TIERS.map(() => 0);
  if (!Array.isArray(state.aevonChainPurchased)) state.aevonChainPurchased = AEVON_CHAIN_TIERS.map(() => 0);
  state.aevonChain[i] = getAevonChainLevel(i) + 1;
  state.aevonChainPurchased[i] = getAevonChainPurchasedLevel(i) + 1;
  log(`Built ${AEVON_CHAIN_TIERS[i].name} (Lv ${formatTiered(state.aevonChain[i])}).`);
  render();
  saveGame();
}

function normalizeBoundEchoState(target = state) {
  if (!target || typeof target !== 'object') return;
  if (!Array.isArray(target.planetEchoes)) target.planetEchoes = [];
  target.planetEchoes = PLANETS.map((_, i) => Math.max(0, Math.floor(Number(target.planetEchoes[i]) || 0)));
  target.echoes = decMax0(target.echoes);
  target.solarReversions = Math.max(0, Math.floor(Number(target.solarReversions) || 0));
  target.wipedEchoes = Math.max(0, Math.floor(Number(target.wipedEchoes) || 0));
  target.earthSaved = Boolean(target.earthSaved) || target.solarReversions >= SOLAR_REVERSIONS_TO_SAVE_EARTH;
  if (!Object.prototype.hasOwnProperty.call(REVERT_COMMITMENTS, target.revertCommitment)) target.revertCommitment = 'min';
}

function getPlanetBoundEchoes(planetIndex) {
  const idx = Math.max(0, Math.min(PLANETS.length - 1, Math.floor(Number(planetIndex) || 0)));
  return Math.max(0, Math.floor(Number(state.planetEchoes?.[idx]) || 0));
}

// Concave local multiplier: 1 + CAP * s / (s + SCALE).
function localEchoMult(s) {
  const n = Math.max(0, Number(s) || 0);
  return 1 + LOCAL_ECHO_CAP * n / (n + LOCAL_ECHO_SCALE);
}

// Concave per-planet contribution to the empire-wide "weakest link" product.
function globalEchoMult(s) {
  const n = Math.max(0, Number(s) || 0);
  return 1 + GLOBAL_ECHO_CAP * n / (n + GLOBAL_ECHO_SCALE);
}

function getGlobalEchoMultiplier() {
  let product = 1;
  for (let i = 0; i < PLANETS.length; i++) product *= globalEchoMult(getPlanetBoundEchoes(i));
  return product;
}

function getSolarReversionAevonMultiplier() {
  return 1 + SOLAR_REVERSION_AEVON_PER_WIPED * Math.max(0, Math.floor(Number(state.wipedEchoes) || 0));
}

function getAevonProductionMultiplier(planetIndex) {
  return localEchoMult(getPlanetBoundEchoes(planetIndex))
    * getGlobalEchoMultiplier()
    * getSolarReversionAevonMultiplier()
    * getAevonConduitMultiplier();
}

function getRevertBaseCost(planetIndex) {
  const n = Math.max(0, Math.min(PLANETS.length - 1, Math.floor(Number(planetIndex) || 0)));
  const indexScale = D(Math.pow(n + 1, REVERT_PLANET_COST_EXPONENT));
  const reversionScale = D(Math.max(0.01, Math.pow(SOLAR_REVERSION_COST_COMPRESSION, Math.max(0, Math.floor(Number(state.solarReversions) || 0)))));
  const scale = indexScale.times(reversionScale);
  return {
    aevon: REVERT_BASE_AEVON.times(scale).ceil(),
    biomass: REVERT_BASE_BIOMASS.times(scale).ceil(),
    minerals: REVERT_BASE_MINERALS.times(scale).ceil()
  };
}

function getRevertAevonSpend(planetIndex) {
  const base = getRevertBaseCost(planetIndex);
  const commitment = Object.prototype.hasOwnProperty.call(REVERT_COMMITMENTS, state.revertCommitment)
    ? state.revertCommitment : 'min';
  const local = getLocalStockpile(getPlanetStateRef(planetIndex), 'aevon');
  if (commitment === 'all') return Decimal.max(base.aevon, local.floor());
  return base.aevon.times(REVERT_COMMITMENTS[commitment]).ceil();
}

function getRevertPayout(planetIndex, spend = getRevertAevonSpend(planetIndex)) {
  const baseAevon = getRevertBaseCost(planetIndex).aevon;
  const ratio = decMax0(spend).div(baseAevon);
  if (ratio.lt(1)) return 0;
  return Math.max(1, Math.floor(1 + REVERT_PAYOUT_LOG_FACTOR * ratio.log10()));
}

function canRevertPlanet(planetIndex) {
  const idx = Math.max(0, Math.min(PLANETS.length - 1, Math.floor(Number(planetIndex) || 0)));
  const planet = getPlanetStateRef(idx);
  if (!planet || !planet.frontline?.established) return false;
  const base = getRevertBaseCost(idx);
  const spend = getRevertAevonSpend(idx);
  if (spend.lt(base.aevon)) return false;
  return getLocalStockpile(planet, 'aevon').gte(spend)
    && getLocalStockpile(planet, 'wood').gte(base.biomass)
    && getLocalStockpile(planet, 'stone').gte(base.minerals);
}

function setRevertCommitment(value) {
  if (!Object.prototype.hasOwnProperty.call(REVERT_COMMITMENTS, value)) return;
  state.revertCommitment = value;
  render();
  saveGame();
}

function revertPlanet(planetIndex) {
  const idx = Math.max(0, Math.min(PLANETS.length - 1, Math.floor(Number(planetIndex) || 0)));
  if (!canRevertPlanet(idx)) return false;
  const planet = getPlanetStateRef(idx);
  const base = getRevertBaseCost(idx);
  const spend = getRevertAevonSpend(idx);
  const localAevon = getLocalStockpile(planet, 'aevon');
  const localWood = getLocalStockpile(planet, 'wood');
  const localStone = getLocalStockpile(planet, 'stone');
  if (localAevon.lt(spend) || localWood.lt(base.biomass) || localStone.lt(base.minerals)) return false;

  const payout = getRevertPayout(idx, spend);
  state.establishedPlanets = Math.max(0, (Number(state.establishedPlanets) || 0) - 1);
  setLocalStockpile(planet, 'aevon', localAevon.minus(spend));
  setLocalStockpile(planet, 'wood', localWood.minus(base.biomass));
  setLocalStockpile(planet, 'stone', localStone.minus(base.minerals));
  state.planetEchoes[idx] = getPlanetBoundEchoes(idx) + payout;
  state.echoes = decMax0(state.echoes).plus(payout);

  const fresh = createPlanetState(idx);
  if (idx === state.planetIndex) {
    Object.assign(state, fresh, { planetIndex: idx });
    normalizeResourceState(state);
    normalizePlanetSkills(state);
    normalizeAevonChain(state);
    normalizeAllFrontlineCheckpoints(state);
  } else {
    state.planetStates[idx] = fresh;
  }
  syncLinkedPlanetResources();
  captureCurrentPlanetState();
  combatAccum = 0;
  arkPlanetIndex = state.planetIndex;
  log(`${PLANETS[idx]} reverted through the Ark: +${formatTiered(payout)} Bound Echo (local) and +${formatTiered(payout)} Echoes.`);
  renderArkPlanet();
  render();
  saveGame();
  return true;
}

function canSolarReversion() {
  for (let i = 0; i < PLANETS.length; i++) {
    if (getPlanetBoundEchoes(i) < 1) return false;
  }
  return true;
}

function showEarthVictory() {
  const dialog = document.getElementById('earthVictoryDialog');
  if (dialog && typeof dialog.showModal === 'function') {
    if (!dialog.open) dialog.showModal();
  } else {
    window.alert('Earth Saved! The Sun has been restored. You can continue exploring.');
  }
}

function solarReversion() {
  if (!canSolarReversion()) return false;
  const wiped = PLANETS.reduce((sum, _, i) => sum + getPlanetBoundEchoes(i), 0);
  state.solarReversions = Math.max(0, Math.floor(Number(state.solarReversions) || 0)) + 1;
  state.wipedEchoes = Math.max(0, Math.floor(Number(state.wipedEchoes) || 0)) + wiped;
  state.planetEchoes = PLANETS.map(() => 0);
  state.planetStates = {};
  // Start the next solar cycle at the first landing. Permanent Ark progress stays.
  state.planetIndex = 0;
  state.highestUnlockedPlanet = 0;
  state.establishedPlanets = 0;
  state.linkNetwork = { wood: D(0), stone: D(0), __migratedSplit: true };
  Object.assign(state, createPlanetState(0), { planetIndex: 0 });
  normalizeResourceState(state);
  normalizePlanetSkills(state);
  normalizeAevonChain(state);
  normalizeAllFrontlineCheckpoints(state);
  syncLinkedPlanetResources();
  captureCurrentPlanetState();
  combatAccum = 0;
  arkPlanetIndex = 0;
  log(`Solar Reversion pulsed: ${formatTiered(wiped)} Bound Echoes wiped, +${formatTiered(Math.round(wiped * SOLAR_REVERSION_AEVON_PER_WIPED * 100))}% permanent global Aevon.`);
  const savedEarthNow = state.solarReversions >= SOLAR_REVERSIONS_TO_SAVE_EARTH && !state.earthSaved;
  if (savedEarthNow) {
    state.earthSaved = true;
    log(`EARTH SAVED — ${state.solarReversions} Solar Reversions exceeded the Sun's ${SUN_TO_PROXIMA_MASS}x mass advantage over Proxima Centauri. The Ark's work continues beyond the Sun.`);
  }
  renderArkPlanet();
  render();
  saveGame();
  if (savedEarthNow) showEarthVictory();
  return true;
}

function getAevonChainRate() {
  const chambers = getAevonChainLevel(0);
  const multiplier = 1 + getProsperityUpgradeLevel('production') * 0.1;
  return chambers * AEVON_CHAIN_TIERS[0].rate * multiplier * getAevonChainMilestone(0)
    * getAevonProductionMultiplier(state.planetIndex);
}

function simulateAevonChain(planet, dt, planetIndex = state.planetIndex) {
  if (!planet || typeof planet !== 'object' || !planet.frontline?.established) return;
  if (!Array.isArray(planet.aevonChain) || planet.aevonChain.length < AEVON_CHAIN_TIERS.length) return;
  const multiplier = 1 + getProsperityUpgradeLevel('production') * 0.1;
  const chambers = Math.max(0, Math.floor(Number(planet.aevonChain[0]) || 0));
  if (chambers > 0) {
    planet.tribute = getLocalStockpile(planet, 'aevon').plus(D(chambers).times(AEVON_CHAIN_TIERS[0].rate)
      .times(multiplier).times(getAevonChainMilestone(0, planet)).times(getAevonProductionMultiplier(planetIndex)).times(dt));
  }
  if (!Array.isArray(planet.aevonChainProgress) || planet.aevonChainProgress.length < AEVON_CHAIN_TIERS.length) {
    planet.aevonChainProgress = AEVON_CHAIN_TIERS.map(() => 0);
  }
  // Free structures do not count toward purchase milestones.
  for (let i = AEVON_CHAIN_TIERS.length - 1; i >= 1; i--) {
    const level = Math.max(0, Math.floor(Number(planet.aevonChain[i]) || 0));
    if (level <= 0) continue;
    const produced = (Number(planet.aevonChainProgress[i]) || 0)
      + dt * level * AEVON_CHAIN_TIERS[i].rate * getAevonChainMilestone(i, planet);
    const whole = Math.floor(produced);
    planet.aevonChainProgress[i] = produced - whole;
    if (whole > 0) {
      // Free auto-created level: raise the total only, never the purchase counter.
      planet.aevonChain[i - 1] = Math.max(0, Math.floor(Number(planet.aevonChain[i - 1]) || 0)) + whole;
    }
  }
}

function tickPlanetAevonPayout(planet, dt, planetIndex = state.planetIndex) {
  if (!planet?.frontline?.established) return;
  const rate = (1 + getProsperityUpgradeLevel('production') * 0.1) * getAevonProductionMultiplier(planetIndex);
  const timer = (Number(planet.prosperityProductionTimer) || 0) + dt * rate;
  const payouts = Math.floor(timer / 600);
  planet.prosperityProductionTimer = timer - payouts * 600;
  if (payouts > 0) {
    planet.tribute = getLocalStockpile(planet, 'aevon').plus(payouts);
  }
}

function installAevonChainUI() {
  const list = document.getElementById('aevonChainList');
  if (!list || list.childElementCount) return;
  AEVON_CHAIN_TIERS.forEach((tier, i) => {
    const row = document.createElement('div');
    row.className = 'skill-row aevon-chain-row';
    row.innerHTML = `<div><strong>${tier.name}</strong> <span class="sub">(Lv <span id="aevonChainLevel${i}">0</span>)</span><br /><span class="sub">${tier.output}</span><br /><span class="sub" id="aevonChainMilestone${i}"></span></div><button type="button" id="aevonChainBtn${i}">Build<span class="btn-cost" id="aevonChainCost${i}"></span></button>`;
    const button = row.querySelector('button');
    if (button) button.addEventListener('click', () => buyAevonChainTier(i));
    list.appendChild(row);
  });
}

const FRONTLINE_STAGES = [
  { key: 'atmosphere', label: 'Create Atmosphere', target: 1200, image: 'assets/frontline-1.png' },
  { key: 'water', label: 'Create Water', target: 1800, image: 'assets/frontline-2.png' },
  { key: 'life', label: 'Create Life', target: 2400, image: 'assets/frontline-3.png' },
  { key: 'establish', label: 'Establish Civilization', target: 0, image: 'assets/frontline-4.png' },
  { key: 'done', label: 'Civilization Established', target: 0, image: 'assets/frontline-5.png' }
];

const FRONTLINE_CHECKPOINT_LABELS = ['Survey Beacon', 'Supply Cache', 'Forward Camp'];
const ATMOSPHERE_STEP_LABELS = [
  'Energize core to build a protective magnetosphere',
  'Construct factories to pump gas and pressure.',
  'Balance and filter gases for breathable air.'
];
const FRONTLINE_CHECKPOINT_COSTS = [
  { biomass: 200, minerals: 100 }, // Create Atmosphere
  { biomass: 400, minerals: 200 }, // Create Water
  { biomass: 800, minerals: 400 }, // Create Life
  { biomass: 1600, minerals: 800 } // Establish Civilization
];

function getFrontlineCheckpointLabel(stageIndex, checkpointIndex) {
  const i = Math.max(0, Math.min(2, Math.floor(Number(checkpointIndex) || 0)));
  if (Math.floor(Number(stageIndex) || 0) === 0) {
    return ATMOSPHERE_STEP_LABELS[i] || FRONTLINE_CHECKPOINT_LABELS[i] || `Checkpoint ${i + 1}`;
  }
  return FRONTLINE_CHECKPOINT_LABELS[i] || `Checkpoint ${i + 1}`;
}

function getFrontlineStageIndex(fl) {
  const raw = Number(fl && fl.stage);
  const idx = Number.isFinite(raw) ? Math.floor(raw) : 0;
  return Math.max(0, Math.min(FRONTLINE_STAGES.length - 1, idx));
}

function getFrontlineCheckpointCount(fl) {
  const raw = Number(fl && fl.checkpoint);
  const count = Number.isFinite(raw) ? Math.floor(raw) : 0;
  return Math.max(0, Math.min(3, count));
}

function getFrontlineCheckpointCost(stageIndex, checkpointIndex) {
  const stage = Math.max(0, Math.min(FRONTLINE_CHECKPOINT_COSTS.length - 1, Math.floor(Number(stageIndex) || 0)));
  const checkpoint = Math.max(0, Math.min(2, Math.floor(Number(checkpointIndex) || 0)));
  const base = FRONTLINE_CHECKPOINT_COSTS[stage];
  const scale = Math.pow(2, checkpoint);
  return { biomass: base.biomass * scale, minerals: base.minerals * scale };
}

// Progress is capped until the next checkpoint is purchased. The final checkpoint
// is the explicit hand-off to the next phase; stage 3 uses it to unlock Establish.
function getFrontlineProgressLimit(fl) {
  const stage = getFrontlineStageIndex(fl);
  const target = Number(FRONTLINE_STAGES[stage].target) || 0;
  if (target <= 0) return 0;
  const checkpoint = getFrontlineCheckpointCount(fl);
  if (checkpoint >= 3) return target;
  return Math.ceil(target * (checkpoint + 1) / 3);
}

function getFrontlineRateForCount(count) {
  const units = Math.max(0, Math.floor(Number(count) || 0));
  if (units <= 0) return 0;
  // More front liners = faster, with mild diminishing returns.
  return units * 1.5 + Math.max(0, units - 10) * 0.5;
}

function getFrontlineStageDef() {
  const idx = getFrontlineStageIndex(state.frontline);
  return { ...FRONTLINE_STAGES[idx], index: idx };
}

function getFrontlineRate() {
  const count = Array.isArray(state.frontliners) ? state.frontliners.length : (state.fighters || 0);
  return getFrontlineRateForCount(count);
}

function advanceFrontlineStage(fl, stageIndex, offline) {
  const completed = FRONTLINE_STAGES[stageIndex];
  fl.progress = Math.max(0, (Number(fl.progress) || 0) - (Number(completed.target) || 0));
  fl.stage = stageIndex + 1;
  fl.checkpoint = 0;
  if (fl.stage >= 3) {
    fl.progress = 0;
  } else {
    fl.progress = Math.min(fl.progress, getFrontlineProgressLimit(fl));
  }
  if (!offline) {
    if (fl.stage === 1) log('Front Line completed atmosphere generation. Water creation is next.');
    else if (fl.stage === 2) log('Front Line created stable water systems. Life seeding is next.');
    else if (fl.stage === 3) log('Front Line seeded life. Secure the checkpoints, then Establish (requires 50 Front Liners).');
  }
}

function addFrontlineProgress(fl, dt, frontlinerCount, offline = false) {
  if (!fl || fl.established || !fl.deployed) return;
  const stage = getFrontlineStageIndex(fl);
  if (stage < 0 || stage > 2) return;
  const rate = getFrontlineRateForCount(frontlinerCount);
  if (rate <= 0) return;

  const target = Number(FRONTLINE_STAGES[stage].target) || 0;
  const limit = getFrontlineProgressLimit(fl);
  fl.progress = Math.min(limit, (Number(fl.progress) || 0) + rate * dt);
  if (getFrontlineCheckpointCount(fl) >= 3 && fl.progress >= target) {
    advanceFrontlineStage(fl, stage, offline);
  }
}

function buyFrontlineCheckpoint(index) {
  const fl = state.frontline;
  if (!fl || fl.established) return;
  const stage = getFrontlineStageIndex(fl);
  if (stage > 3) return;
  const next = getFrontlineCheckpointCount(fl);
  if (Number(index) !== next || next >= 3) return;

  const cost = getFrontlineCheckpointCost(stage, next);
  if (!spendResources(cost.biomass, cost.minerals)) return;
  fl.checkpoint = next + 1;
  const xpReward = 25 + stage * 25 + next * 10;
  gainXp(xpReward);
  log(`${getFrontlineCheckpointLabel(stage, next)} secured for ${stageDefLabel(stage)} (${fl.checkpoint}/3 checkpoints). +${formatTiered(xpReward)} XP.`);
  if (stage <= 2 && getFrontlineCheckpointCount(fl) >= 3) {
    addFrontlineProgress(fl, 0, Array.isArray(state.frontliners) ? state.frontliners.length : (state.fighters || 0), false);
  }
  render();
  saveGame();
}

function stageDefLabel(stageIndex) {
  return FRONTLINE_STAGES[Math.max(0, Math.min(FRONTLINE_STAGES.length - 1, Math.floor(Number(stageIndex) || 0)))].label;
}

function updateFrontlineProgress(dt, offline = false) {
  const fl = state.frontline;
  if (!fl) return;
  const count = Array.isArray(state.frontliners) ? state.frontliners.length : (state.fighters || 0);
  addFrontlineProgress(fl, dt, count, offline);
}

function normalizeFrontlineCheckpoints(fl) {
  if (!fl || typeof fl !== 'object') return;
  fl.stage = getFrontlineStageIndex(fl);
  const rawCheckpoint = Number(fl.checkpoint);
  let checkpoint = Number.isFinite(rawCheckpoint) ? Math.floor(rawCheckpoint) : 0;

  // Existing v8 saves predate checkpoints. Infer how many were already earned in
  // the current work phase from progress, but never grant the establish phase for free.
  if (fl.checkpoint === undefined || fl.checkpoint === null) {
    const target = Number(FRONTLINE_STAGES[fl.stage].target) || 0;
    const progress = Math.max(0, Number(fl.progress) || 0);
    checkpoint = fl.stage <= 2 && target > 0
      ? (progress >= target ? 3 : progress >= target * 2 / 3 ? 2 : progress >= target / 3 ? 1 : 0)
      : 0;
  }
  fl.checkpoint = Math.max(0, Math.min(3, checkpoint));
  fl.progress = Math.max(0, Number(fl.progress) || 0);
  if (!fl.established) {
    if (fl.stage <= 2) fl.progress = Math.min(fl.progress, getFrontlineProgressLimit(fl));
    else fl.progress = 0;
  }
}

function normalizeAllFrontlineCheckpoints(target) {
  if (!target || typeof target !== 'object') return;
  if (target.frontline) normalizeFrontlineCheckpoints(target.frontline);
  Object.values(target.planetStates || {}).forEach(planet => {
    if (planet && typeof planet === 'object' && planet.frontline) normalizeFrontlineCheckpoints(planet.frontline);
  });
}

function normalizePlanetSkills(target) {
  if (!target || typeof target !== 'object') return;
  target.skills = clonePlanetSkills(target.skills);
  Object.values(target.planetStates || {}).forEach(planet => {
    if (planet && typeof planet === 'object') planet.skills = clonePlanetSkills(planet.skills);
  });
}

function normalizeAevonChain(target) {
  if (!target || typeof target !== 'object') return;
  const size = AEVON_CHAIN_TIERS.length;
  const normalizeOne = (planet) => {
    if (!planet || typeof planet !== 'object') return;
    planet.xp = Math.max(0, Number(planet.xp) || 0);
    planet.planetUpgrades = {
      biomassAccel: Math.max(0, Math.floor(Number(planet.planetUpgrades?.biomassAccel) || 0)),
      mineralAccel: Math.max(0, Math.floor(Number(planet.planetUpgrades?.mineralAccel) || 0))
    };
    const levels = Array.isArray(planet.aevonChain) ? planet.aevonChain : [];
    const progress = Array.isArray(planet.aevonChainProgress) ? planet.aevonChainProgress : [];
    // Old saves had no purchase counter. Treat their existing levels as purchased
    // so they do not receive a retroactive discount; future free levels are excluded.
    const purchased = Array.isArray(planet.aevonChainPurchased)
      ? planet.aevonChainPurchased
      : levels;
    const total = Array.from({ length: size }, (_, i) =>
      Math.max(0, Math.floor(Number(levels[i]) || 0)));
    planet.aevonChain = total;
    planet.aevonChainPurchased = Array.from({ length: size }, (_, i) => {
      const raw = purchased[i];
      const count = raw === undefined ? total[i] : Math.floor(Number(raw) || 0);
      return Math.min(total[i], Math.max(0, count));
    });
    planet.aevonChainProgress = Array.from({ length: size }, (_, i) =>
      Math.min(0.999999, Math.max(0, Number(progress[i]) || 0)));
  };
  normalizeOne(target);
  Object.values(target.planetStates || {}).forEach(normalizeOne);
}

function normalizeLinkState(target) {
  if (!target || typeof target !== 'object') return;
  target.linkNetwork = normalizeLinkNetwork(target);
  target.linkGateBuilt = !!target.linkGateBuilt;
  Object.values(target.planetStates || {}).forEach(planet => {
    if (!planet || typeof planet !== 'object') return;
    planet.linkGateBuilt = !!planet.linkGateBuilt;
  });
}

function renderFrontlineCheckpointControls(fl) {
  const heading = document.getElementById("frontlineCheckpointHeading");
  const grid = document.getElementById("frontlineCheckpointGrid");
  if (!heading || !grid) return;

  const stage = getFrontlineStageIndex(fl);
  const active = !fl.established && stage <= 3;
  heading.hidden = !active;
  grid.hidden = !active;
  grid.classList.toggle('atmosphere-steps', stage === 0);
  if (!active) return;

  const secured = getFrontlineCheckpointCount(fl);
  const countEl = document.getElementById("frontlineCheckpointCount");
  if (countEl) countEl.textContent = `${secured} / 3 secured`;

  for (let i = 0; i < 3; i++) {
    const btn = document.getElementById(`frontlineCheckpoint${i}`);
    const costEl = document.getElementById(`frontlineCheckpointStatus${i}`);
    if (!btn || !costEl) continue;
    const cost = getFrontlineCheckpointCost(stage, i);
    const isSecured = i < secured;
    const isNext = i === secured;
    btn.classList.toggle("secured", isSecured);
    btn.classList.toggle("next", isNext);
    btn.disabled = !isNext || getResourceAmount('wood').lt(D(cost.biomass)) || getResourceAmount('stone').lt(D(cost.minerals));
    btn.firstChild.textContent = `${getFrontlineCheckpointLabel(stage, i)}${isSecured ? ' ✓' : ''}`;
    costEl.textContent = isSecured
      ? "Secured"
      : `${formatPrice(cost.biomass)} Biomass + ${formatPrice(cost.minerals)} Minerals`;
    btn.title = isSecured
      ? "Already secured"
      : isNext
        ? "Next checkpoint"
        : "Secure earlier checkpoints first";
  }
}

function toggleFrontlineDeploy() {
  const fl = state.frontline;
  if (!fl || fl.established) return;
  fl.deployed = !fl.deployed;
  if (fl.deployed) {
    state.frontliners.forEach(f => {
      if (f.phase === 'ready' || f.phase === 'march_in') f.phase = 'march_out';
    });
  } else {
    state.frontliners.forEach(f => {
      if (f.phase === 'frontline' || f.phase === 'march_out' || f.phase === 'offscreen') {
        f.phase = 'march_in';
        f.x = 108;
        f.y = getFrontlinerTarget(0).y;
      }
    });
  }
  log(fl.deployed ? 'Front Liners deployed to terraform the planet.' : 'Front Liners recalled from terraforming duty.');
  render();
}

function establishFrontlineCivilization() {
  const fl = state.frontline;
  if (!fl || fl.established) return;
  const count = Array.isArray(state.frontliners) ? state.frontliners.length : (state.fighters || 0);
  if (fl.stage !== 3 || count < 50 || getFrontlineCheckpointCount(fl) < 3) return;
  fl.established = true;
  state.establishedPlanets = Math.max(0, Math.floor(Number(state.establishedPlanets) || 0)) + 1;
  fl.stage = 4;
  fl.checkpoint = 3;
  fl.progress = 0;
  fl.deployed = false;
  state.fighting = false;
  state.frontliners.forEach(f => {
    f.phase = 'frontline';
    f.flx = typeof f.flx === 'number' ? f.flx : Math.random() * 100;
    f.fly = 88 + Math.random() * 10;
  });
  const reward = 1;
  state.tribute = getLocalStockpile(state, 'aevon').plus(reward);
  log(`Civilization established! Front Liners join the new planetary society. +${formatTiered(reward)} Aevon awarded.`);
  render();
}

function getFrontlinerTarget(index) {
  const col = index % 5;
  const row = Math.floor(index / 5);
  return {
    x: 62 + (col * 3),
    y: 66 - (row * 2) // a little up from base (base is y 68)
  };
}

function createFrontliner() {
  const idx = state.frontliners.length;
  const target = getFrontlinerTarget(idx);
  const fl = state.frontline || { deployed: false, established: false };
  const frontlineMode = !!fl.deployed || !!fl.established;
  return {
    phase: frontlineMode ? 'frontline' : 'march_in',
    x: frontlineMode ? -5 : 50,
    y: frontlineMode ? 92 : 68,
    targetX: target.x,
    targetY: target.y,
    bob: Math.random() * Math.PI * 2,
    flx: -5 - Math.random() * 15,
    fly: 88 + Math.random() * 10,
    fldir: Math.random() < 0.5 ? -1 : 1,
    flspeed: 7 + Math.random() * 7,
    flturn: Math.random() * 6,
    flPause: 0,
    flPauseTimer: 3 + Math.random() * 8,
    spriteVariant: Math.random() < 0.5 ? 'female' : 'male'
  };
}

function syncFightersCount() {
  state.fighters = state.frontliners.length;
}

function updateFrontliners(dt) {
  const speed = 18; // percent per second
  const base = { x: 50, y: 68 };
  const fl = state.frontline || { deployed: false, established: false };
  const frontlineMode = !!fl.deployed || !!fl.established;
  state.frontliners.forEach((f, i) => {
    const target = getFrontlinerTarget(i);
    f.targetX = target.x;
    f.targetY = target.y;
    f.bob = (f.bob || 0) + dt;
    f.flx = typeof f.flx === 'number' ? f.flx : -5 - Math.random() * 15;
    f.fly = typeof f.fly === 'number' ? f.fly : 88 + Math.random() * 10;
    f.fldir = typeof f.fldir === 'number' ? f.fldir : 1;
    f.flspeed = typeof f.flspeed === 'number' ? f.flspeed : 7 + Math.random() * 7;
    f.flturn = typeof f.flturn === 'number' ? f.flturn : Math.random() * 6;
    f.flPause = typeof f.flPause === 'number' ? f.flPause : 0;
    f.flPauseTimer = typeof f.flPauseTimer === 'number' ? f.flPauseTimer : 3 + Math.random() * 8;
    if (f.spriteVariant === 'peace') f.spriteVariant = 'male';
    else if (f.spriteVariant === 'original') f.spriteVariant = 'female';
    else if (f.spriteVariant !== 'male' && f.spriteVariant !== 'female') {
      f.spriteVariant = Math.random() < 0.5 ? 'female' : 'male';
    }

    // Deployed/established units live on the Front Line tab and no longer appear on Planet.
    if (frontlineMode && (f.phase === 'ready' || f.phase === 'march_in' || f.phase === 'offscreen')) {
      f.phase = 'frontline';
    }

    if (f.phase === 'frontline') {
      if (f.flPause > 0) {
        f.flPause = Math.max(0, f.flPause - dt);
        f.x = f.flx;
        f.y = f.fly;
        return;
      }
      f.flPauseTimer -= dt;
      if (f.flPauseTimer <= 0) {
        f.flPause = 1.5 + Math.random() * 1.5;
        f.flPauseTimer = 4 + Math.random() * 8;
        f.x = f.flx;
        f.y = f.fly;
        return;
      }
      f.flx += f.fldir * f.flspeed * dt;
      f.fly += Math.sin(f.bob * 2 + i) * 0.35 * dt;
      f.fly = Math.max(86, Math.min(97, f.fly));
      f.flturn -= dt;
      if (f.flturn <= 0 || f.flx > 105 || f.flx < -5) {
        f.fldir = f.flx > 100 ? -1 : (f.flx < 0 ? 1 : (Math.random() < 0.5 ? -1 : 1));
        f.flturn = 2 + Math.random() * 6;
        f.flspeed = 7 + Math.random() * 7;
        if (f.flx > 105) f.flx = 105;
        if (f.flx < -5) f.flx = -5;
      }
      f.x = f.flx;
      f.y = f.fly;
      if (!frontlineMode) f.phase = 'return_base';
      return;
    }

    if (f.phase === 'march_in') {
      const dx = f.targetX - f.x;
      const dy = f.targetY - f.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 0.5) {
        f.x = f.targetX; f.y = f.targetY; f.phase = 'ready';
      } else {
        const step = Math.min(dist, speed * dt);
        f.x += (dx / dist) * step;
        f.y += (dy / dist) * step;
      }
    } else if (f.phase === 'ready') {
      // When not deployed, return to base and go inside.
      if (!fl.deployed && !state.fighting) {
        f.phase = 'return_base';
      } else {
        f.phase = 'march_out';
      }
    } else if (f.phase === 'return_base') {
      const dx = base.x - f.x;
      const dy = base.y - f.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 1.2) {
        f.phase = 'home';
        f.x = base.x;
        f.y = base.y;
      } else {
        const step = Math.min(dist, speed * dt);
        f.x += (dx / dist) * step;
        f.y += (dy / dist) * step;
      }
    } else if (f.phase === 'home') {
      f.x = base.x;
      f.y = base.y;
      if (fl.deployed || state.fighting) f.phase = 'march_out';
    } else if (f.phase === 'march_out') {
      const exitX = 108;
      const exitY = f.targetY - 1;
      const dx = exitX - f.x;
      const dy = exitY - f.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 0.5) {
        f.x = exitX; f.y = exitY;
        f.phase = frontlineMode ? 'frontline' : 'offscreen';
        if (frontlineMode) {
          f.flx = -5 - Math.random() * 15;
          f.fly = 88 + Math.random() * 10;
          f.fldir = 1;
          f.flspeed = 7 + Math.random() * 7;
          f.flturn = 2 + Math.random() * 6;
        }
      } else {
        const step = Math.min(dist, speed * dt);
        f.x += (dx / dist) * step;
        f.y += (dy / dist) * step;
      }
    } else if (f.phase === 'offscreen') {
      f.x = 108;
      f.y = f.targetY - 1;
      if (!frontlineMode && !state.fighting) f.phase = 'march_in';
    }
  });
}

function canStartFrontlinerBuild() {
  return !state.frontlinerBuild.active && state.quarryBuilt && getResourceAmount('stone').gte(D(getFighterCost()));
}

function getXpMult(planet = state) {
  return 1 + (Number(planet.skills?.combat) || 0) * 0.25;
}

function maxGatherers() {
  return state.bases * 10;
}

function getWorkerBuildDuration() {
  // Base upgrade: -15% per level, plus Rapid Deployment, min 5s.
  return Math.max(5, Math.round(20 * Math.pow(0.85, state.workerBuildSpeedLevel || 0) * getRapidDeploymentFactor()));
}

function getWorkerBuildSpeedCost() {
  return {
    wood: Math.floor(60 * Math.pow(1.8, state.workerBuildSpeedLevel || 0)),
    stone: Math.floor(25 * Math.pow(1.7, state.workerBuildSpeedLevel || 0))
  };
}

function getFrontlinerBuildDuration() {
  return Math.max(5, Math.round(20 * Math.pow(0.85, state.frontlinerBuildSpeedLevel || 0) * getRapidDeploymentFactor()));
}

function getFrontlinerBuildSpeedCost() {
  return {
    wood: Math.floor(80 * Math.pow(1.8, state.frontlinerBuildSpeedLevel || 0)),
    stone: Math.floor(40 * Math.pow(1.7, state.frontlinerBuildSpeedLevel || 0))
  };
}

function getArkUpgradeLevel(key) {
  const def = ARK_UPGRADE_DEFS[key];
  if (!def) return 0;
  return Math.max(0, Math.min(def.max, Math.floor(Number(state.arkUpgrades?.[key]) || 0)));
}

function getArkUpgradeCost(key) {
  const def = ARK_UPGRADE_DEFS[key];
  if (!def) return null;
  const level = getArkUpgradeLevel(key);
  if (level >= def.max) return null;
  if (def.growth) return D(def.baseCost).times(D(def.growth).pow(level)).ceil();
  return D(def.baseCost).plus(D(def.stepCost).times(level)).ceil();
}

function canBuyArkUpgrade(key) {
  const cost = getArkUpgradeCost(key);
  return cost !== null && decMax0(state.echoes).gte(cost);
}

function buyArkUpgrade(key) {
  if (!canBuyArkUpgrade(key)) return;
  const cost = getArkUpgradeCost(key);
  state.echoes = decMax0(state.echoes).minus(cost);
  state.arkUpgrades[key] = getArkUpgradeLevel(key) + 1;
  log(`${ARK_UPGRADE_DEFS[key].name} upgraded to Lv ${state.arkUpgrades[key]}.`);
  render();
  saveGame();
}

function getArkStartingWorkers() {
  return getArkUpgradeLevel('startingWorkers');
}

function getAevonConduitMultiplier() {
  return 1 + getArkUpgradeLevel('aevonduit') * 0.5;
}

function installArkUpgradeUI() {
  const list = document.getElementById('arkUpgradeList');
  if (!list || list.childElementCount) return;
  Object.entries(ARK_UPGRADE_DEFS).forEach(([key, def]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = `arkUpgradeBtn_${key}`;
    button.textContent = def.name;
    const cost = document.createElement('span');
    cost.className = 'btn-cost';
    cost.id = `arkUpgradeCost_${key}`;
    button.appendChild(cost);
    button.addEventListener('click', () => buyArkUpgrade(key));
    list.appendChild(button);
  });
}

function gainXp(amount, planet = state) {
  planet.xp = (Number(planet.xp) || 0) + amount * getXpMult(planet);
}

function hasActiveGatherer() {
  return state.gatherers.length > 0;
}

function getStoneGathererCount() {
  return state.gatherers.filter(g => g.resource === "stone").length;
}

function getNextGathererType() {
  if (!state.quarryBuilt || !state.splitStone) return "wood";
  const stone = getStoneGathererCount();
  const wood = state.gatherers.length - stone;
  return stone < wood ? "stone" : "wood";
}

function setStoneGatherers(count, silent = false) {
  if (!state.quarryBuilt) return;
  const total = state.gatherers.length;
  const stone = Math.min(total, Math.max(0, Math.floor(Number(count) || 0)));
  state.gatherers.forEach((g, idx) => {
    g.resource = idx < stone ? "stone" : "wood";
  });
  state.splitStone = stone > 0;
  if (!silent) {
  log(`Assigned ${formatTiered(stone)} gatherer(s) to Minerals and ${formatTiered(total - stone)} to Biomass.`);
  }
  render();
}

function canStartWorkerBuild() {
  return !state.workerBuild.active && getResourceAmount('wood').gte(D(state.gathererCost)) && state.gatherers.length < maxGatherers();
}

function startWorkerBuild(auto = false, offline = false) {
  if (!canStartWorkerBuild()) return false;
  if (!spendResources(state.gathererCost, 0)) return false;
  const type = getNextGathererType();
  state.workerBuild.active = true;
  state.workerBuild.elapsed = 0;
  state.workerBuild.type = type;
  state.workerBuild.duration = getWorkerBuildDuration();
  const gathererGrowth = Math.max(1.02, 1.12 - getProsperityUpgradeLevel('gathererInflation') * 0.01);
  state.gathererCost = D(state.gathererCost).times(gathererGrowth).floor();
  if (!offline) {
    const label = type === "stone" ? "minerals" : "biomass";
    log(auto ? `Auto-build started: gatherer (${label}).` : `Building a gatherer (${label})...`);
  }
  return true;
}

function buyGatherer() {
  if (!startWorkerBuild(false)) return;
  render();
}

function buyBase() {
  if (!spendResources(state.baseCost, 0)) return;
  state.bases += 1;
  state.baseCost = D(state.baseCost).times(1.8).floor();
  gainXp(15);
  log(`Established Mining Base #${formatTiered(state.bases)} (+10 gatherer capacity).`);
  render();
  saveGame();
}

function buyWorkerBuildSpeed() {
  if ((state.workerBuildSpeedLevel || 0) >= 8) return;
  const cost = getWorkerBuildSpeedCost();
  if (!spendResources(cost.wood, cost.stone)) return;
  state.workerBuildSpeedLevel = (state.workerBuildSpeedLevel || 0) + 1;
  const newDuration = getWorkerBuildDuration();
  if (state.workerBuild.active && state.workerBuild.duration > 0) {
    const pct = Math.min(1, state.workerBuild.elapsed / state.workerBuild.duration);
    state.workerBuild.elapsed = pct * newDuration;
  }
  state.workerBuild.duration = newDuration;
  log(`Worker assembly optimized (Lv ${state.workerBuildSpeedLevel}, ${getWorkerBuildDuration()}s).`);
  render();
  saveGame();
}

function buildQuarry() {
  if (state.quarryBuilt || !hasActiveGatherer() || getResourceAmount('wood').lt(D(state.quarryCost))) return;
  if (!spendResources(state.quarryCost, 0)) return;
  state.quarryBuilt = true;
  state.splitStone = true;
  gainXp(10);
  log("Quarry online! Mineral extraction and Front Line production unlocked.");
  render();
  saveGame();
}

function startFrontlinerBuild(auto = false, offline = false) {
  const cost = getFighterCost();
  if (!canStartFrontlinerBuild()) return false;
  if (!spendResources(0, cost)) return false;
  if (!state.frontlinerBuild) state.frontlinerBuild = { active: false, elapsed: 0, duration: 20 };
  state.frontlinerBuild.active = true;
  state.frontlinerBuild.elapsed = 0;
  state.frontlinerBuild.duration = getFrontlinerBuildDuration();
  if (!offline) {
    log(auto ? "Auto-build started: Front Line unit." : "Training a Front Line unit...");
  }
  return true;
}

function buildFighter() {
  if (!startFrontlinerBuild(false, false)) return;
  render();
}

function buyFrontlinerBuildSpeed() {
  if ((state.frontlinerBuildSpeedLevel || 0) >= 8) return;
  const cost = getFrontlinerBuildSpeedCost();
  if (!spendResources(cost.wood, cost.stone)) return;
  state.frontlinerBuildSpeedLevel = (state.frontlinerBuildSpeedLevel || 0) + 1;
  const newDuration = getFrontlinerBuildDuration();
  if (state.frontlinerBuild.active && state.frontlinerBuild.duration > 0) {
    const pct = Math.min(1, state.frontlinerBuild.elapsed / state.frontlinerBuild.duration);
    state.frontlinerBuild.elapsed = pct * newDuration;
  }
  if (state.frontlinerBuild) state.frontlinerBuild.duration = newDuration;
  log(`Front Line drills improved (Lv ${state.frontlinerBuildSpeedLevel}, ${getFrontlinerBuildDuration()}s).`);
  render();
  saveGame();
}

function deployFrontline() {
  const fl = state.frontline;
  if (!fl) return;
  if (!fl.deployed) {
    fl.deployed = true;
    state.frontliners.forEach(f => {
      if (f.phase === 'ready' || f.phase === 'march_in' || f.phase === 'return_base' || f.phase === 'home') {
        f.phase = 'march_out';
      }
    });
  } else {
    fl.deployed = false;
    // Returning to base is handled by updateFrontliners() (they walk in then disappear).
  }
  render();
}

function toggleCombat() {
  if (!state.quarryBuilt || state.conquered) return;
  state.fighting = !state.fighting;
  if (state.fighting) {
    state.frontliners.forEach(f => { if (f.phase === 'ready' || f.phase === 'march_in' || f.phase === 'return_base' || f.phase === 'home') f.phase = 'march_out'; });
  } else {
    // When disengaging, let units return to base and go inside.
    state.frontliners.forEach(f => { if (f.phase === 'offscreen' || f.phase === 'march_out' || f.phase === 'frontline') { f.phase = (state.frontline && state.frontline.deployed) ? 'frontline' : 'return_base'; } });
  }
  log(state.fighting ? "Engaged planetary resistance!" : "Pulled back from combat.");
  render();
}

function buySkill(branch) {
  const costs = {
    logistics: 20 + state.skills.logistics * 15,
    industry: 25 + state.skills.industry * 15,
    combat: 25 + state.skills.combat * 15
  };
  const cost = costs[branch];
  if (state.xp < cost) return;
  state.xp -= cost;
  state.skills[branch] += 1;
  log(`Upgraded ${branch} skill on this planet to Lv ${state.skills[branch]}.`);
  render();
  saveGame();
}

function buyAutoGatherer() {
  if (state.autoGathererOwned || state.frontline.stage < 1 || getResourceAmount('wood').lt(50000) || getResourceAmount('stone').lt(50000)) return;
  if (!spendResources(50000, 50000)) return;
  state.autoGathererOwned = true;
  state.autoGatherer = true;
  log("Unlocked this planet's Auto-Gatherer with 50K Biomass and 50K Minerals.");
  render();
  saveGame();
}

function toggleAutoGatherer() {
  if (!state.autoGathererOwned) return;
  state.autoGatherer = !state.autoGatherer;
  log(state.autoGatherer ? "Auto-Gatherer enabled." : "Auto-Gatherer disabled.");
  render();
}

function buyAutoFrontliner() {
  if (state.autoFrontlinerOwned || state.frontline.stage < 2 || getResourceAmount('wood').lt(100000) || getResourceAmount('stone').lt(100000)) return;
  if (!spendResources(100000, 100000)) return;
  state.autoFrontlinerOwned = true;
  state.autoFrontliner = true;
  log("Unlocked this planet's Auto-Frontliner with 100K Biomass and 100K Minerals.");
  render();
  saveGame();
}

function toggleAutoFrontliner() {
  if (!state.autoFrontlinerOwned) return;
  state.autoFrontliner = !state.autoFrontliner;
  log(state.autoFrontliner ? "Auto-Frontliner enabled." : "Auto-Frontliner disabled.");
  render();
}

function getLaunchCost() {
  const n = Math.max(0, Math.floor(Number(state.planetIndex) || 0));
  const factor = (n + 1) * (n + 1);
  // Research is gone: launch costs half of the old research + launch Aevon total,
  // and half of the old biomass/mineral payload.
  const oldAevon = 75 * factor;
  const oldResearchTarget = 3 + n;
  let oldResearchAevon = 0;
  for (let r = 0; r < oldResearchTarget; r++) {
    oldResearchAevon += 20 + r * 20 + n * 15;
  }
  return {
    aevon: Math.ceil((oldAevon + oldResearchAevon) / 2),
    biomass: Math.ceil(200000 * factor / 2),
    minerals: Math.ceil(200000 * factor / 2)
  };
}

function launchNewPlanet() {
  if (state.planetIndex >= PLANETS.length - 1) return;
  const cost = getLaunchCost();
  if (getResourceAmount('aevon').lt(D(cost.aevon)) || getResourceAmount('wood').lt(D(cost.biomass)) || getResourceAmount('stone').lt(D(cost.minerals))) return;
  if (!spendResources(cost.biomass, cost.minerals)) return;
  if (!spendResource(state.planetIndex, 'aevon', cost.aevon)) return;
  const nextIndex = state.planetIndex + 1;
  const isNewPlanet = !state.planetStates?.[nextIndex];
  captureCurrentPlanetState();
  if (isNewPlanet) state.planetStates[nextIndex] = createPlanetState(nextIndex);
  state.highestUnlockedPlanet = Math.max(Number(state.highestUnlockedPlanet) || 0, nextIndex);
  arkPlanetIndex = nextIndex;
  renderArkPlanet();
  activatePlanet(nextIndex);
  if (isNewPlanet) log(`${PLANETS[nextIndex]} unlocked.`);
  saveGame();
}

let combatAccum = 0;
let saveAccum = 0;
let gameSpeedMultiplier = 1;

function installLocalSpeedControls() {
  const hostname = window.location.hostname;
  const localOnly = window.location.protocol === 'file:'
    || hostname === 'localhost'
    || hostname === '127.0.0.1'
    || hostname === '::1'
    || hostname === '[::1]';
  if (!localOnly) return;

  const planetTab = document.getElementById('tab-planet');
  if (!planetTab || document.getElementById('localSpeedControls')) return;
  const card = document.createElement('div');
  card.className = 'card local-speed-controls';
  card.id = 'localSpeedControls';
  card.innerHTML = '<div class="card-title"><span>Local Test Speed</span><span class="sub">Only available on this device</span></div><label for="localGameSpeed">Simulation speed</label><select id="localGameSpeed"><option value="1">1× (normal)</option><option value="2">2×</option><option value="5">5×</option><option value="10">10×</option><option value="25">25×</option><option value="50">50×</option><option value="100">100×</option></select>';
  planetTab.appendChild(card);
  document.getElementById('localGameSpeed').addEventListener('change', event => {
    gameSpeedMultiplier = Math.max(1, Number(event.target.value) || 1);
  });
}

function installSceneTapControls() {
  const base = document.getElementById('baseStructure');
  if (base) base.style.cursor = 'pointer';

  for (const [id, resource] of [['nodeWood', 'wood'], ['nodeStone', 'stone']]) {
    const el = document.getElementById(id);
    if (!el || el.dataset.holdBound === '1') continue;
    el.dataset.holdBound = '1';
    el.style.cursor = resource === 'stone' && !state.quarryBuilt ? 'default' : 'pointer';
    el.addEventListener('pointerdown', (event) => {
      if (!canTapMine(resource)) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      addResourceHold(resource, event.pointerId);
      spawnManualMiner(resource);
      // Keep this finger locked to the resource; other fingers remain free.
      if (event.cancelable) event.preventDefault();
      try { el.setPointerCapture?.(event.pointerId); } catch (_) { /* older browser */ }
    });
    const release = (event) => {
      removeResourceHold(resource, event.pointerId);
      try {
        if (el.hasPointerCapture?.(event.pointerId)) el.releasePointerCapture(event.pointerId);
      } catch (_) { /* older browser */ }
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('lostpointercapture', release);
  }
}

function tickBackgroundPlanets(dt) {
  if (!state.planetStates || typeof state.planetStates !== 'object') return;
  for (const [key, planet] of Object.entries(state.planetStates)) {
    const idx = Number(key);
    if (!Number.isInteger(idx) || idx === state.planetIndex) continue;
    simulatePlanetProgress(planet, idx, dt, { offline: true });
  }
  syncLinkedPlanetResources();
}

function tickManualMiners(dt, offline = false) {
  if (!Array.isArray(state.manualMiners) || state.manualMiners.length === 0) return;
  const durations = getManualMinerStepDurations();
  const carry = getManualMinerCarry();
  const base = { x: 50, y: 68 };
  const survivors = [];
  const completed = { wood: 0, stone: 0 };
  for (const m of state.manualMiners) {
    if (!m || typeof m !== 'object') continue;
    if (m.resource === 'stone' && !state.quarryBuilt) { m.resource = 'wood'; }
    m.step = Math.max(0, Math.min(3, Math.floor(Number(m.step) || 0)));
    m.elapsed = (Number(m.elapsed) || 0) + dt;
    let safety = 0;
    let done = false;
    while (safety < 8 && !done) {
      const stepDur = durations[m.step] || 0;
      if (stepDur > 0 && m.elapsed < stepDur) break;
      if (stepDur > 0) m.elapsed -= stepDur;
      else m.elapsed = 0;
      if (m.step === 3) {
        if (m.resource === 'stone' && state.quarryBuilt) addResource('stone', carry);
        else addResource('wood', carry);
        completed[m.resource] += 1;
        done = true; // one trip then disappears
      } else {
        m.step += 1;
      }
      safety++;
      if (!done && (durations[m.step] || 0) > 0) break;
    }
    if (!done) survivors.push(m);
  }
  state.manualMiners = survivors;
  // A held resource keeps a fresh miner walking as soon as the previous trip finishes.
  if (!offline) {
    for (const resource of ['wood', 'stone']) {
      if (completed[resource] > 0 && (isResourceHeld(resource) || humanGathererKeyHeld) && !hasActiveManualMiner(resource)) {
        spawnManualMiner(resource);
      }
    }
  }
}

function tick(dt, options = {}) {
  const offline = Boolean(options.offline);
  const wallDt = Number.isFinite(options.wallDt) ? options.wallDt : dt;
  const emit = offline ? () => {} : log;
  if (baseBoostKeyHeld && !offline) state.baseBoostSeconds = 5;
  if (state.baseBoostSeconds > 0) {
    state.baseBoostSeconds = Math.max(0, (Number(state.baseBoostSeconds) || 0) - dt);
  }
  if (humanGathererKeyHeld && !offline) {
    for (const resource of ['wood', 'stone']) {
      if (!hasActiveManualMiner(resource)) spawnManualMiner(resource);
    }
  }
  tickManualMiners(dt, offline);
  const durations = getStepDurations();
  const carry = getCarryAmount();

  // Update gatherers through 4-step loop
  for (const g of state.gatherers) {
    const tripCarry = D(carry).times(g.upgraded ? 15 : 1);
    g.elapsed += dt;
    let safety = 0;
    while (safety < 8) {
      const stepDur = durations[g.step];
      if (stepDur > 0 && g.elapsed < stepDur) break;
      if (stepDur > 0) g.elapsed -= stepDur;
      else g.elapsed = 0;

      if (g.step === 3) {
        // Step 4 complete: turn in resource
        if (g.resource === "stone" && state.quarryBuilt) {
          addResource('stone', tripCarry);
        } else {
          addResource('wood', tripCarry);
        }
        g.step = 0;
      } else {
        g.step += 1;
      }

      safety++;
      // If next step has non-zero duration, let normal timing apply
      if (durations[g.step] > 0) break;
    }
  }

  // Worker build progress
  if (state.workerBuild.active) {
    state.workerBuild.elapsed += dt;
    if (state.workerBuild.elapsed >= state.workerBuild.duration) {
      state.workerBuild.active = false;
      state.workerBuild.elapsed = 0;
      state.gatherers.push(createGatherer(state.workerBuild.type));
      gainXp(2);
      const readyLabel = state.workerBuild.type === "stone" ? "minerals" : "biomass";
      emit(`Gatherer ready (${readyLabel}).`);
    }
  }

  // Auto-gatherer (starts builds when affordable)
  if (state.autoGatherer && !state.workerBuild.active && canStartWorkerBuild()) {
    startWorkerBuild(true, offline);
  }

  // Front Line build progress
  if (state.frontlinerBuild && state.frontlinerBuild.active) {
    state.frontlinerBuild.elapsed += dt;
    if (state.frontlinerBuild.elapsed >= state.frontlinerBuild.duration) {
      state.frontlinerBuild.active = false;
      state.frontlinerBuild.elapsed = 0;
      const fl = createFrontliner();
      state.frontliners.push(fl);
      syncFightersCount();
      gainXp(5);
      emit("Front Line unit ready.");
    }
  }

  // Auto-frontliner (starts builds when affordable)
  if (state.autoFrontliner && !state.frontlinerBuild.active && canStartFrontlinerBuild()) {
    startFrontlinerBuild(true, offline);
  }

  updateFrontliners(dt);
  updateFrontlineProgress(dt, offline);
  simulateAevonChain(state, dt, state.planetIndex);

  // Simulate non-active planets so they keep producing while you play elsewhere.
  if (!options.skipBackgroundPlanets) {
    tickBackgroundPlanets(dt);
  }

  // Combat tick every 1s
  if (state.fighting && !state.conquered) {
    combatAccum += dt;
    while (combatAccum >= 1 && state.fighting && !state.conquered) {
      combatAccum -= 1;
      const totalAtk = state.fighters * getFighterAtk();
      state.enemyHp -= totalAtk;

      // Enemy counterattacks Front Line
      if (state.frontliners.length > 0) {
        const losses = Math.min(state.frontliners.length, Math.floor((state.enemyDps + Math.random() * 2) / 6));
        if (losses > 0) {
          // remove offscreen/marching_out first (they're in combat)
          for (let i = 0; i < losses; i++) {
            let idx = state.frontliners.findIndex(f => f.phase === 'offscreen' || f.phase === 'march_out');
            if (idx === -1) idx = state.frontliners.length - 1;
            if (idx >= 0) state.frontliners.splice(idx, 1);
          }
          syncFightersCount();
          gainXp(losses * 4);
          emit(`${formatTiered(losses)} Front Line unit(s) lost in skirmish (+XP).`);
        }
      }

      if (state.enemyHp <= 0) {
        state.enemyHp = 0;
        state.conquered = true;
        state.fighting = false;
        state.frontliners.forEach(f => { f.phase = 'march_in'; });
        gainXp(40 * (state.planetIndex + 1));
        emit("Resistance conquered! Establish civilization to begin producing Aevon.");
      }
    }
  } else {
    combatAccum = 0;
  }

  tickPlanetAevonPayout(state, dt, state.planetIndex);

  if (!offline) {
    saveAccum += wallDt;
    if (saveAccum >= 10) {
      saveAccum = 0;
      saveGame();
    }
    render();
  }
}

function formatDuration(totalSeconds) {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(secs / 3600);
  const minutes = Math.floor((secs % 3600) / 60);
  const seconds = secs % 60;
  const parts = [];
  if (hours) parts.push(`${formatTiered(hours)}h`);
  if (minutes) parts.push(`${minutes}m`);
  if (seconds || parts.length === 0) parts.push(`${seconds}s`);
  return parts.join(" ");
}

function signedDelta(label, delta) {
  const value = D(delta).floor();
  if (value.eq(0)) return null;
  const magnitude = value.abs();
  const text = formatTiered(magnitude);
  return `${value.lt(0) ? "-" : "+"}${text} ${label}`;
}

function applyOfflineProgressSeconds(rawSeconds, source = "away") {
  const totalSeconds = Math.floor(rawSeconds);
  if (!Number.isFinite(totalSeconds) || totalSeconds < MIN_OFFLINE_SECONDS) return;

  const seconds = Math.min(totalSeconds, OFFLINE_CAP_SECONDS);
  const before = {
    wood: getResourceAmount('wood'),
    stone: getResourceAmount('stone'),
    xp: state.xp,
    tribute: getResourceAmount('aevon'),
    fighters: state.fighters,
    gatherers: state.gatherers.length,
    conquered: state.conquered
  };

  for (let i = 0; i < seconds; i++) {
    tick(OFFLINE_STEP_SECONDS, { offline: true });
  }

  const parts = [];
  const deltas = [
    signedDelta("Biomass", getResourceAmount('wood').minus(before.wood)),
    signedDelta("Minerals", getResourceAmount('stone').minus(before.stone)),
    signedDelta("XP", state.xp - before.xp),
    signedDelta("Aevon", getResourceAmount('aevon').minus(before.tribute))
  ];
  deltas.forEach(part => {
    if (part) parts.push(part);
  });

  const gatherersGained = state.gatherers.length - before.gatherers;
  if (gatherersGained > 0) parts.push(`+${formatTiered(gatherersGained)} Gatherer(s) ready`);

  const fightersLost = before.fighters - state.fighters;
  if (fightersLost > 0) parts.push(`-${formatTiered(fightersLost)} Front Line lost`);

  if (!before.conquered && state.conquered) parts.push("Planet conquered");

  const awayText = formatDuration(seconds);
  const capText = totalSeconds > seconds
    ? ` (first ${awayText} of ${formatDuration(totalSeconds)} away)`
    : ` (${awayText} away)`;
  const prefix = source === "resumed" ? "While your tab was paused" : "While you were away";

  log(parts.length
    ? `${prefix}${capText}: ${parts.join(", ")}.`
    : `${prefix}${capText}: no major changes.`);
  saveGame();
}

function renderScene(stepDurs) {
  const layer = document.getElementById("workerLayer");
  const stoneNode = document.getElementById("nodeStone");
  if (!layer) return;

  const boostIndicator = document.getElementById('baseBoostIndicator');
  if (boostIndicator) boostIndicator.hidden = !(Number(state.baseBoostSeconds) > 0);

  const woodNodeElement = document.getElementById('nodeWood');
  if (woodNodeElement) {
    const busy = hasActiveManualMiner('wood');
    woodNodeElement.setAttribute('aria-disabled', String(busy));
    woodNodeElement.title = busy ? 'Biomass miner is already on a trip' : 'Tap to send a manual miner • hold to keep gathering';
  }
  if (stoneNode) {
    const busy = hasActiveManualMiner('stone');
    stoneNode.style.cursor = state.quarryBuilt ? 'pointer' : 'default';
    stoneNode.setAttribute('aria-disabled', String(!state.quarryBuilt || busy));
    stoneNode.title = !state.quarryBuilt ? 'Requires Quarry' : busy ? 'Mineral miner is already on a trip' : 'Tap to send a manual miner • hold to keep gathering';
  }

  const buildWrap = document.getElementById("workerBuildWrap");
  const buildBar = document.getElementById("workerBuildBar");
  if (buildWrap && buildBar) {
    const active = state.workerBuild.active;
    buildWrap.classList.toggle("active", active);
    const pct = active ? Math.min(100, (state.workerBuild.elapsed / state.workerBuild.duration) * 100) : 0;
    buildBar.style.width = `${pct}%`;
  }

  const flBuildWrap = document.getElementById("frontlinerBuildWrap");
  const flBuildBar = document.getElementById("frontlinerBuildBar");
  if (flBuildWrap && flBuildBar) {
    const flBuild = state.frontlinerBuild;
    const active = !!(flBuild && flBuild.active);
    flBuildWrap.classList.toggle("active", active);
    const pct = active ? Math.min(100, (flBuild.elapsed / flBuild.duration) * 100) : 0;
    flBuildBar.style.width = `${pct}%`;
  }

  if (stoneNode) {
    stoneNode.classList.toggle("active", state.quarryBuilt);
  }

  const base = { x: 50, y: 68 };
  const woodNode = { x: 18, y: 72 };
  // When quarry is built, gatherers go to the quarry graphic above the minerals.
  const stoneNodePos = state.quarryBuilt ? { x: 82, y: 72 } : { x: 82, y: 82 };

  // Rebuild worker elements only when count changes
  if (layer.childElementCount !== state.gatherers.length) {
    layer.innerHTML = state.gatherers.map((_, i) => `<div class="worker" id="worker-${i}"></div>`).join("");
  }

  state.gatherers.forEach((g, i) => {
    const el = document.getElementById(`worker-${i}`);
    if (!el) return;

    const target = g.resource === "stone" ? stoneNodePos : woodNode;
    const dur = stepDurs[g.step] || 1;
    const p = Math.min(1, Math.max(0, g.elapsed / dur));

    // Spread workers so they don't stack exactly
    const spreadX = ((i % 5) - 2) * 1.6;
    const spreadY = (Math.floor(i / 5) % 4) * 1.8;

    let x = base.x;
    let y = base.y;
    let carrying = false;
    let depositing = false;
    let faceLeft = false;
    let facingBack = false;

    if (g.step === 0) {
      // Walk to node
      x = base.x + (target.x - base.x) * p;
      y = base.y + (target.y - base.y) * p;
      faceLeft = target.x < base.x;
    } else if (g.step === 1) {
      // Gather at node (small bob)
      x = target.x + Math.sin((g.elapsed * 6) + i) * 1.2;
      y = target.y + Math.abs(Math.sin((g.elapsed * 8) + i)) * -1.2;
      faceLeft = target.x < base.x;
    } else if (g.step === 2) {
      // Return to base (moving up/back toward base)
      x = target.x + (base.x - target.x) * p;
      y = target.y + (base.y - target.y) * p;
      carrying = true;
      facingBack = true;
      faceLeft = base.x > target.x;
    } else {
      // Turn in at base
      x = base.x + Math.sin((g.elapsed * 10) + i) * 0.8;
      y = base.y - 2;
      carrying = true;
      depositing = true;
    }

    // The upgraded front image faces left and its rear image faces right.
    // Outbound trips move down toward a node; returns move up toward the base.
    const upgradedMirrored = g.upgraded && target.x > base.x;
    if (g.upgraded) {
      faceLeft = false;
      facingBack = g.step >= 2;
    }
    el.className = `worker ${g.resource}${g.upgraded ? " upgraded-gatherer" : ""}${upgradedMirrored ? " upgraded-mirrored" : ""}${carrying ? " carrying" : ""}${depositing ? " depositing" : ""}${faceLeft ? " face-left" : ""}${facingBack ? " facing-back" : ""}`;
    el.style.left = `${x + spreadX}%`;
    el.style.top = `${y + spreadY}%`;
    const resourceName = g.resource === "stone" ? "minerals" : "biomass";
    el.title = `${g.upgraded ? 'Upgraded Gatherer' : 'Gatherer'} #${formatTiered(i + 1)} (${resourceName}) - ${STEP_NAMES[g.step]}`;
  });

  // Manual miners (tap-spawned, one trip, use front liner graphic)
  const manualLayer = document.getElementById('manualMinerLayer');
  if (manualLayer) {
    const miners = Array.isArray(state.manualMiners) ? state.manualMiners : [];
    if (manualLayer.childElementCount !== miners.length) {
      manualLayer.innerHTML = miners.map((_, i) => `<div class="frontliner manual-miner" id="manual-miner-${i}"></div>`).join('');
    }
    const manualDurs = getManualMinerStepDurations();
    miners.forEach((m, i) => {
      const el = document.getElementById(`manual-miner-${i}`);
      if (!el) return;
      const target = m.resource === 'stone' ? stoneNodePos : woodNode;
      const dur = manualDurs[m.step] || 1;
      const p = Math.min(1, Math.max(0, (Number(m.elapsed) || 0) / dur));
      let x = base.x, y = base.y, facingLeft = false;
      if (m.step === 0) { x = base.x + (target.x - base.x) * p; y = base.y + (target.y - base.y) * p; facingLeft = target.x < base.x; }
      else if (m.step === 1) { x = target.x; y = target.y + Math.abs(Math.sin((m.elapsed || 0) * 8 + i)) * -1.2; facingLeft = target.x < base.x; }
      else if (m.step === 2) { x = target.x + (base.x - target.x) * p; y = target.y + (base.y - target.y) * p; facingLeft = base.x > target.x; }
      else { x = base.x; y = base.y - 2; }
      const variant = m.spriteVariant === 'male' ? ' variant-male' : ' variant-female';
      el.className = `frontliner manual-miner${variant}${facingLeft ? ' walking-left' : ''}`;
      el.style.left = `${x}%`;
      el.style.top = `${y}%`;
      el.style.opacity = '1';
      el.title = `Manual miner (${m.resource === 'stone' ? 'minerals' : 'biomass'})`;
    });
  }

  // Front Line units (graphics capped; the underlying count is unchanged)
  const visibleFrontliners = Math.min(state.frontliners.length, MAX_FRONTLINER_GRAPHICS);
  const flLayer = document.getElementById("frontlinerLayer");
  if (flLayer) {
    if (flLayer.childElementCount !== visibleFrontliners) {
      flLayer.innerHTML = state.frontliners.slice(0, visibleFrontliners).map((_, i) => `<div class="frontliner" id="frontliner-${i}"></div>`).join("");
    }
    state.frontliners.slice(0, visibleFrontliners).forEach((f, i) => {
      const el = document.getElementById(`frontliner-${i}`);
      if (!el) return;
      const marchingOut = f.phase === 'march_out' || f.phase === 'offscreen' || f.phase === 'return_base';
      el.className = `frontliner${f.spriteVariant === 'male' ? ' variant-male' : ' variant-female'}${marchingOut ? ' marching-out' : ''}`;
      el.style.left = `${f.x}%`;
      el.style.top = `${f.y}%`;
      el.style.opacity = (f.phase === 'offscreen' || f.phase === 'frontline' || f.phase === 'home') ? '0' : '1';
      el.title = `Front Line #${formatTiered(i + 1)} (${f.phase.replace('_', ' ')})`;
    });
  }

  const flUnitLayer = document.getElementById("frontlineUnitLayer");
  if (flUnitLayer) {
    if (flUnitLayer.childElementCount !== visibleFrontliners) {
      flUnitLayer.innerHTML = state.frontliners.slice(0, visibleFrontliners).map((_, i) => `<div class="frontliner fl-unit" id="fl-unit-${i}"></div>`).join("");
    }
    state.frontliners.slice(0, visibleFrontliners).forEach((f, i) => {
      const el = document.getElementById(`fl-unit-${i}`);
      if (!el) return;
      const onFrontLine = f.phase === 'frontline';
      const facingLeft = onFrontLine && f.fldir < 0;
      el.className = `frontliner fl-unit${f.spriteVariant === 'male' ? ' variant-male' : ' variant-female'}${facingLeft ? ' walking-left' : ''}`;
      el.style.left = `${onFrontLine ? f.flx : -20}%`;
      el.style.top = `${onFrontLine ? f.fly : 92}%`;
      el.style.opacity = onFrontLine ? '1' : '0';
      el.title = `Front Line #${formatTiered(i + 1)} (${f.phase.replace('_', ' ')})`;
    });
  }
}

function render() {
  const pName = PLANETS[state.planetIndex] || `Deep Sector ${state.planetIndex + 1}`;
  renderSolarSystem();
  document.getElementById("planetName").textContent = pName;
  const frontlinerTotal = Array.isArray(state.frontliners)
    ? state.frontliners.length
    : (Number(state.fighters) || 0);
  document.getElementById("baseSummary").textContent =
    `• Bases: ${formatTiered(state.bases)} | Gatherers: ${formatTiered(state.gatherers.length)}/${formatTiered(maxGatherers())} | Front Liners: ${formatTiered(frontlinerTotal)}`;

  const badge = document.getElementById("statusBadge");
  const established = !!(state.frontline && state.frontline.established);
  if (state.conquered || established) {
    badge.textContent = established ? "Established" : "Conquered";
    badge.className = "badge conquered";
  } else {
    badge.textContent = "Contested";
    badge.className = "badge";
  }

  const woodBreakdown = getLinkedResourceBreakdown(state.planetIndex, 'wood');
  const stoneBreakdown = getLinkedResourceBreakdown(state.planetIndex, 'stone');
  document.getElementById("woodVal").textContent = formatDec(woodBreakdown.total);
  document.getElementById("stoneVal").textContent = formatDec(stoneBreakdown.total);
  const woodSub = document.getElementById("woodBreakdown");
  if (woodSub) woodSub.textContent = `(local: ${formatDec(woodBreakdown.local)} + Linked planets: ${formatDec(woodBreakdown.linked)})`;
  const stoneSub = document.getElementById("stoneBreakdown");
  if (stoneSub) stoneSub.textContent = `(local: ${formatDec(stoneBreakdown.local)} + Linked planets: ${formatDec(stoneBreakdown.linked)})`;
  document.getElementById("xpVal").textContent = formatTiered(state.xp);
  const aevonBreakdown = getLinkedResourceBreakdown(state.planetIndex, 'aevon');
  document.getElementById("tributeVal").textContent = formatAevon(aevonBreakdown.total);
  const aevonSub = document.getElementById('aevonBreakdown');
  if (aevonSub) {
    aevonSub.hidden = !state.linkGateBuilt;
    aevonSub.textContent = `(local: ${formatAevon(aevonBreakdown.local)} + Linked planets: ${formatAevon(aevonBreakdown.linked)})`;
  }
  const prosperityBox = document.getElementById('prosperityResBox');
  if (prosperityBox) {
    const showAevon = aevonBreakdown.total.gt(0) || !!state.frontline?.established;
    prosperityBox.hidden = !showAevon;
  }

  const stepDurs = getStepDurations();
  const durs = stepDurs.map(d => formatTiered(d, 1) + "s");
  const baseCarry = getCarryAmount();
  const woodPerTrip = baseCarry * getResourceGainMultiplier('wood');
  const stonePerTrip = baseCarry * getResourceGainMultiplier('stone');
  document.getElementById("cycleInfo").textContent = `Loop: ${durs.join(" / ")} (+${formatTiered(woodPerTrip, 1)} biomass / +${formatTiered(stonePerTrip, 1)} minerals per trip)`;

  const canBuildWorker = canStartWorkerBuild();
  const buildBtn = document.getElementById("buyGathererBtn");
  buildBtn.disabled = !canBuildWorker;
  const buildText = document.getElementById("gathererCostText");
  if (state.gatherers.length >= maxGatherers()) {
    buildText.textContent = "Base capacity full (build a Base)";
  } else if (state.workerBuild.active) {
    const secs = Math.max(0, Math.ceil(state.workerBuild.duration - state.workerBuild.elapsed));
    buildText.textContent = `Building... ${formatTiered(secs)}s • ${formatPrice(state.gathererCost)} Biomass next`;
  } else {
    buildText.textContent = `${formatPrice(state.gathererCost)} Biomass • ${formatTiered(getWorkerBuildDuration(), 2)}s build • Cap ${formatTiered(maxGatherers())}`;
  }

  const autoToggleBtn = document.getElementById("toggleAutoGathererBtn");
  autoToggleBtn.disabled = !state.autoGathererOwned;
  autoToggleBtn.firstChild.textContent = state.autoGatherer ? "Auto: ON" : "Auto: OFF";
  document.getElementById("autoGathererToggleText").textContent = state.autoGathererOwned
    ? "Auto-builds gatherers when affordable"
    : "Unlock after Create Atmosphere on this planet";

  document.getElementById("buyBaseBtn").disabled = getResourceAmount('wood').lt(D(state.baseCost));
  document.getElementById("baseCostText").textContent = `${formatPrice(state.baseCost)} Biomass (+10 cap)`;

  const speedCost = getWorkerBuildSpeedCost();
  const speedBtn = document.getElementById("workerSpeedBtn");
  if (speedBtn) {
    const maxed = (state.workerBuildSpeedLevel || 0) >= 8;
    speedBtn.disabled = maxed || getResourceAmount('wood').lt(D(speedCost.wood)) || getResourceAmount('stone').lt(D(speedCost.stone));
    speedBtn.firstChild.textContent = maxed ? "Assembly Line (MAX)" : "Assembly Line";
    document.getElementById("workerSpeedCost").textContent = maxed
      ? `Maxed • Worker build time ${formatTiered(getWorkerBuildDuration(), 2)}s`
      : `${formatPrice(speedCost.wood)} Biomass + ${formatPrice(speedCost.stone)} Minerals • -15% build time (Lv ${formatTiered(state.workerBuildSpeedLevel || 0)}, now ${formatTiered(getWorkerBuildDuration(), 2)}s)`;
  }

  const flSpeedCost = getFrontlinerBuildSpeedCost();
  const flSpeedBtn = document.getElementById("frontlinerSpeedBtn");
  if (flSpeedBtn) {
    const maxed = (state.frontlinerBuildSpeedLevel || 0) >= 8;
    flSpeedBtn.disabled = maxed || getResourceAmount('wood').lt(D(flSpeedCost.wood)) || getResourceAmount('stone').lt(D(flSpeedCost.stone));
    flSpeedBtn.firstChild.textContent = maxed ? "Front Line Drills (MAX)" : "Front Line Drills";
    document.getElementById("frontlinerSpeedCost").textContent = maxed
      ? `Maxed • Front line build time ${formatTiered(getFrontlinerBuildDuration(), 2)}s`
      : `${formatPrice(flSpeedCost.wood)} Biomass + ${formatPrice(flSpeedCost.stone)} Minerals • -15% build time (Lv ${formatTiered(state.frontlinerBuildSpeedLevel || 0)}, now ${formatTiered(getFrontlinerBuildDuration(), 2)}s)`;
  }

  const manualCarryCost = getManualMinerCarryUpgradeCost();
  const manualCarryBtn = document.getElementById('manualCarryBtn');
  if (manualCarryBtn) {
    manualCarryBtn.disabled = getResourceAmount('wood').lt(D(manualCarryCost.wood)) || getResourceAmount('stone').lt(D(manualCarryCost.stone));
    manualCarryBtn.innerHTML = `Manual Miner Pouches<span class="btn-cost" id="manualCarryCost">${formatPrice(manualCarryCost.wood)} Biomass + ${formatPrice(manualCarryCost.stone)} Minerals • +1 base carry (now ${formatTiered(getManualMinerCarry(), 2)})</span>`;
  }
  const humanCost = getHumanCarryCost();
  const humanBtn = document.getElementById('humanCarryBtn');
  if (humanBtn) {
    humanBtn.disabled = getResourceAmount('wood').lt(humanCost.wood) || getResourceAmount('stone').lt(humanCost.stone);
    humanBtn.innerHTML = `Human Carry Training<span class="btn-cost">${formatPrice(humanCost.wood)} Biomass + ${formatPrice(humanCost.stone)} Minerals • ×1.25 carry (Lv ${formatTiered(getHumanCarryLevel())})</span>`;
  }

  const cannotQuarryYet = !state.quarryBuilt && !hasActiveGatherer();
  document.getElementById("buildQuarryBtn").disabled = state.quarryBuilt || cannotQuarryYet || getResourceAmount('wood').lt(D(state.quarryCost));
  document.getElementById("quarryCostText").textContent = state.quarryBuilt
    ? "Operational"
    : cannotQuarryYet
      ? "Requires at least 1 Gatherer"
      : `${formatPrice(state.quarryCost)} Biomass (Unlocks Minerals & Front Line)`;

  const stoneCount = getStoneGathererCount();
  const woodCount = state.gatherers.length - stoneCount;

  const assignSlider = document.getElementById("stoneAssignSlider");
  assignSlider.max = String(state.gatherers.length);
  assignSlider.value = String(stoneCount);
  assignSlider.disabled = !state.quarryBuilt || state.gatherers.length === 0;
  document.getElementById("assignSummary").textContent = !state.quarryBuilt
    ? "Build a Quarry to assign Mineral workers"
    : state.gatherers.length === 0
      ? "No workers yet"
      : `Biomass ${formatTiered(woodCount)} • Minerals ${formatTiered(stoneCount)}`;

  // Planet scene: animate workers
  renderScene(stepDurs);

  // Combat / Front Line status UI
  document.getElementById("fighterCount").textContent = formatTiered(state.fighters);
  document.getElementById("fighterAtk").textContent = formatTiered(getFighterAtk());
  const enemyHpText = document.getElementById("enemyHpText");
  if (enemyHpText) {
    enemyHpText.textContent = state.conquered ? "DEFEATED" : `${formatTiered(Math.max(0, Math.ceil(state.enemyHp)))} / ${formatTiered(state.enemyMaxHp)}`;
  }
  const enemyBar = document.getElementById("enemyBar");
  if (enemyBar) {
    enemyBar.style.width = `${Math.max(0, (state.enemyHp / state.enemyMaxHp) * 100)}%`;
  }

  const fighterCost = getFighterCost();
  const canBuildFrontliner = canStartFrontlinerBuild();
  const buildFighterBtn = document.getElementById("buildFighterBtn");
  buildFighterBtn.disabled = !canBuildFrontliner;
  if (state.frontlinerBuild && state.frontlinerBuild.active) {
    const secs = Math.max(0, Math.ceil(state.frontlinerBuild.duration - state.frontlinerBuild.elapsed));
    document.getElementById("fighterCostText").textContent = `Training... ${formatTiered(secs)}s • ${formatPrice(fighterCost)} Minerals next`;
  } else {
    document.getElementById("fighterCostText").textContent = `${formatPrice(fighterCost)} Minerals • ${formatTiered(getFrontlinerBuildDuration(), 2)}s build`;
  }
  const frontlinerTrainStatus = document.getElementById("frontlinerTrainStatus");
  if (frontlinerTrainStatus) {
    const build = state.frontlinerBuild;
    frontlinerTrainStatus.textContent = build && build.active
      ? `Training • ${formatDuration(Math.max(0, (Number(build.duration) || 0) - (Number(build.elapsed) || 0)))}`
      : `${formatTiered(frontlinerTotal)} ready`;
  }

  const autoFrontlinerToggleBtn = document.getElementById("toggleAutoFrontlinerBtn");
  if (autoFrontlinerToggleBtn) {
    autoFrontlinerToggleBtn.disabled = !state.autoFrontlinerOwned;
    autoFrontlinerToggleBtn.firstChild.textContent = state.autoFrontliner ? "Auto: ON" : "Auto: OFF";
    document.getElementById("autoFrontlinerToggleText").textContent = state.autoFrontlinerOwned
      ? "Auto-builds front line units when affordable"
      : "Unlock after Create Water on this planet";
  }

  const combatBtn = document.getElementById("toggleCombatBtn");
  if (combatBtn) {
    combatBtn.disabled = !state.quarryBuilt || state.conquered;
    combatBtn.firstChild.textContent = state.conquered
      ? "Planet Conquered"
      : (state.fighting ? "Engage Resistance: ON" : "Engage Resistance: OFF");
  }

  // Aevon status
  const tributeBar = document.getElementById("tributeBar");
  if (tributeBar) {
    const tribPct = state.frontline?.established
      ? Math.min(100, ((Number(state.prosperityProductionTimer) || 0) / 600) * 100)
      : 0;
    tributeBar.style.width = `${tribPct}%`;
  }
  const tributeTimerText = document.getElementById("tributeTimerText");
  if (tributeTimerText) {
    const chainRate = getAevonChainRate();
    tributeTimerText.textContent = state.frontline?.established
      ? `1 Aevon every 10 minutes before production upgrades • Chain ${formatTiered(chainRate, 1)} Aevon/s. Next local payout in ${formatDuration((600 - (Number(state.prosperityProductionTimer) || 0)) / (1 + getProsperityUpgradeLevel('production') * 0.1))}.`
      : "Establish a planet to begin earning Aevon every 10 minutes.";
  }

  const chainCard = document.getElementById('aevonChainCard');
  if (chainCard) chainCard.hidden = !state.frontline?.established;
  AEVON_CHAIN_TIERS.forEach((tier, i) => {
    const levelEl = document.getElementById(`aevonChainLevel${i}`);
    const button = document.getElementById(`aevonChainBtn${i}`);
    const costEl = document.getElementById(`aevonChainCost${i}`);
    if (!levelEl || !button || !costEl) return;
    const level = getAevonChainLevel(i);
    const cost = getAevonChainCost(i);
    const locked = i > 0 && getAevonChainLevel(i - 1) <= 0;
    levelEl.textContent = formatTiered(level);
    const milestone = document.getElementById(`aevonChainMilestone${i}`);
    if (milestone) {
      const purchases = getAevonChainPurchasedLevel(i);
      milestone.textContent = `Output ×${formatTiered(getAevonChainMilestone(i), 2)} • ${purchases % 5}/5 purchases to next bonus`;
    }
    button.disabled = !canBuyAevonChainTier(i);
    button.innerHTML = `${locked ? 'Locked' : level > 0 ? 'Expand' : 'Build'}<span class="btn-cost" id="aevonChainCost${i}">${formatPrice(cost.aevon)} Aevon + ${formatPrice(cost.biomass)} Biomass + ${formatPrice(cost.minerals)} Minerals</span>`;
    button.title = locked
      ? `Build a ${AEVON_CHAIN_TIERS[i - 1].name} first`
      : `${tier.output} Cost: ${formatPrice(cost.aevon)} Aevon + ${formatPrice(cost.biomass)} Biomass + ${formatPrice(cost.minerals)} Minerals`;
  });

  const upgradesCard = document.getElementById('prosperityUpgradesCard');
  if (upgradesCard) upgradesCard.hidden = !state.frontline?.established;
  const upgradedGathererBtn = document.getElementById('upgradedGathererBtn');
  if (upgradedGathererBtn) {
    upgradedGathererBtn.disabled = !state.frontline?.established || getNormalGathererCount() < 10
      || getResourceAmount('aevon').lt(10);
    upgradedGathererBtn.innerHTML = `Convert<span class="btn-cost">10 normal gatherers (${formatTiered(getNormalGathererCount())} available) + 10 Aevon</span>`;
  }
  const upgradeAvailability = document.getElementById('prosperityUpgradeAvailability');
  if (upgradeAvailability) {
    const linked = getLinkedPlanetIds().length;
    upgradeAvailability.textContent = state.frontline?.established
      ? `Deployed Front Liners: ${formatTiered(getDeployedFrontlinerCount())} • Linked planets: ${formatTiered(linked)}`
      : 'Establish this planet to unlock';
  }
  [
    ['production', 'productionUpgradeLevel', 'productionUpgradeBtn'],
    ['gathererInflation', 'gathererInflationUpgradeLevel', 'gathererInflationUpgradeBtn'],
    ['frontlinerInflation', 'frontlinerInflationUpgradeLevel', 'frontlinerInflationUpgradeBtn'],
    ['biomassAccel', 'biomassAccelUpgradeLevel', 'biomassAccelUpgradeBtn'],
    ['mineralAccel', 'mineralAccelUpgradeLevel', 'mineralAccelUpgradeBtn']
  ].forEach(([key, levelId, buttonId]) => {
    const level = getProsperityUpgradeLevel(key);
    const cost = getProsperityUpgradeCost(key);
    const levelEl = document.getElementById(levelId);
    const button = document.getElementById(buttonId);
    if (!levelEl || !button) return;
    levelEl.textContent = formatTiered(level);
    if (cost.aevon !== undefined) {
      button.disabled = !state.frontline?.established || getResourceAmount('aevon').lt(D(cost.aevon));
      button.innerHTML = `Upgrade<span class="btn-cost">${formatPrice(cost.aevon)} Aevon</span>`;
    } else {
      button.disabled = !state.frontline?.established
        || getDeployedFrontlinerCount() < cost.frontliners
        || getResourceAmount('wood').lt(D(cost.biomass))
        || getResourceAmount('stone').lt(D(cost.minerals));
      button.innerHTML = `Upgrade<span class="btn-cost">${formatPrice(cost.biomass)} Biomass + ${formatPrice(cost.minerals)} Minerals • ${formatTiered(cost.frontliners)} deployed Front Liners</span>`;
    }
  });

  const linkGateBtn = document.getElementById('buildLinkGateBtn');
  const linkGateStatus = document.getElementById('linkGateStatus');
  if (linkGateBtn) {
    const cost = getLinkGateCost();
    const linkedCount = getLinkedPlanetIds().length;
    if (state.linkGateBuilt) {
      linkGateBtn.disabled = true;
      linkGateBtn.innerHTML = `Built<span class="btn-cost">Sharing resources with ${formatTiered(Math.max(0, linkedCount - 1))} linked planet(s)</span>`;
      if (linkGateStatus) linkGateStatus.textContent = '(Online)';
    } else {
      linkGateBtn.disabled = !canBuildLinkGate();
      linkGateBtn.innerHTML = `Build Link Gate<span class="btn-cost">${formatPrice(cost.biomass)} Biomass + ${formatPrice(cost.minerals)} Minerals • ${formatPrice(cost.aevon)} Aevon • ${formatTiered(cost.frontliners)} deployed Front Liners</span>`;
      if (linkGateStatus) linkGateStatus.textContent = '(Not built)';
    }
  }
  const shareLabel = document.getElementById('linkShareRateLabel');
  const shareStatus = document.getElementById('linkShareUpgradeStatus');
  const shareBtn = document.getElementById('upgradeLinkShareBtn');
  const shareCost = getLinkShareUpgradeCost();
  if (shareLabel) shareLabel.textContent = `${Math.round(getLinkShareRate() * 100)}%`;
  if (shareStatus) {
    shareStatus.textContent = !state.linkGateBuilt
      ? 'Build a Link Gate to upgrade access.'
      : shareCost
        ? `Next tier: ${Math.round(shareCost.rate * 100)}% • ${formatPrice(shareCost.biomass)} Biomass + ${formatPrice(shareCost.minerals)} Minerals`
        : 'Access fully upgraded.';
  }
  if (shareBtn) {
    shareBtn.disabled = !canUpgradeLinkShareRate();
    shareBtn.textContent = shareCost ? 'Widen Access' : 'Access Maxed';
  }

  // Skills
  const logCost = 20 + state.skills.logistics * 15;
  const indCost = 25 + state.skills.industry * 15;
  const comCost = 25 + state.skills.combat * 15;

  document.getElementById("lvlLog").textContent = formatTiered(state.skills.logistics);
  document.getElementById("lvlInd").textContent = formatTiered(state.skills.industry);
  document.getElementById("lvlCom").textContent = formatTiered(state.skills.combat);

  document.getElementById("skillLogBtn").textContent = `Upgrade (${formatTiered(logCost)} XP)`;
  document.getElementById("skillLogBtn").disabled = state.xp < logCost;

  document.getElementById("skillIndBtn").textContent = `Upgrade (${formatTiered(indCost)} XP)`;
  document.getElementById("skillIndBtn").disabled = state.xp < indCost;

  document.getElementById("skillComBtn").textContent = `Upgrade (${formatTiered(comCost)} XP)`;
  document.getElementById("skillComBtn").disabled = state.xp < comCost;

  // Aevon & launch
  const autoBtn = document.getElementById("autoGathererBtn");
  autoBtn.disabled = state.autoGathererOwned || state.frontline.stage < 1 || getResourceAmount('wood').lt(50000) || getResourceAmount('stone').lt(50000);
  document.getElementById("autoGathererCost").textContent = state.autoGathererOwned
    ? "Unlocked on this planet — toggle on Planet tab"
    : state.frontline.stage < 1
      ? "Unlocks after Create Atmosphere • 50K Biomass + 50K Minerals"
      : "50K Biomass + 50K Minerals (Auto-builds gatherers on this planet)";

  const autoFrontlinerBtn = document.getElementById("autoFrontlinerBtn");
  if (autoFrontlinerBtn) {
    autoFrontlinerBtn.disabled = state.autoFrontlinerOwned || state.frontline.stage < 2 || getResourceAmount('wood').lt(100000) || getResourceAmount('stone').lt(100000);
    document.getElementById("autoFrontlinerCost").textContent = state.autoFrontlinerOwned
      ? "Unlocked on this planet — toggle on Front Line tab"
      : state.frontline.stage < 2
        ? "Unlocks after Create Water • 100K Biomass + 100K Minerals"
        : "100K Biomass + 100K Minerals (Auto-builds Front Liners on this planet)";
  }

  const pBtn = document.getElementById("prestigeBtn");
  const hasNextPlanet = state.planetIndex < PLANETS.length - 1;
  const launchCost = getLaunchCost();
  pBtn.disabled = !hasNextPlanet
    || getResourceAmount('aevon').lt(D(launchCost.aevon))
    || getResourceAmount('wood').lt(D(launchCost.biomass))
    || getResourceAmount('stone').lt(D(launchCost.minerals));
  document.getElementById("prestigeHint").textContent = hasNextPlanet
    ? `${formatPrice(launchCost.aevon)} Aevon + ${formatPrice(launchCost.biomass)} Biomass + ${formatPrice(launchCost.minerals)} Minerals`
    : "All nine planets are unlocked";

  // Front Line terraforming tab
  const fl = state.frontline || { stage: 0, progress: 0, established: false, deployed: false, checkpoint: 0 };
  const stageDef = getFrontlineStageDef();
  const securedCheckpoints = getFrontlineCheckpointCount(fl);
  const stageImage = document.getElementById("frontlineStageImage");
  if (stageImage) {
    const desired = stageDef.image;
    if (stageImage.getAttribute("src") !== desired) stageImage.setAttribute("src", desired);
    stageImage.alt = stageDef.label;
  }
  const stageText = document.getElementById("frontlineStageText");
  if (stageText) {
    stageText.textContent = fl.established
      ? "Civilization established"
      : `Stage: ${stageDef.label} • Checkpoints ${securedCheckpoints}/3`;
  }
  renderFrontlineCheckpointControls(fl);
  const flBar = document.getElementById("frontlineProgressBar");
  const flText = document.getElementById("frontlineProgressText");
  const flCount = Array.isArray(state.frontliners) ? state.frontliners.length : (state.fighters || 0);
  if (flBar && flText) {
    if (fl.established) {
      flBar.style.width = "100%";
      flText.textContent = "Civilization established. Build the Aevon Production Chain below to scale output.";
    } else if (fl.stage >= 3) {
      flBar.style.width = "100%";
      flText.textContent = `Life seeded. Secure all 3 checkpoints (${securedCheckpoints}/3) and gather 50 Front Liners (${formatTiered(flCount)}/50) to establish.`;
    } else {
      const target = Math.max(1, Number(stageDef.target) || 1);
      const limit = getFrontlineProgressLimit(fl);
      const shownTarget = Math.max(1, Math.min(target, limit));
      const progress = Math.max(0, Number(fl.progress) || 0);
      const pct = Math.max(0, Math.min(100, (progress / shownTarget) * 100));
      flBar.style.width = `${pct}%`;
      const rate = fl.deployed ? getFrontlineRate() : 0;
      const remain = Math.max(0, shownTarget - progress);
      const eta = rate > 0 ? ` • ~${formatTiered(Math.ceil(remain / rate))}s` : "";
      let gate = ` • Checkpoints ${securedCheckpoints}/3 secured`;
      if (securedCheckpoints < 2 && progress >= shownTarget - 0.001) gate = ` • Checkpoint ${securedCheckpoints + 1} ready`;
      else if (securedCheckpoints === 2 && progress >= target - 0.001) gate = " • Final checkpoint ready";
      if (!fl.deployed) flText.textContent = `Deploy Front Liners to work on ${stageDef.label.toLowerCase()}. (${formatTiered(flCount)} available)`;
      else if (flCount <= 0) flText.textContent = `No Front Liners available. Build Front Liners to ${stageDef.label.toLowerCase()}.`;
      else flText.textContent = `${stageDef.label}: ${formatTiered(progress)}/${formatTiered(shownTarget)} (${formatTiered(flCount)} Front Liners deployed${eta})${gate}`;
    }
  }
  const deployBtn = document.getElementById("frontlineDeployBtn");
  if (deployBtn) {
    deployBtn.disabled = !!fl.established;
    deployBtn.firstChild.textContent = fl.deployed ? "Deploy Front Liners: ON" : "Deploy Front Liners: OFF";
    document.getElementById("frontlineDeployCost").textContent = fl.established
      ? "Terraforming complete"
      : (fl.deployed ? "Front Liners are terraforming (faster with more units)" : "Assign Front Liners to terraform this planet");
  }
  const establishBtn = document.getElementById("frontlineEstablishBtn");
  if (establishBtn) {
    const canEstablish = !fl.established && fl.stage === 3 && flCount >= 50 && securedCheckpoints >= 3;
    establishBtn.disabled = !canEstablish;
    establishBtn.firstChild.textContent = fl.established ? "Established" : "Establish";
    document.getElementById("frontlineEstablishCost").textContent = fl.established
      ? "Civilization is established"
      : `Requires 50 Front Liners and 3 checkpoints (${formatTiered(flCount)}/50 • ${securedCheckpoints}/3)`;
  }

  // Ark upgrades (persistent, paid with Echoes)
  Object.entries(ARK_UPGRADE_DEFS).forEach(([key, def]) => {
    const button = document.getElementById(`arkUpgradeBtn_${key}`);
    const costEl = document.getElementById(`arkUpgradeCost_${key}`);
    if (!button || !costEl) return;
    const level = getArkUpgradeLevel(key);
    const cost = getArkUpgradeCost(key);
    button.disabled = cost === null || decMax0(state.echoes).lt(cost);
    button.firstChild.textContent = cost === null ? `${def.name} (MAX)` : `${def.name} (Lv ${formatTiered(level)}/${formatTiered(def.max)})`;
    costEl.textContent = cost === null
      ? `Maxed • ${def.effect}`
      : `${formatAevon(cost)} Echoes • ${def.effect}`;
  });

  // Tier 6 / Tier 7 prestige status
  const echoesDisplay = document.getElementById("echoesDisplay");
  if (echoesDisplay) {
    echoesDisplay.textContent = `Echoes: ${formatAevon(state.echoes)} • Bound Echoes: ×${formatTiered(getGlobalEchoMultiplier(), 2)} • Conduit: ×${formatTiered(getAevonConduitMultiplier(), 2)} • Solar: ×${formatTiered(getSolarReversionAevonMultiplier(), 2)}`;
  }
  const commitSelect = document.getElementById("revertCommitSelect");
  if (commitSelect) commitSelect.value = state.revertCommitment;

  const totalBoundEchoes = PLANETS.reduce((sum, _, i) => sum + getPlanetBoundEchoes(i), 0);
  const tier6Summary = document.getElementById("tier6EchoSummary");
  if (tier6Summary) {
    tier6Summary.textContent = `${formatAevon(totalBoundEchoes)} Bound Echoes • This planet ×${formatTiered(localEchoMult(getPlanetBoundEchoes(arkPlanetIndex)), 2)} • Empire ×${formatTiered(getGlobalEchoMultiplier(), 2)}`;
  }

  const revertBtn = document.getElementById("revertPlanetBtn");
  if (revertBtn) {
    const target = arkPlanetIndex;
    const base = getRevertBaseCost(target);
    const spend = getRevertAevonSpend(target);
    const payout = getRevertPayout(target, spend);
    const planet = getPlanetStateRef(target);
    const established = !!planet?.frontline?.established;
    revertBtn.disabled = !established || !canRevertPlanet(target);
    revertBtn.firstChild.textContent = `Revert ${PLANETS[target] || `Planet ${target + 1}`}`;
    const costEl = document.getElementById("revertPlanetCost");
    if (costEl) costEl.textContent = established
      ? `${formatAevon(spend)} local Aevon + ${formatAevon(base.biomass)} Biomass + ${formatAevon(base.minerals)} Minerals`
      : 'Establish this planet first';
    const payoutEl = document.getElementById("revertPlanetPayout");
    if (payoutEl) payoutEl.textContent = established
      ? `Payout: +${formatAevon(payout)} Bound Echo on ${PLANETS[target] || `Planet ${target + 1}`} and +${formatAevon(payout)} Echoes. Current local: ${formatAevon(getPlanetBoundEchoes(target))}.`
      : '';
  }

  const reversionBtn = document.getElementById("solarReversionBtn");
  if (reversionBtn) {
    const unlocked = canSolarReversion();
    const wiped = totalBoundEchoes;
    reversionBtn.disabled = !unlocked;
    const summary = document.getElementById("solarReversionSummary");
    if (summary) {
      const progress = state.earthSaved
        ? `${formatTiered(state.solarReversions)} Solar Reversions • Earth saved`
        : `${formatTiered(state.solarReversions)}/${formatTiered(SOLAR_REVERSIONS_TO_SAVE_EARTH)} Solar Reversions`;
      summary.textContent = `${progress} • ${formatAevon(state.wipedEchoes)} Bound Echoes wiped • +${formatTiered(Math.round(state.wipedEchoes * SOLAR_REVERSION_AEVON_PER_WIPED * 100))}% permanent global Aevon • Tier 6 cost ×${formatTiered(Math.max(0.01, Math.pow(SOLAR_REVERSION_COST_COMPRESSION, state.solarReversions)), 2)}`;
    }
    const hint = document.getElementById("solarReversionHint");
    if (hint) hint.textContent = unlocked
      ? `Wipe all 9 planets and ${formatAevon(wiped)} Bound Echoes for +${formatTiered(Math.round(wiped * SOLAR_REVERSION_AEVON_PER_WIPED * 100))}% permanent global Aevon`
      : `Revert all 9 planets at least once to unlock (${PLANETS.filter((_, i) => getPlanetBoundEchoes(i) > 0).length}/9)`;
  }

  const banner = document.getElementById("earthSavedBanner");
  if (banner) banner.hidden = !state.earthSaved;
}

const loadedExistingSave = loadGame();
state.planetIndex = Math.max(0, Math.min(PLANETS.length - 1, Math.floor(Number(state.planetIndex) || 0)));
state.highestUnlockedPlanet = Math.max(
  0,
  Math.min(PLANETS.length - 1, Math.max(Number(state.highestUnlockedPlanet) || 0, Number(state.planetIndex) || 0))
);
state.planetStates = state.planetStates && typeof state.planetStates === 'object' ? state.planetStates : {};
normalizePlanetSkills(state);
normalizeAevonChain(state);
normalizeAllFrontlineCheckpoints(state);
normalizeLinkState(state);
normalizeResourceState(state);
normalizeBoundEchoState(state);
syncLinkedPlanetResources();
// The top-level state is authoritative for the active planet. An imported save can
// contain a stale planetStates snapshot, so refresh that snapshot from the imported
// values instead of overwriting the import with old planet-local data.
captureCurrentPlanetState();
arkPlanetIndex = state.planetIndex;
if (!loadedExistingSave) {
  // Start with Ark landing crew (if upgraded) and enough biomass to build workers.
  const startingWorkers = getArkStartingWorkers();
  state.gatherers = Array.from({ length: startingWorkers }, () => createGatherer("wood"));
  const workerText = startingWorkers === 1 ? "1 Gatherer" : `${startingWorkers} Gatherers`;
  log(`Landed on Planet I with 1 Base and ${workerText} (biomass for 3).`);
} else {
  if (!Array.isArray(state.frontliners)) state.frontliners = [];
  syncFightersCount();
  log("Progress restored from local save.");
  applyOfflineProgressSeconds((Date.now() - getLastSavedAt()) / 1000, "away");
}
if (sessionStorage.getItem('symbiark.importNotice') === '1') {
  sessionStorage.removeItem('symbiark.importNotice');
  log('Save imported successfully.');
}
captureCurrentPlanetState();
installAevonChainUI();
installArkUpgradeUI();
render();
renderArkPlanet();
installLocalSpeedControls();
installSwipeTabNavigation();
installUpgradeHoldControls();
installSceneTapControls();
saveGame();

let lastTime = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.max(0, (now - lastTime) / 1000);
  lastTime = now;

  // If the browser pauses timers for a long time, run the same offline catch-up path.
  if (dt >= MIN_OFFLINE_SECONDS) {
    applyOfflineProgressSeconds(dt, "resumed");
  } else {
    tick(dt * gameSpeedMultiplier, { wallDt: dt });
  }
}, 100);
