type Preference = "theme" | "rail" | "density" | "interval";

export function readPreference(name: Preference) {
  try { return localStorage.getItem("monitor:"+name); }
  catch { return null; }
}

export function savePreference(name: Preference, value: string) {
  try { localStorage.setItem("monitor:"+name, value); }
  catch { /* Private browsing may permit only in-memory preferences. */ }
}
