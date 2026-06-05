// Pure, browser-safe port of `Split Predictor.py`.
// Given historical swims (final time + splits), fit one linear regression per
// split column against the final time, then predict the splits for a goal time.
// No backend, no Node APIs — everything here runs in the browser.

export interface EventData {
  /** Split distances in metres, e.g. [50, 100, 150, 200]. */
  distances: number[];
  /** Final times in seconds, one per usable historical swim. */
  finals: number[];
  /** splits[i][j] = time (seconds) for swim i at distances[j]. */
  splits: number[][];
}

export interface SplitRow {
  distance: number;
  lapDistance: number;
  cumulative: number;
  lap: number;
}

export interface Prediction {
  goal: number;
  totalDistance: number;
  rows: SplitRow[];
  pace100?: number;
  backHalf100?: number;
  backHalf50?: number;
}

/** Parse a swim time like "00:04:17.91", "4:17.91" or "23.45" into seconds. */
export function parseTime(text: string | undefined | null): number | null {
  if (text == null) return null;
  const trimmed = text.trim();
  if (!trimmed || trimmed.toUpperCase() === "NT") return null;

  const parts = trimmed.split(":");
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => Number.isNaN(n))) return null;

  if (nums.length === 3) {
    const [h, m, s] = nums;
    return h * 3600 + m * 60 + s;
  }
  if (nums.length === 2) {
    const [m, s] = nums;
    return m * 60 + s;
  }
  return nums[0];
}

/** Format seconds as "SS.ss" or "M:SS.ss" to match the Python output. */
export function formatTime(seconds: number): string {
  if (seconds < 60) return seconds.toFixed(2);
  const minutes = Math.floor(seconds / 60);
  const rem = seconds - minutes * 60;
  // 05.2f => zero-padded to width 5 ("07.43", "12.10")
  return `${minutes}:${rem.toFixed(2).padStart(5, "0")}`;
}

/**
 * Minimal CSV parser. Handles quoted fields and escaped quotes ("") so swim
 * exports with commas inside quotes still parse, but stays tiny — no backend.
 */
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let field = "";
  let record: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      record.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      record.push(field);
      field = "";
      if (record.some((c) => c.length > 0)) rows.push(record);
      record = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || record.length > 0) {
    record.push(field);
    if (record.some((c) => c.length > 0)) rows.push(record);
  }

  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    header.forEach((key, idx) => {
      obj[key] = (r[idx] ?? "").trim();
    });
    return obj;
  });
}

/**
 * Parse raw CSV text into an EventData. Mirrors `load_event`: it finds columns
 * named `split_<n>m`, keeps only rows where the final time and every split
 * parse cleanly, and drops the rest.
 */
export function loadEvent(csvText: string): EventData {
  const records = parseCsv(csvText);
  if (records.length === 0) throw new Error("That file has no data rows.");

  const fieldnames = Object.keys(records[0]);
  const splitCols = fieldnames.filter((c) => c.startsWith("split_"));
  if (splitCols.length === 0) {
    throw new Error(
      "No split columns found. Expected columns like split_50m, split_100m, …",
    );
  }
  const distances = splitCols.map((c) => {
    const m = c.match(/split_(\d+)m/);
    if (!m) throw new Error(`Could not read a distance from column "${c}".`);
    return parseInt(m[1], 10);
  });

  const finals: number[] = [];
  const splits: number[][] = [];
  for (const row of records) {
    const t = parseTime(row["time"]);
    if (t === null) continue;
    const splitVals = splitCols.map((c) => parseTime(row[c]));
    if (splitVals.some((v) => v === null)) continue;
    finals.push(t);
    splits.push(splitVals as number[]);
  }

  if (finals.length === 0) {
    throw new Error("No usable rows (every row was missing a time or a split).");
  }
  return { distances, finals, splits };
}

/** Ordinary least-squares fit of y on x; returns [slope, intercept]. */
function linearFit(x: number[], y: number[]): [number, number] {
  const n = x.length;
  const meanX = x.reduce((a, b) => a + b, 0) / n;
  const meanY = y.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - meanX;
    num += dx * (y[i] - meanY);
    den += dx * dx;
  }
  const slope = den === 0 ? 0 : num / den;
  return [slope, meanY - slope * meanX];
}

/**
 * Fit one regression per split column on the final time, predict at `goal`,
 * then enforce monotonic non-decreasing cumulative splits.
 */
export function fitAndPredict(event: EventData, goal: number): number[] {
  const { finals, splits } = event;
  const nCols = splits[0].length;
  const predicted = new Array<number>(nCols);

  for (let j = 0; j < nCols; j++) {
    const col = splits.map((row) => row[j]);
    const [slope, intercept] = linearFit(finals, col);
    predicted[j] = slope * goal + intercept;
  }
  for (let j = 1; j < predicted.length; j++) {
    if (predicted[j] < predicted[j - 1]) predicted[j] = predicted[j - 1];
  }
  return predicted;
}

/** Linear interpolation matching numpy.interp over (xs, ys). */
function interp(target: number, xs: number[], ys: number[]): number {
  if (target <= xs[0]) return ys[0];
  if (target >= xs[xs.length - 1]) return ys[ys.length - 1];
  for (let i = 1; i < xs.length; i++) {
    if (target <= xs[i]) {
      const t = (target - xs[i - 1]) / (xs[i] - xs[i - 1]);
      return ys[i - 1] + t * (ys[i] - ys[i - 1]);
    }
  }
  return ys[ys.length - 1];
}

/** Build the full prediction summary for a goal time (mirrors `summarize`). */
export function predict(event: EventData, goal: number): Prediction {
  const predicted = fitAndPredict(event, goal);
  const { distances } = event;
  const totalDistance = distances[distances.length - 1];

  const rows: SplitRow[] = [];
  let prevCum = 0;
  let prevDist = 0;
  distances.forEach((dist, idx) => {
    const cum = predicted[idx];
    rows.push({
      distance: dist,
      lapDistance: dist - prevDist,
      cumulative: cum,
      lap: cum - prevCum,
    });
    prevCum = cum;
    prevDist = dist;
  });

  const result: Prediction = { goal, totalDistance, rows };

  if (totalDistance > 50) {
    result.pace100 = (goal / totalDistance) * 100;

    const xs = [0, ...distances];
    const ys = [0, ...predicted];

    if (totalDistance >= 100) {
      const target = totalDistance - 100;
      const idx = distances.indexOf(target);
      const tAt = idx >= 0 ? predicted[idx] : interp(target, xs, ys);
      result.backHalf100 = goal - tAt;
    }

    const target50 = totalDistance - 50;
    const idx50 = distances.indexOf(target50);
    const tAt50 = idx50 >= 0 ? predicted[idx50] : interp(target50, xs, ys);
    result.backHalf50 = goal - tAt50;
  }

  return result;
}
