// The web app's version and "Version changes". Newest first. Keep CACHE in sw.js in step with VERSION.
export const VERSION = '1.3.0';
export const CHANGELOG = [
  {
    version: '1.3.0', date: '2026-12-29',
    changes: [
      'New: log in with your own IVAO account (Settings > IVAO account, or the note on the main page) to see the names of pilots and ATC on IVAO. It is optional: without it you see their VID, and everything else works as before. VATSIM never needs a log-in.',
      "IVAO's own page asks for your password; this page never sees it.",
      'Removed: the IVAO API key box. A key typed there before is deleted.',
    ],
  },
  {
    version: '1.2.0', date: '2026-12-26',
    changes: [
      'Callsign mode shows your own aircraft too: "You" with your callsign and your name or CID/VID, above the status line and on the map.',
      "Names now show in this order everywhere: your saved name, then the network's public name or nickname, then the CID/VID. Before, a saved name showed only when the network gave none.",
    ],
  },
  {
    version: '1.1.1', date: '2026-12-25',
    changes: [
      'New icon, the same as in the Windows and Android apps. A copy on your Home Screen may keep the old icon until you remove it and add it again.',
    ],
  },
  {
    version: '1.1.0', date: '2026-12-25',
    changes: [
      'Backup and restore (Settings): save your settings and saved pilot names to a file, and restore them here or in the Android or Windows app. Their backups can be restored here too; settings this version does not have are skipped.',
      'Saved pilot names (Settings > Pilot names): add, change or remove names by CID/VID. A saved name shows, with a bookmark, when the network gives none.',
    ],
  },
  {
    version: '1.0.12', date: '2026-12-17',
    changes: [
      'On a very wide window the list and the map show side by side. On a narrower window (or a phone) you still choose List or Map, and the choice is kept.',
    ],
  },
  {
    version: '1.0.11', date: '2026-12-17',
    changes: [
      'The List / Map and Aircraft / ATC buttons stay on one line, e.g. "Aircraft (2)" no longer wraps.',
    ],
  },
  {
    version: '1.0.10', date: '2026-12-17',
    changes: [
      'The version-changes list is shorter: the earlier 1.0.x versions are now summed up in one entry.',
    ],
  },
  {
    // One entry sums up the whole v1.0.x series (v1.0.0 to v1.0.9). It carries the newest number so the
    // "what's new" screen still shows it on a first start and to anyone on an older version.
    version: '1.0.9', date: '2026-12-17',
    changes: [
      'First release of the web version: add it to the Home Screen from Safari, no signing or Sideloadly needed.',
      'Closest VATSIM or IVAO aircraft and ATC to your callsign or an airport, list and map ("All routes" and "ATC" switches on the map).',
      'Top-of-descent and ATC alerts (sound and on-screen, while the page is open).',
      'SimBrief callsign and flight plan, IVAO names with your own API key (typed in Settings).',
      'The main page looks like the Android and Windows apps: sliders for the number of aircraft and the range, and the auto refresh and alert switches. On a wide screen the controls sit on the left and the list or map on the right, and Settings fills the window in columns.',
      "Shorter aircraft and ATC cards (callsign and pilot's name on the first line, type or ATC position on the right; route, distance and altitude below). When no name is known, the CID/VID shows in grey.",
      "Airline logos (transparent background) before the callsign in the list and on the map, with a colored badge of the 3-letter code when an airline has no logo; the map shows the full callsign (CPA118, ANZ77).",
      'A normal reload (F5) now shows the newest version after an update.',
    ],
  },
];
