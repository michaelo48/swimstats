"use client";

import { useMemo, useRef, useState } from "react";
import type { CourseGroup } from "./lib/events";
import {
  type EventData,
  type Prediction,
  formatTime,
  loadEvent,
  predict,
} from "./lib/predictor";

interface LoadedEvent {
  label: string;
  course: string;
  data: EventData;
}

export default function Predictor({ manifest }: { manifest: CourseGroup[] }) {
  const [courseIdx, setCourseIdx] = useState(0);
  const [eventId, setEventId] = useState<string>("");
  const [event, setEvent] = useState<LoadedEvent | null>(null);
  const [loading, setLoading] = useState(false);
  const [goalSeconds, setGoalSeconds] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bumped on each selection so stale fetches (fast switching) are ignored.
  const requestId = useRef(0);

  const course = manifest[courseIdx];

  function selectCourse(idx: number) {
    setCourseIdx(idx);
    setEventId("");
    setEvent(null);
    setError(null);
    requestId.current++;
  }

  // Fetch + parse the selected event's CSV on demand (static asset, no backend).
  async function selectEvent(id: string) {
    setEventId(id);
    const entry = manifest[courseIdx]?.events.find((e) => e.id === id) ?? null;
    const reqId = ++requestId.current;
    setEvent(null);
    setError(null);
    if (!entry) return;

    setLoading(true);
    try {
      const res = await fetch(entry.url);
      if (!res.ok) throw new Error(`Couldn't load ${entry.url} (${res.status})`);
      const data = loadEvent(await res.text());
      if (reqId === requestId.current) {
        setEvent({ label: entry.name, course: manifest[courseIdx].label, data });
      }
    } catch (e) {
      if (reqId === requestId.current) {
        setEvent(null);
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (reqId === requestId.current) setLoading(false);
    }
  }

  const prediction: Prediction | null = useMemo(() => {
    if (!event || goalSeconds === null) return null;
    try {
      return predict(event.data, goalSeconds);
    } catch {
      return null;
    }
  }, [event, goalSeconds]);

  return (
    <div className="flex flex-1 flex-col items-center bg-gradient-to-b from-sky-50 to-cyan-100 px-4 py-10 text-slate-800 dark:from-slate-950 dark:to-cyan-950 dark:text-slate-100">
      <main className="flex w-full max-w-3xl flex-col gap-8">
        <header className="text-center">
          <h1 className="text-4xl font-bold tracking-tight text-cyan-700 dark:text-cyan-300">
            🏊 Split Predictor
          </h1>
          <p className="mt-2 text-slate-600 dark:text-slate-400">
            Pick an event, name a goal time, and it&rsquo;ll model the splits you
            need to hit — fitted from historical results. Runs entirely in your
            browser.
          </p>
        </header>

        {/* Step 1 — choose an event */}
        <section className="rounded-2xl bg-white/80 p-6 shadow-sm ring-1 ring-cyan-100 backdrop-blur dark:bg-slate-900/70 dark:ring-cyan-900">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-cyan-600 dark:text-cyan-400">
            1. Choose an event
          </h2>
          {manifest.length === 0 ? (
            <p className="text-sm text-slate-500">
              No events found in <code className="font-mono">public/csv_data</code>.
            </p>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row">
              <label className="flex flex-1 flex-col gap-1 text-sm">
                <span className="text-slate-500 dark:text-slate-400">Course</span>
                <select
                  value={courseIdx}
                  onChange={(e) => selectCourse(Number(e.target.value))}
                  className="rounded-xl border border-cyan-200 bg-white px-3 py-2 outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-200 dark:border-cyan-800 dark:bg-slate-950"
                >
                  {manifest.map((c, i) => (
                    <option key={c.course} value={i}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-1 flex-col gap-1 text-sm">
                <span className="text-slate-500 dark:text-slate-400">Event</span>
                <select
                  value={eventId}
                  onChange={(e) => selectEvent(e.target.value)}
                  className="rounded-xl border border-cyan-200 bg-white px-3 py-2 outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-200 dark:border-cyan-800 dark:bg-slate-950"
                >
                  <option value="">Select an event…</option>
                  {course?.events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {error && (
            <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">
              {error}
            </p>
          )}

          {loading && (
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
              Loading splits…
            </p>
          )}

          {event && !loading && (
            <p className="mt-4 rounded-lg bg-cyan-50 px-3 py-2 text-sm text-cyan-800 dark:bg-cyan-950/50 dark:text-cyan-200">
              <strong>{event.label}</strong> · {event.course} —{" "}
              {event.data.finals.length} historical swims, splits at{" "}
              {event.data.distances.join(", ")}m.
            </p>
          )}
        </section>

        {/* Step 2 — goal time */}
        <section className="rounded-2xl bg-white/80 p-6 shadow-sm ring-1 ring-cyan-100 backdrop-blur dark:bg-slate-900/70 dark:ring-cyan-900">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-cyan-600 dark:text-cyan-400">
            2. Enter a goal time
          </h2>
          <div className="flex justify-center">
            <SegmentedTimeInput disabled={!event} onChange={setGoalSeconds} />
          </div>
        </section>

        {/* Step 3 — results */}
        {prediction && <Results prediction={prediction} />}
      </main>

      <footer className="mt-10 text-center text-xs text-slate-400">
        Linear-regression model ported from{" "}
        <span className="font-mono">Split Predictor.py</span>. For training
        guidance only.
      </footer>
    </div>
  );
}

function SegmentedTimeInput({
  disabled,
  onChange,
}: {
  disabled: boolean;
  onChange: (seconds: number | null) => void;
}) {
  const [mm, setMm] = useState("");
  const [ss, setSs] = useState("");
  const [cs, setCs] = useState("");
  const ssRef = useRef<HTMLInputElement>(null);
  const csRef = useRef<HTMLInputElement>(null);

  function emit(m: string, s: string, c: string) {
    if (!m && !s && !c) {
      onChange(null);
      return;
    }
    const mins = parseInt(m || "0", 10);
    const secs = parseInt(s || "0", 10);
    // The hundredths field reads left-to-right, so "5" means .50, "53" means .53.
    const hund = c ? parseInt(c.padEnd(2, "0"), 10) : 0;
    const total = mins * 60 + secs + hund / 100;
    onChange(total > 0 ? total : null);
  }

  function handle(
    part: "m" | "s" | "c",
    raw: string,
    max: number,
    setter: (v: string) => void,
    advanceTo: { current: HTMLInputElement | null } | null,
  ) {
    let digits = raw.replace(/\D/g, "").slice(0, 2);
    if (digits !== "" && Number(digits) > max) digits = String(max);
    setter(digits);
    const next = { m: mm, s: ss, c: cs };
    next[part] = digits;
    emit(next.m, next.s, next.c);
    if (digits.length === 2 && advanceTo?.current) advanceTo.current.focus();
  }

  const inputCls =
    "w-16 bg-transparent text-center font-mono text-3xl tabular-nums text-slate-800 outline-none placeholder:text-slate-300 disabled:cursor-not-allowed dark:text-slate-100 dark:placeholder:text-slate-600";
  const sepCls = "pt-1 font-mono text-3xl text-slate-300 dark:text-slate-600";
  const capCls =
    "mt-1 text-[10px] font-semibold uppercase tracking-widest text-slate-400";

  return (
    <div
      className={`inline-flex items-start gap-1 rounded-xl border border-cyan-200 bg-white px-5 py-3 transition focus-within:border-cyan-500 focus-within:ring-2 focus-within:ring-cyan-200 dark:border-cyan-800 dark:bg-slate-950 ${
        disabled ? "opacity-50" : ""
      }`}
    >
      <div className="flex flex-col items-center">
        <input
          inputMode="numeric"
          placeholder="MM"
          value={mm}
          disabled={disabled}
          onFocus={(e) => e.target.select()}
          onChange={(e) => handle("m", e.target.value, 99, setMm, ssRef)}
          className={inputCls}
          aria-label="minutes"
        />
        <span className={capCls}>min</span>
      </div>
      <span className={sepCls}>:</span>
      <div className="flex flex-col items-center">
        <input
          ref={ssRef}
          inputMode="numeric"
          placeholder="SS"
          value={ss}
          disabled={disabled}
          onFocus={(e) => e.target.select()}
          onChange={(e) => handle("s", e.target.value, 59, setSs, csRef)}
          className={inputCls}
          aria-label="seconds"
        />
        <span className={capCls}>sec</span>
      </div>
      <span className={sepCls}>.</span>
      <div className="flex flex-col items-center">
        <input
          ref={csRef}
          inputMode="numeric"
          placeholder="HH"
          value={cs}
          disabled={disabled}
          onFocus={(e) => e.target.select()}
          onChange={(e) => handle("c", e.target.value, 99, setCs, null)}
          className={inputCls}
          aria-label="hundredths"
        />
        <span className={capCls}>1/100</span>
      </div>
    </div>
  );
}

function Results({ prediction }: { prediction: Prediction }) {
  const { goal, totalDistance, rows, pace100, backHalf100, backHalf50 } =
    prediction;

  return (
    <section className="rounded-2xl bg-white/90 p-6 shadow-sm ring-1 ring-cyan-100 dark:bg-slate-900/80 dark:ring-cyan-900">
      <div className="mb-4 flex items-baseline justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-cyan-600 dark:text-cyan-400">
          Predicted race plan
        </h2>
        <span className="font-mono text-2xl font-bold text-cyan-700 dark:text-cyan-300">
          {formatTime(goal)}
          <span className="ml-2 text-sm font-normal text-slate-500">
            {totalDistance}m
          </span>
        </span>
      </div>

      <div className="overflow-hidden rounded-xl ring-1 ring-cyan-100 dark:ring-cyan-900">
        <table className="w-full text-right font-mono text-sm">
          <thead className="bg-cyan-600 text-white">
            <tr>
              <th className="px-4 py-2 text-left font-semibold">Split</th>
              <th className="px-4 py-2 font-semibold">Cumulative</th>
              <th className="px-4 py-2 font-semibold">Lap</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr
                key={r.distance}
                className={
                  i % 2 === 0
                    ? "bg-white dark:bg-slate-900"
                    : "bg-cyan-50/60 dark:bg-slate-800/60"
                }
              >
                <td className="px-4 py-2 text-left text-slate-600 dark:text-slate-300">
                  {r.distance}m
                </td>
                <td className="px-4 py-2 font-semibold">
                  {formatTime(r.cumulative)}
                </td>
                <td className="px-4 py-2">
                  {formatTime(r.lap)}
                  <span className="ml-1 text-xs text-slate-400">
                    ({r.lapDistance}m)
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {(pace100 !== undefined ||
        backHalf100 !== undefined ||
        backHalf50 !== undefined) && (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {pace100 !== undefined && (
            <StatCard label="Avg pace / 100m" value={formatTime(pace100)} />
          )}
          {backHalf100 !== undefined && (
            <StatCard label="Back-half 100m" value={formatTime(backHalf100)} />
          )}
          {backHalf50 !== undefined && (
            <StatCard label="Back-half 50m" value={formatTime(backHalf50)} />
          )}
        </div>
      )}
    </section>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-cyan-50 px-4 py-3 text-center dark:bg-cyan-950/40">
      <div className="text-xs uppercase tracking-wide text-cyan-600 dark:text-cyan-400">
        {label}
      </div>
      <div className="mt-1 font-mono text-lg font-bold text-cyan-800 dark:text-cyan-200">
        {value}
      </div>
    </div>
  );
}
