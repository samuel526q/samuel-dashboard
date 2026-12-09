// Namen für die index-basierten Alt-Keys. Kopie der Konstanten aus index.html (Stand 07.12.2026, Commit 8b670f6).
// Bewusst kopiert statt zur Laufzeit gelesen: Wenn index.html in I3 umgebaut wird, bleiben alte Logs lesbar.
// Hier stehen nur Inhalte, die schon öffentlich in index.html stehen (keine Medikamente).

// ROUTINE (r_<tag>, Index → Label). Bedeutung gilt erst seit 03.11.2026; ältere Tage hatten andere Punkte.
export const ROUTINE_SINCE = '2026-11-03';
export const ROUTINE = [
  'Aufstehen zur festen Zeit',
  'Kein Handy & keine Konsole',
  'Wasser · Duschen · Anziehen',
  '„Guten Morgen“ an Claude',
  '45 Min Hauptprojekt',
];

// MOB_ROUTINE (mob_<tag>, id → Name), seit 07.12.2026.
export const MOB_ROUTINE = [
  { block: 'Mobilität', items: [['m1', 'Cat-Cow'], ['m2', '90/90 Hüftwechsel'], ['m3', "World's Greatest Stretch"], ['m4', 'Knie zur Wand (Sprunggelenk)']] },
  { block: 'Knie & Beine', items: [['k1', 'Squat Fersen erhöht, 3 s runter'], ['k2', 'Step-Down Stufe (rechts langsam)'], ['k3', 'Glute Bridge, 2 s halten'], ['k4', 'Wandsitz'], ['k5', 'Tibialis Raises']] },
  { block: 'Schulter & Rotatoren', items: [['s1', 'Band Pull-Aparts'], ['s2', 'Außenrotation Band'], ['s3', 'Wall Slides (Schulter)'], ['s4', 'Scapula Push-ups']] },
  { block: 'Dehnen', items: [['d1', 'Hüftbeuger-Stretch kniend'], ['d2', 'Hamstring-Stretch'], ['d3', 'Türrahmen-Brust-Stretch']] },
];
export const MOB_NAMES = Object.fromEntries(MOB_ROUTINE.flatMap(b => b.items));
export const MOB_IDS = Object.keys(MOB_NAMES);

// EVENING_ITEMS (evening_<tag>, Index → Label).
export const EVENING_ITEMS = ['Meditation', 'Knie-Streckung + Kühlen'];

// SUPPS (supp_state.logs, id → Name).
export const SUPPS = {
  kreatin: 'Kreatin',
  ltheanin: 'L-Theanin',
  magnesium: 'Magnesium',
  ashwagandha: 'Ashwagandha 1.500mg',
  omega3: 'Omega-3 Algenöl',
  vitamind: 'Vitamin D3 + K2',
  vitaminc: 'Vitamin C 1.000mg',
  probiona: 'Probiona',
  purella: 'Purella',
};

// Reha-Tracks (Fallback, falls reha_plan fehlt).
export const REHA_TRACKS = {
  extension: 'Streckung', quad: 'Ansteuerung (Quad)', feet: 'Füße & Sprunggelenk',
  flexion: 'Beugung', hip: 'Hüfte & Rumpf', gait: 'Gangbild',
};
export const REHA_PREFIX = { ext: 'extension', quad: 'quad', feet: 'feet', flex: 'flexion', hip: 'hip', gait: 'gait' };
