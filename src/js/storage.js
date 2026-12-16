const SAVE_VERSION = 3;
const IS_DEV = window.SYMBIARK_ENV === "dev";
const SAVE_KEY = IS_DEV ? "symbiark.save.dev.v3" : "symbiark.save.v3";
const LEGACY_SAVE_KEYS = IS_DEV ? ["symbiark.save.dev.v1", "symbiark.save.dev.v2"] : ["symbiark.save.v1", "symbiark.save.v2"];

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
    workerBuild: { ...defaults.workerBuild, ...(loaded.workerBuild || {}) },
    skills: { ...defaults.skills, ...(loaded.skills || {}) },
    arkUpgrades: { ...(defaults.arkUpgrades || {}), ...(loaded.arkUpgrades || {}) },
    gatherers: Array.isArray(loaded.gatherers) ? loaded.gatherers : defaults.gatherers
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

  return save;
}

function getLastSavedAt() {
  return lastSavedAt;
}

function saveGame() {
  try {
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
