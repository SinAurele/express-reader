// Chargé avant l'affichage pour éviter un éclair blanc en mode nuit.
// theme : « light », « dark » ou « auto » (celui de la page hôte, sinon celui de l'appareil).
globalThis.applyTheme = (theme) => {
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const mode = theme === 'light' || theme === 'dark' ? theme : root.dataset.theme || system;
  root.dataset.mode = mode;
  return mode === 'dark';
};
try {
  globalThis.applyTheme(JSON.parse(localStorage.getItem('express-reader:settings'))?.theme);
} catch {
  globalThis.applyTheme('auto');
}
