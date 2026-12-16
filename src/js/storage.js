const SAVE_VERSION = 1;
const SAVE_KEY = (window.SYMBIARK_ENV === "dev") ? "symbiark.save.dev.v1" : "symbiark.save.v1";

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
    gatherers: Array.isArray(loaded.gatherers) ? loaded.gatherers : defaults.gatherers
  };

  Object.keys(target).forEach(key => {
    delete target[key];
  });
  Object.assign(target, merged);
}

function migrateSave(save) {
  // Version 1 is the current format. Add migrations here when SAVE_VERSION increases.
  if (!save || typeof save !== "object") return null;
  if (typeof save.version !== "number") save.version = 1;
  if (save.version > SAVE_VERSION) return null;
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
    const raw = localStorage.getItem(SAVE_KEY);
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
  } catch (err) {
    console.warn("[Symbiark] Reset failed:", err);
  }
}

window.addEventListener("beforeunload", saveGame);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") saveGame();
});
