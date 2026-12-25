// Whether a script's console waits for something to say (SMO-475).

const KEY = "kernest.quietScripts";

export const quietScripts = (): boolean => {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
};

export const setQuietScripts = (on: boolean) => {
  try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* not persisted */ }
};

const LOG_KEY = "kernest.scriptLog";

export const logScripts = (): boolean => {
  try { return localStorage.getItem(LOG_KEY) === "1"; } catch { return false; }
};

export const setLogScripts = (on: boolean) => {
  try { localStorage.setItem(LOG_KEY, on ? "1" : "0"); } catch { /* not persisted */ }
};
