const SAVE_VERSION = 16;
const IS_DEV = window.SYMBIARK_ENV === "dev";
const SAVE_KEY = IS_DEV ? "symbiark.save.dev.v16" : "symbiark.save.v16";
const LEGACY_SAVE_KEYS = IS_DEV ? ["symbiark.save.dev.v1", "symbiark.save.dev.v2", "symbiark.save.dev.v3", "symbiark.save.dev.v4", "symbiark.save.dev.v5", "symbiark.save.dev.v6", "symbiark.save.dev.v7", "symbiark.save.dev.v8", "symbiark.save.dev.v9", "symbiark.save.dev.v10", "symbiark.save.dev.v11", "symbiark.save.dev.v12", "symbiark.save.dev.v13", "symbiark.save.dev.v14", "symbiark.save.dev.v15"] : ["symbiark.save.v1", "symbiark.save.v2", "symbiark.save.v3", "symbiark.save.v4", "symbiark.save.v5", "symbiark.save.v6", "symbiark.save.v7", "symbiark.save.v8", "symbiark.save.v9", "symbiark.save.v10", "symbiark.save.v11", "symbiark.save.v12", "symbiark.save.v13", "symbiark.save.v14", "symbiark.save.v15"];

let lastSavedAt = 0;
let suppressSaves = false;

function getDefaultState() {
  const defaults = window.SYMBIARK_DEFAULT_STATE;
  return JSON.parse(JSON.stringify(defaults));
}

function decOrZero(value) {
  try {
    const d = new Decimal(value);
    return d.lt(0) ? new Decimal(0) : d;
  } catch (err) {
    return new Decimal(0);
  }
}

function normalizeSaveResources(saveState) {
  if (!saveState || typeof saveState !== "object") return;
  ["wood", "stone", "tribute"].forEach(key => {
    saveState[key] = decOrZero(saveState[key]);
  });
  if (!saveState.planetStates || typeof saveState.planetStates !== "object") return;
  Object.values(saveState.planetStates).forEach(planet => {
    if (!planet || typeof planet !== "object") return;
    ["wood", "stone", "tribute"].forEach(key => { planet[key] = decOrZero(planet[key]); });
  });
}

function normalizeSaveLinkShareRate(value) {
  if (value === null || value === undefined || value === "") return 0.10;
  const raw = Number(value);
  if (!Number.isFinite(raw)) return 0.10;
  if (raw <= 0) return 0;
  if (raw <= 1) return Math.max(0, Math.min(1, raw));
  return Math.max(0, Math.min(1, raw / 100));
}

function normalizeSaveBoundEchoState(saveState) {
  if (!saveState || typeof saveState !== "object") return;
  const count = 9;
  if (!Array.isArray(saveState.planetEchoes)) saveState.planetEchoes = [];
  saveState.planetEchoes = Array.from({ length: count }, (_, i) =>
    Math.max(0, Math.floor(Number(saveState.planetEchoes[i]) || 0)));
  saveState.echoes = decOrZero(saveState.echoes);
  saveState.solarReversions = Math.max(0, Math.floor(Number(saveState.solarReversions) || 0));
  saveState.wipedEchoes = Math.max(0, Math.floor(Number(saveState.wipedEchoes) || 0));
  const allowedCommitments = ["min", "2x", "5x", "10x", "all"];
  if (!allowedCommitments.includes(saveState.revertCommitment)) saveState.revertCommitment = "min";
  if (!saveState.arkUpgrades || typeof saveState.arkUpgrades !== "object") saveState.arkUpgrades = {};
  ["startingWorkers", "prefabQuarry", "standingAutomation", "rapidDeployment", "aevonduit"].forEach(key => {
    saveState.arkUpgrades[key] = Math.max(0, Math.floor(Number(saveState.arkUpgrades[key]) || 0));
  });
}

function applyLoadedState(target, loaded) {
  const defaults = getDefaultState();
  const merged = {
    ...defaults,
    ...loaded,
    planetStates: { ...(loaded.planetStates || {}) },
    workerBuild: { ...defaults.workerBuild, ...(loaded.workerBuild || {}) },
    frontlinerBuild: { ...defaults.frontlinerBuild, ...(loaded.frontlinerBuild || {}) },
    skills: { ...defaults.skills, ...(loaded.skills || {}) },
    planetUpgrades: { ...defaults.planetUpgrades, ...(loaded.planetUpgrades || {}) },
    arkUpgrades: { ...(defaults.arkUpgrades || {}), ...(loaded.arkUpgrades || {}) },
    prosperityUpgrades: { ...(defaults.prosperityUpgrades || {}), ...(loaded.prosperityUpgrades || {}) },
    linkNetwork: { ...(defaults.linkNetwork || { wood: 0, stone: 0 }), ...(loaded.linkNetwork || {}) },
    frontline: { ...(defaults.frontline || { stage: 0, progress: 0, established: false }), ...(loaded.frontline || {}) },
    gatherers: Array.isArray(loaded.gatherers) ? loaded.gatherers : defaults.gatherers,
    frontliners: Array.isArray(loaded.frontliners) ? loaded.frontliners : defaults.frontliners
  };

  normalizeSaveResources(merged);
  merged.linkShareRate = normalizeSaveLinkShareRate(merged.linkShareRate);
  normalizeSaveBoundEchoState(merged);

  Object.keys(target).forEach(key => {
    delete target[key];
  });
  Object.assign(target, merged);
}

const FRONTLINE_PHASE_TARGETS = [1200, 1800, 2400];

function inferFrontlineCheckpoint(frontline) {
  if (!frontline || typeof frontline !== "object") return;
  if (frontline.checkpoint !== undefined && frontline.checkpoint !== null) return;
  const stage = Math.max(0, Math.min(3, Math.floor(Number(frontline.stage) || 0)));
  const target = FRONTLINE_PHASE_TARGETS[stage] || 0;
  const progress = Math.max(0, Number(frontline.progress) || 0);
  frontline.checkpoint = stage <= 2 && target > 0
    ? (progress >= target ? 3 : progress >= target * 2 / 3 ? 2 : progress >= target / 3 ? 1 : 0)
    : 0;
}

function normalizeSaveFrontlineCheckpoints(state) {
  if (!state || typeof state !== "object") return;
  inferFrontlineCheckpoint(state.frontline);
  Object.values(state.planetStates || {}).forEach(planet => {
    if (planet && typeof planet === "object") inferFrontlineCheckpoint(planet.frontline);
  });
}

function migrateSave(save) {
  if (!save || typeof save !== "object") return null;
  if (typeof save.version !== "number") save.version = 1;
  if (save.version > SAVE_VERSION) return null;

  // v1 used autoGatherer for both ownership and enabled state.
  // v2 separates ownership so the Base tab can toggle it on/off.
  if (save.version < 2) {
    if (!save.state || typeof save.state !== "object") save.state = {};
    if (typeof save.state.autoGathererOwned !== "boolean") {
      save.state.autoGathererOwned = save.state.autoGatherer === true;
    }
    save.version = 2;
  }

  // v2 -> v3: add persistent Ark upgrades and local worker build speed level.
  if (save.version < 3) {
    if (!save.state || typeof save.state !== "object") save.state = {};
    if (!save.state.arkUpgrades || typeof save.state.arkUpgrades !== "object") {
      save.state.arkUpgrades = {};
    }
    if (typeof save.state.arkUpgrades.startingWorkers !== "number") {
      save.state.arkUpgrades.startingWorkers = 0;
    }
    if (typeof save.state.workerBuildSpeedLevel !== "number") {
      save.state.workerBuildSpeedLevel = 0;
    }
    save.version = 3;
  }

  // v3 -> v4: front line units become buildable/movable entities.
  if (save.version < 4) {
    if (!save.state || typeof save.state !== "object") save.state = {};
    if (!Array.isArray(save.state.frontliners)) {
      const count = Math.max(0, Math.floor(Number(save.state.fighters) || 0));
      save.state.frontliners = Array.from({ length: count }, (_, i) => {
        const col = i % 5;
        const row = Math.floor(i / 5);
        return {
          phase: save.state.fighting && !save.state.conquered ? 'offscreen' : 'ready',
          x: 62 + (col * 3),
          y: 66 - (row * 2),
          targetX: 62 + (col * 3),
          targetY: 66 - (row * 2),
          bob: Math.random() * Math.PI * 2
        };
      });
    }
    if (!save.state.frontlinerBuild || typeof save.state.frontlinerBuild !== "object") {
      save.state.frontlinerBuild = { active: false, elapsed: 0, duration: 20 };
    }
    if (typeof save.state.frontlinerBuildSpeedLevel !== "number") {
      save.state.frontlinerBuildSpeedLevel = 0;
    }
    save.state.fighters = Array.isArray(save.state.frontliners) ? save.state.frontliners.length : (Number(save.state.fighters) || 0);
    save.version = 4;
  }

  // v4 -> v5: track established colonies and their ongoing Prosperity production.
  if (save.version < 5) {
    if (!save.state || typeof save.state !== "object") save.state = {};
    if (typeof save.state.establishedPlanets !== "number") {
      save.state.establishedPlanets = save.state.frontline && save.state.frontline.established ? 1 : 0;
    }
    if (typeof save.state.prosperityProductionTimer !== "number") {
      save.state.prosperityProductionTimer = 0;
    }
    save.version = 5;
  }

  // v5 -> v6: add persistent Prosperity upgrades.
  if (save.version < 6) {
    if (!save.state || typeof save.state !== "object") save.state = {};
    save.state.prosperityUpgrades = {
      production: 0,
      gathererInflation: 0,
      frontlinerInflation: 0,
      ...(save.state.prosperityUpgrades || {})
    };
    save.version = 6;
  }

  // v6 -> v7: automation unlocks are now purchased separately on each planet.
  if (save.version < 7) {
    if (!save.state || typeof save.state !== "object") save.state = {};
    save.state.autoGathererOwned = false;
    save.state.autoGatherer = false;
    save.state.autoFrontlinerOwned = false;
    save.state.autoFrontliner = false;
    save.version = 7;
  }

  // v7 -> v8: store individual planet progress and track unlocked destinations.
  if (save.version < 8) {
    if (!save.state || typeof save.state !== "object") save.state = {};
    if (!save.state.planetStates || typeof save.state.planetStates !== "object") save.state.planetStates = {};
    save.state.highestUnlockedPlanet = Math.max(
      Math.floor(Number(save.state.highestUnlockedPlanet) || 0),
      Math.floor(Number(save.state.planetIndex) || 0)
    );
    save.version = 8;
  }

  // v8 -> v9: XP skills are now purchased separately on each planet. Old saves had
  // one global skill set, so copy it to every visited planet to preserve progress.
  if (save.version < 9) {
    if (!save.state || typeof save.state !== "object") save.state = {};
    const globalSkills = {
      logistics: Math.max(0, Math.floor(Number(save.state.skills?.logistics) || 0)),
      industry: Math.max(0, Math.floor(Number(save.state.skills?.industry) || 0)),
      combat: Math.max(0, Math.floor(Number(save.state.skills?.combat) || 0))
    };
    if (!save.state.planetStates || typeof save.state.planetStates !== "object") {
      save.state.planetStates = {};
    }
    const planetIndex = Math.max(0, Math.floor(Number(save.state.planetIndex) || 0));
    if (!save.state.planetStates[planetIndex] || typeof save.state.planetStates[planetIndex] !== "object") {
      save.state.planetStates[planetIndex] = {};
    }
    Object.values(save.state.planetStates).forEach(planet => {
      if (planet && typeof planet === "object" && !planet.skills) {
        planet.skills = { ...globalSkills };
      }
    });
    save.state.skills = { ...globalSkills };
    save.version = 9;
  }

  // v9 -> v10: Link Gate and shared link network.
  if (save.version < 10) {
    if (!save.state || typeof save.state !== "object") save.state = {};
    if (typeof save.state.linkGateBuilt !== "boolean") save.state.linkGateBuilt = false;
    if (!save.state.linkNetwork || typeof save.state.linkNetwork !== "object") {
      save.state.linkNetwork = { wood: 0, stone: 0 };
    }
    save.state.linkNetwork.wood = decOrZero(save.state.linkNetwork.wood);
    save.state.linkNetwork.stone = decOrZero(save.state.linkNetwork.stone);
    if (!save.state.planetStates || typeof save.state.planetStates !== "object") save.state.planetStates = {};
    Object.values(save.state.planetStates).forEach(planet => {
      if (planet && typeof planet === "object" && typeof planet.linkGateBuilt !== "boolean") {
        planet.linkGateBuilt = false;
      }
    });
    save.version = 10;
  }

  // v10 -> v11: Aevon production chain. Prosperity is now called Aevon, the
  // Research Star Chart is gone, and the removed manual-miner boots level is dropped.
  if (save.version < 11) {
    if (!save.state || typeof save.state !== "object") save.state = {};
    const CHAIN_SIZE = 7;
    const normalizeChainState = (planet) => {
      if (!planet || typeof planet !== "object") return;
      const levels = Array.isArray(planet.aevonChain) ? planet.aevonChain : [];
      const progress = Array.isArray(planet.aevonChainProgress) ? planet.aevonChainProgress : [];
      planet.aevonChain = Array.from({ length: CHAIN_SIZE }, (_, i) =>
        Math.max(0, Math.floor(Number(levels[i]) || 0)));
      planet.aevonChainProgress = Array.from({ length: CHAIN_SIZE }, (_, i) =>
        Math.min(0.999999, Math.max(0, Number(progress[i]) || 0)));
      delete planet.manualMinerSpeedLevel;
    };
    normalizeChainState(save.state);
    if (!save.state.planetStates || typeof save.state.planetStates !== "object") {
      save.state.planetStates = {};
    }
    Object.values(save.state.planetStates).forEach(normalizeChainState);
    save.version = 11;
  }

  // v11 -> v12: track player-purchased chain levels separately. Free levels created
  // by higher tiers must not scale the cost of the next manual purchase.
  if (save.version < 12) {
    if (!save.state || typeof save.state !== "object") save.state = {};
    const CHAIN_SIZE = 7;
    const normalizePurchased = (planet) => {
      if (!planet || typeof planet !== "object") return;
      const levels = Array.isArray(planet.aevonChain) ? planet.aevonChain : [];
      // No counter existed in v11, so preserve existing costs by treating those
      // levels as purchased. Future auto-created levels stay out of this counter.
      const purchased = Array.isArray(planet.aevonChainPurchased)
        ? planet.aevonChainPurchased
        : levels;
      planet.aevonChainPurchased = Array.from({ length: CHAIN_SIZE }, (_, i) => {
        const total = Math.max(0, Math.floor(Number(levels[i]) || 0));
        const raw = purchased[i];
        const count = raw === undefined ? total : Math.floor(Number(raw) || 0);
        return Math.min(total, Math.max(0, count));
      });
    };
    normalizePurchased(save.state);
    if (!save.state.planetStates || typeof save.state.planetStates !== "object") {
      save.state.planetStates = {};
    }
    Object.values(save.state.planetStates).forEach(normalizePurchased);
    save.version = 12;
  }

  // v12 -> v13: Link Gates switched from a fully shared pool to throttled
  // stockpile access. Old saves keep their resources as separate local piles and
  // get the default 10% access rate.
  if (save.version < 13) {
    if (!save.state || typeof save.state !== "object") save.state = {};
    save.state.linkShareRate = normalizeSaveLinkShareRate(save.state.linkShareRate);
    if (!save.state.planetStates || typeof save.state.planetStates !== "object") {
      save.state.planetStates = {};
    }

    const selfIndex = Math.max(0, Math.floor(Number(save.state.planetIndex) || 0));
    const linkedIds = [];
    if (save.state.linkGateBuilt === true) linkedIds.push(selfIndex);
    Object.entries(save.state.planetStates).forEach(([key, planet]) => {
      const idx = Number(key);
      if (Number.isInteger(idx) && idx !== selfIndex && planet && planet.linkGateBuilt === true) linkedIds.push(idx);
    });

    const oldNetwork = save.state.linkNetwork && typeof save.state.linkNetwork === "object"
      ? save.state.linkNetwork
      : null;
    const sharedWood = oldNetwork ? decOrZero(oldNetwork.wood) : new Decimal(0);
    const sharedStone = oldNetwork ? decOrZero(oldNetwork.stone) : new Decimal(0);
    if (!oldNetwork?.__migratedSplit && (sharedWood.gt(0) || sharedStone.gt(0))) {
      const targets = linkedIds.length ? linkedIds : [selfIndex];
      const woodShare = sharedWood.div(targets.length).floor();
      const stoneShare = sharedStone.div(targets.length).floor();
      targets.forEach((idx, i) => {
        const ref = idx === selfIndex ? save.state : save.state.planetStates[idx];
        if (!ref || typeof ref !== "object") return;
        const isLast = i === targets.length - 1;
        ref.wood = isLast
          ? decOrZero(sharedWood.minus(woodShare.times(targets.length - 1)))
          : woodShare;
        ref.stone = isLast
          ? decOrZero(sharedStone.minus(stoneShare.times(targets.length - 1)))
          : stoneShare;
      });
    }

    save.state.linkNetwork = { wood: new Decimal(0), stone: new Decimal(0), __migratedSplit: true };
    save.version = 13;
  }

  // v13 -> v14: Aevon was global. Keep the existing balance on the active
  // planet once, then produce and share each planet's own stockpile.
  if (save.version < 14) {
    if (!save.state || typeof save.state !== "object") save.state = {};
    const self = Math.max(0, Math.floor(Number(save.state.planetIndex) || 0));
    save.state.tribute = decOrZero(save.state.tribute);
    save.state.prosperityProductionTimer = Math.max(0, Number(save.state.prosperityProductionTimer) || 0);
    for (const [key, planet] of Object.entries(save.state.planetStates || {})) {
      if (!planet || typeof planet !== "object") continue;
      planet.tribute = Number(key) === self ? save.state.tribute : new Decimal(0);
      planet.prosperityProductionTimer = Number(key) === self ? save.state.prosperityProductionTimer : 0;
    }
    save.version = 14;
  }

  // v14 -> v15: XP was global and Entropic upgrades applied to every planet.
  // Keep the XP on the active planet and retain the existing upgrade levels on
  // visited planets. New planets start with zero XP and no Entropic upgrades.
  if (save.version < 15) {
    if (!save.state || typeof save.state !== "object") save.state = {};
    const self = Math.max(0, Math.floor(Number(save.state.planetIndex) || 0));
    const globalUpgrades = save.state.prosperityUpgrades || {};
    const legacyLevels = {
      biomassAccel: Math.max(0, Math.floor(Number(globalUpgrades.biomassAccel) || 0)),
      mineralAccel: Math.max(0, Math.floor(Number(globalUpgrades.mineralAccel) || 0))
    };
    save.state.planetUpgrades = { ...legacyLevels, ...(save.state.planetUpgrades || {}) };
    save.state.xp = Math.max(0, Number(save.state.xp) || 0);
    for (const [key, planet] of Object.entries(save.state.planetStates || {})) {
      if (!planet || typeof planet !== "object") continue;
      planet.planetUpgrades = { ...legacyLevels, ...(planet.planetUpgrades || {}) };
      planet.xp = Number(key) === self ? save.state.xp : 0;
    }
    delete globalUpgrades.biomassAccel;
    delete globalUpgrades.mineralAccel;
    save.version = 15;
  }

  // v15 -> v16: Tier 6 planetary reverts and Tier 7 Solar Reversions. No existing
  // progress is lost; everyone starts with zero Bound Echoes and Echoes.
  if (save.version < 16) {
    if (!save.state || typeof save.state !== "object") save.state = {};
    normalizeSaveBoundEchoState(save.state);
    save.version = 16;
  }

  // Checkpoints were added after v8 without changing the save version. Older saves
  // have no field, so infer what was already earned before defaults are applied.
  normalizeSaveFrontlineCheckpoints(save.state);
  normalizeSaveBoundEchoState(save.state);

  return save;
}

function getLastSavedAt() {
  return lastSavedAt;
}

function getSaveProgressRank(save) {
  const saved = save.state || {};
  const planetIndex = Math.max(0, Math.floor(Number(saved.planetIndex) || 0));
  const planets = { ...(saved.planetStates || {}) };
  planets[planetIndex] = saved;
  const localStates = Object.values(planets);
  const establishedInStates = localStates.filter(planet => planet.frontline?.established).length;
  const stageProgress = localStates.reduce((sum, planet) => sum + Math.max(0, Number(planet.frontline?.stage) || 0), 0);
  const researchProgress = localStates.reduce((sum, planet) => sum + Math.max(0, Number(planet.research) || 0), 0);
  const skillProgress = localStates.reduce((sum, planet) =>
    sum + Object.values(planet.skills || {}).reduce((levelSum, level) => levelSum + (Number(level) || 0), 0), 0);
  const upgrades = Object.values(saved.prosperityUpgrades || {}).reduce((sum, level) => sum + (Number(level) || 0), 0)
    + skillProgress
    + localStates.reduce((sum, planet) => sum + Object.values(planet.planetUpgrades || {}).reduce((n, level) => n + (Number(level) || 0), 0), 0)
    + Object.values(saved.arkUpgrades || {}).reduce((sum, level) => sum + (Number(level) || 0), 0);
  const planetEchoes = Array.isArray(saved.planetEchoes)
    ? saved.planetEchoes.reduce((sum, value) => sum + Math.max(0, Math.floor(Number(value) || 0)), 0)
    : 0;
  return [
    Math.max(0, Math.floor(Number(saved.solarReversions) || 0)),
    Math.max(0, Math.floor(Number(saved.wipedEchoes) || 0)),
    planetEchoes,
    decOrZero(saved.echoes).toNumber(),
    Math.max(planetIndex, Math.floor(Number(saved.highestUnlockedPlanet) || 0)),
    Math.max(Math.floor(Number(saved.establishedPlanets) || 0), establishedInStates),
    establishedInStates,
    stageProgress,
    researchProgress,
    upgrades,
    localStates.reduce((sum, planet) => sum + (Number(planet.xp) || 0), 0),
    Number(save.savedAt) || 0
  ];
}

function compareSaveProgress(left, right) {
  const a = getSaveProgressRank(left);
  const b = getSaveProgressRank(right);
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

function saveGame() {
  if (suppressSaves) return;
  try {
    if (typeof captureCurrentPlanetState === "function") captureCurrentPlanetState();
    const savedAt = Date.now();
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      version: SAVE_VERSION,
      savedAt,
      state
    }));
    lastSavedAt = savedAt;
  } catch (err) {
    console.warn("[Symbiark] Save failed:", err);
  }
}

function loadGame() {
  try {
    const candidates = [];
    for (const key of [SAVE_KEY, ...LEGACY_SAVE_KEYS]) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      try {
        const save = migrateSave(JSON.parse(raw));
        if (save) candidates.push(save);
      } catch (err) {
        console.warn(`[Symbiark] Could not read save at ${key}:`, err);
      }
    }
    if (!candidates.length) return false;
    const save = candidates.reduce((best, candidate) => compareSaveProgress(candidate, best) > 0 ? candidate : best);
    lastSavedAt = typeof save.savedAt === "number" ? save.savedAt : 0;
    applyLoadedState(state, save.state || {});
    return true;
  } catch (err) {
    console.warn("[Symbiark] Load failed:", err);
    return false;
  }
}

function exportSaveFile() {
  saveGame();
  const raw = localStorage.getItem(SAVE_KEY);
  if (!raw) {
    alert("No save is available to export yet.");
    return;
  }
  const blob = new Blob([raw], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `symbiark-save-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function normalizeImportedSave(parsed) {
  if (!parsed || typeof parsed !== "object") return null;

  // Standard export format: { version, savedAt, state }
  if (parsed.state && typeof parsed.state === "object") return parsed;

  // Raw state object (no wrapper) ? wrap it so migration/loading can proceed.
  const looksLikeState = (
    "planetIndex" in parsed ||
    "gatherers" in parsed ||
    "wood" in parsed ||
    "stone" in parsed ||
    "frontliners" in parsed ||
    "planetStates" in parsed
  );
  if (looksLikeState) {
    return {
      version: typeof parsed.version === "number" ? parsed.version : 1,
      savedAt: typeof parsed.savedAt === "number" ? parsed.savedAt : Date.now(),
      state: parsed
    };
  }

  return null;
}

let _importInFlight = false;
function importSaveFile(input) {
  const file = input && input.files && input.files[0];
  const status = document.getElementById("saveImportStatus");
  if (_importInFlight) return;
  if (!file) {
    if (status) status.textContent = "No save file selected.";
    return;
  }

  _importInFlight = true;
  if (status) status.textContent = `Reading ${file.name}...`;
  console.log("[Symbiark] Importing save file:", file.name, file.size);

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const text = String(reader.result || "").replace(/^\uFEFF/, "").trim();
      const parsed = JSON.parse(text);
      const normalized = normalizeImportedSave(parsed);
      const save = migrateSave(normalized);
      if (!save || !save.state || typeof save.state !== "object") {
        throw new Error("This file is not a supported Symbiark save.");
      }

      save.version = SAVE_VERSION;
      const importedRaw = JSON.stringify(save);

      // Consolidate the best currently loaded save before replacing it, then remove
      // stale versioned keys so they cannot override this explicit import on reload.
      saveGame();
      const current = localStorage.getItem(SAVE_KEY);
      LEGACY_SAVE_KEYS.forEach(key => localStorage.removeItem(key));
      if (current) localStorage.setItem(`${SAVE_KEY}.backup.${Date.now()}`, current);
      localStorage.setItem(SAVE_KEY, importedRaw);
      sessionStorage.setItem("symbiark.importNotice", "1");

      // Prevent beforeunload/visibilitychange save handlers from overwriting the imported save.
      suppressSaves = true;
      if (status) status.textContent = "Save loaded. Reloading...";
      console.log("[Symbiark] Save import applied, reloading.");
      window.location.reload();
    } catch (err) {
      console.warn("[Symbiark] Save import failed:", err);
      if (status) status.textContent = `Import failed: ${err.message || "unsupported save file"}`;
      alert("Could not import that save. Choose a valid Symbiark save JSON file.");
    } finally {
      _importInFlight = false;
      // Allow selecting the same file again.
      input.value = "";
    }
  };

  reader.onerror = () => {
    console.warn("[Symbiark] Save import could not read file.");
    if (status) status.textContent = "Could not read that save file.";
    alert("Could not read that save file.");
    input.value = "";
  };

  reader.readAsText(file);
}

const saveImportInput = document.getElementById("saveImportFile");
if (saveImportInput) {
  saveImportInput.addEventListener("change", () => importSaveFile(saveImportInput));
  saveImportInput.addEventListener("input", () => importSaveFile(saveImportInput));
}
window.importSaveFile = importSaveFile;
window.exportSaveFile = exportSaveFile;
window.resetSave = resetSave;

function resetSave() {
  suppressSaves = true;
  lastSavedAt = 0;
  try {
    localStorage.removeItem(SAVE_KEY);
    LEGACY_SAVE_KEYS.forEach(key => localStorage.removeItem(key));
  } catch (err) {
    console.warn("[Symbiark] Reset failed:", err);
  }
}

function confirmResetGame() {
  const confirmation = window.prompt("Please type the word 'Confirm' to reset your game");
  if (confirmation !== "Confirm") return;
  resetSave();
  window.location.reload();
}

window.addEventListener("beforeunload", saveGame);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") saveGame();
});
