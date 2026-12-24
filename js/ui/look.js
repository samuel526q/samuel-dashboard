// Aussehen: Look, Schrift und Bewegung. Nur dieses Gerät (localStorage), keine Routinendaten.
// index.html setzt die Werte schon vor dem ersten Bild, damit nichts umspringt.
export const WAHL = {
  look: { titel: 'look', def: 'nah', werte: { nah: 'nah dran', glut: 'glut', silber: 'silber' } },
  font: { titel: 'schrift', def: 'nacht', werte: { nacht: 'klar', tinte: 'handschrift' } },
  tempo: { titel: 'bewegung', def: 'fluss', werte: { fluss: 'fließend', still: 'still' } },
};
export const aktuell = k => (WAHL[k].werte[document.documentElement.dataset[k]] ? document.documentElement.dataset[k] : WAHL[k].def);
export function setze(k, v) {
  if (!WAHL[k] || !WAHL[k].werte[v]) return;
  document.documentElement.dataset[k] = v;
  try { localStorage.setItem(`v4_${k}`, v); } catch { /* gilt dann nur bis zum Neuladen */ }
}
