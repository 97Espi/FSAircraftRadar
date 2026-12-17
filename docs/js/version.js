// The web app's version and "Version changes". Newest first. Keep CACHE in sw.js in step with VERSION.
export const VERSION = '1.0.9';
export const CHANGELOG = [
  {
    version: '1.0.9', date: '2026-12-17',
    changes: [
      "The map now shows the full callsign (CPA118, ANZ77) after the airline logo, not just the number.",
    ],
  },
  {
    version: '1.0.8', date: '2026-12-17',
    changes: [
      "The airline's logo has a transparent background now. An airline without a logo shows a colored badge with its 3-letter code instead.",
    ],
  },
  {
    version: '1.0.7', date: '2026-12-17',
    changes: [
      "The airline's logo now also shows before the callsign in the aircraft list.",
    ],
  },
  {
    version: '1.0.6', date: '2026-12-17',
    changes: [
      "Aircraft on the map now show the airline's logo and the flight number (BAW123 shows the logo and 123). Without a logo the full callsign shows.",
    ],
  },
  {
    version: '1.0.5', date: '2026-12-17',
    changes: [
      'Shorter aircraft and ATC cards: the callsign and the pilot\'s name on the first line, the type (or ATC position) on the right; route, distance and altitude on the second line.',
      'When no name is known, the CID/VID shows in grey.',
    ],
  },
  {
    version: '1.0.4', date: '2026-12-17',
    changes: [
      'Settings: on a wide screen the page now fills the window in columns instead of one narrow strip.',
    ],
  },
  {
    version: '1.0.3', date: '2026-12-15',
    changes: [
      'The main page now looks like the Android and Windows apps: sliders for the number of aircraft and the range, the auto refresh switch and the alert switches are on it.',
      'On a wide screen (a PC, or a phone on its side) the controls sit on the left and the list or map on the right, like the Windows app.',
      'Map: "All routes" and "ATC" switches.',
    ],
  },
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
