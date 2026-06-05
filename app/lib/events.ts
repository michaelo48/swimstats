// Server-only: reads the CSV files in `public/csv_data` at build time and
// produces a manifest of the available events. The files live under `public/`
// so the browser can fetch the selected one directly as a static asset — no
// backend, no API route. Relay files (anything with "relay" in the name) are
// skipped, matching the Python script.

import { readdir } from "node:fs/promises";
import path from "node:path";

export interface EventEntry {
  /** Stable id, e.g. "SCM/200m_FREE". */
  id: string;
  /** Display name, e.g. "200m Free". */
  name: string;
  /** Distance in metres, for sorting. */
  distance: number;
  /** Public URL of the CSV, e.g. "/csv_data/SCM/200m_FREE.csv". */
  url: string;
}

export interface CourseGroup {
  /** Raw folder name, e.g. "SCM". */
  course: string;
  /** Friendly label, e.g. "Short Course (SCM)". */
  label: string;
  events: EventEntry[];
}

const CSV_ROOT = path.join(process.cwd(), "public", "csv_data");

const COURSE_LABELS: Record<string, string> = {
  SCM: "Short Course (SCM)",
  LCM: "Long Course (LCM)",
  SCY: "Short Course Yards (SCY)",
};

const STROKE_LABELS: Record<string, string> = {
  FREE: "Free",
  BACK: "Back",
  BREAST: "Breast",
  FLY: "Fly",
  MEDLEY: "Medley",
};

function prettyName(stem: string): { name: string; distance: number } {
  // e.g. "200m_FREE" -> distance 200, name "200m Free"
  const parts = stem.split("_");
  const distPart = parts[0];
  const distance = parseInt(distPart, 10) || 0;
  const strokes = parts
    .slice(1)
    .map((p) => STROKE_LABELS[p.toUpperCase()] ?? p[0] + p.slice(1).toLowerCase());
  return { name: `${distPart} ${strokes.join(" ")}`.trim(), distance };
}

export async function getEventManifest(): Promise<CourseGroup[]> {
  const courseDirs = await readdir(CSV_ROOT, { withFileTypes: true });
  const groups: CourseGroup[] = [];

  for (const dir of courseDirs.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!dir.isDirectory()) continue;
    const files = await readdir(path.join(CSV_ROOT, dir.name));
    const events: EventEntry[] = [];

    for (const file of files) {
      if (!file.toLowerCase().endsWith(".csv")) continue;
      const stem = file.slice(0, -4);
      if (stem.toLowerCase().includes("relay")) continue;
      const { name, distance } = prettyName(stem);
      events.push({
        id: `${dir.name}/${stem}`,
        name,
        distance,
        url: `/csv_data/${dir.name}/${file}`,
      });
    }

    events.sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name));
    if (events.length > 0) {
      groups.push({
        course: dir.name,
        label: COURSE_LABELS[dir.name] ?? dir.name,
        events,
      });
    }
  }

  return groups;
}
