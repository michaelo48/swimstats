from __future__ import annotations

import csv
import re
import sys
from pathlib import Path

import numpy as np


CSV_ROOT = Path(__file__).resolve().parent / "CSV-data"


def parse_time(text: str) -> float | None:
    """Parse a swim time like '00:04:17.91', '4:17.91', '23.45' into seconds."""
    text = text.strip()
    if not text or text.upper() == "NT":
        return None
    parts = text.split(":")
    try:
        if len(parts) == 3:
            h, m, s = parts
            return int(h) * 3600 + int(m) * 60 + float(s)
        if len(parts) == 2:
            m, s = parts
            return int(m) * 60 + float(s)
        return float(parts[0])
    except ValueError:
        return None


def format_time(seconds: float) -> str:
    if seconds < 60:
        return f"{seconds:.2f}"
    minutes = int(seconds // 60)
    rem = seconds - minutes * 60
    return f"{minutes}:{rem:05.2f}"


def list_events() -> list[Path]:
    files: list[Path] = []
    for course_dir in sorted(CSV_ROOT.iterdir()):
        if course_dir.is_dir():
            for csv_path in sorted(course_dir.glob("*.csv")):
                if "relay" in csv_path.stem.lower():
                    continue
                files.append(csv_path)
    return files


def choose_event() -> Path:
    files = list_events()
    if not files:
        print(f"No CSV files found under {CSV_ROOT}", file=sys.stderr)
        sys.exit(1)

    print("\nAvailable events:")
    for i, f in enumerate(files, 1):
        print(f"  {i:>3}. {f.parent.name} / {f.stem}")

    while True:
        choice = input("\nPick an event by number: ").strip()
        try:
            idx = int(choice)
            if 1 <= idx <= len(files):
                return files[idx - 1]
        except ValueError:
            pass
        print("Invalid choice, try again.")


def load_event(path: Path) -> tuple[list[int], np.ndarray, np.ndarray]:
    """Return (split_distances, final_times, split_matrix) where split_matrix[i, j]
    is the time for swim i at split_distances[j]. Rows with any missing value dropped."""
    with path.open(newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        rows = list(reader)
        fieldnames = reader.fieldnames or []

    split_cols = [c for c in fieldnames if c.startswith("split_")]
    distances = [int(re.match(r"split_(\d+)m", c).group(1)) for c in split_cols]

    finals: list[float] = []
    splits: list[list[float]] = []
    for row in rows:
        t = parse_time(row.get("time", ""))
        if t is None:
            continue
        split_vals = [parse_time(row.get(c, "")) for c in split_cols]
        if any(v is None for v in split_vals):
            continue
        finals.append(t)
        splits.append(split_vals)

    if not finals:
        raise ValueError(f"No usable rows in {path.name}")

    return distances, np.array(finals), np.array(splits)


def fit_and_predict(finals: np.ndarray, splits: np.ndarray, goal: float) -> np.ndarray:
    """Fit one linear regression per split column on final time, then predict at goal."""
    predicted = np.empty(splits.shape[1])
    for j in range(splits.shape[1]):
        slope, intercept = np.polyfit(finals, splits[:, j], 1)
        predicted[j] = slope * goal + intercept
    # Enforce monotonic non-decreasing predictions
    for j in range(1, len(predicted)):
        if predicted[j] < predicted[j - 1]:
            predicted[j] = predicted[j - 1]
    return predicted


def summarize(distances: list[int], predicted: np.ndarray, goal: float) -> None:
    total_distance = distances[-1]

    print()
    print(f"  Goal time: {format_time(goal)}  ({total_distance}m)")
    print()
    print(f"  {'Split':>8}  {'Cumulative':>12}  {'Lap':>8}")
    print(f"  {'-'*8}  {'-'*12}  {'-'*8}")

    prev_cum = 0.0
    prev_dist = 0
    for dist, cum in zip(distances, predicted):
        lap = cum - prev_cum
        lap_dist = dist - prev_dist
        print(f"  {dist:>6}m  {format_time(cum):>12}  {format_time(lap):>8}  ({lap_dist}m)")
        prev_cum = cum
        prev_dist = dist

    if total_distance > 50:
        print()
        pace_100 = goal / total_distance * 100
        print(f"  Average pace per 100m: {format_time(pace_100)}")

        if total_distance >= 100:
            target = total_distance - 100
            if target in distances:
                t_at_target = predicted[distances.index(target)]
            else:
                t_at_target = np.interp(target, [0] + distances, [0.0] + list(predicted))
            backend_100 = goal - t_at_target
            print(f"  Back-half 100m:        {format_time(backend_100)}")

        target = total_distance - 50
        if target in distances:
            t_at_target = predicted[distances.index(target)]
        else:
            t_at_target = np.interp(target, [0] + distances, [0.0] + list(predicted))
        backend_50 = goal - t_at_target
        print(f"  Back-half 50m:         {format_time(backend_50)}")

    print()


def main() -> int:
    event_path = choose_event()
    print(f"\nSelected: {event_path.parent.name} / {event_path.stem}")

    try:
        distances, finals, splits = load_event(event_path)
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    if not distances:
        print("This event has no split columns to model.", file=sys.stderr)
        return 1

    print(f"({len(finals)} historical swims, splits at {distances}m)")

    while True:
        goal_text = input("\nEnter goal time (e.g. 1:48.50 or 22.30, blank to quit): ").strip()
        if not goal_text:
            return 0
        goal = parse_time(goal_text)
        if goal is None or goal <= 0:
            print("Could not parse that time.")
            continue

        predicted = fit_and_predict(finals, splits, goal)
        summarize(distances, predicted, goal)


if __name__ == "__main__":
    raise SystemExit(main())
