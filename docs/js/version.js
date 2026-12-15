// The web app's version and "Version changes". Newest first. Keep CACHE in sw.js in step with VERSION.
export const VERSION = '1.0.2';
export const CHANGELOG = [
  {
    version: '1.0.2', date: '2026-12-15',
    changes: [
      'A normal reload (F5) now shows the newest version; Ctrl+F5 is no longer needed after an update.',
    ],
  },
  {
    version: '1.0.1', date: '2026-12-15',
    changes: [
      'The "From SimBrief" / "Fetching…" button stays on one line and keeps the same height as the callsign box.',
    ],
  },
  {
    version: '1.0.0', date: '2026-12-15',
    changes: [
      'First release of the web version: add it to the Home Screen from Safari, no signing or Sideloadly needed.',
      'Closest VATSIM or IVAO aircraft and ATC to your callsign or an airport, list and map.',
      'Top-of-descent and ATC alerts (sound and on-screen, while the page is open).',
      'SimBrief callsign and flight plan, IVAO names with your own API key (typed in Settings).',
    ],
  },
];
