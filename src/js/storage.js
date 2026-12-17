const SAVE_VERSION = 8;
const IS_DEV = window.SYMBIARK_ENV === "dev";
const SAVE_KEY = IS_DEV ? "symbiark.save.dev.v8" : "symbiark.save.v8";
const LEGACY_SAVE_KEYS = IS_DEV ? ["symbiark.save.dev.v1", "symbiark.save.dev.v2", "symbiark.save.dev.v3", "symbiark.save.dev.v4", "symbiark.save.dev.v5", "symbiark.save.dev.v6", "symbiark.save.dev.v7"] : ["symbiark.save.v1", "symbiark.save.v2", "symbiark.save.v3", "symbiark.save.v4", "symbiark.save.v5", "symbiark.save.v6", "symbiark.save.v7"];

let lastSavedAt = 0;

function getDefaultState() {
  const defaults = window.SYMBIARK_DEFAULT_STATE;
  return JSON.parse(JSON.stringify(defaults));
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
    arkUpgrades: { ...(defaults.arkUpgrades || {}), ...(loaded.arkUpgrades || {}) },
    prosperityUpgrades: { ...(defaults.prosperityUpgrades || {}), ...(loaded.prosperityUpgrades || {}) },
    frontline: { ...(defaults.frontline || { stage: 0, progress: 0, established: false }), ...(loaded.frontline || {}) },
    gatherers: Array.isArray(loaded.gatherers) ? loaded.gatherers : defaults.gatherers,
    frontliners: Array.isArray(loaded.frontliners) ? loaded.frontliners : defaults.frontliners
  };

  Object.keys(target).forEach(key => {
    delete target[key];
  });
  Object.assign(target, merged);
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

  return save;
}

function getLastSavedAt() {
  return lastSavedAt;
}

function saveGame() {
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
    let raw = localStorage.getItem(SAVE_KEY);
    if (!raw) {
      for (const key of LEGACY_SAVE_KEYS) {
        raw = localStorage.getItem(key);
        if (raw) break;
      }
    }
    if (!raw) return false;

    const save = migrateSave(JSON.parse(raw));
    if (!save) {
      console.warn("[Symbiark] Save version is newer than this build; ignoring save.");
      return false;
    }

    lastSavedAt = typeof save.savedAt === "number" ? save.savedAt : 0;
    applyLoadedState(state, save.state || {});
    return true;
  } catch (err) {
    console.warn("[Symbiark] Load failed:", err);
    return false;
  }
}

function resetSave() {
  lastSavedAt = 0;
  try {
    localStorage.removeItem(SAVE_KEY);
    LEGACY_SAVE_KEYS.forEach(key => localStorage.removeItem(key));
  } catch (err) {
    console.warn("[Symbiark] Reset failed:", err);
  }
}

window.addEventListener("beforeunload", saveGame);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") saveGame();
});
