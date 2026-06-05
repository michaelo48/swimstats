# Split Predictor (Python CLI)

The original command-line tool this project's web UI is built on. It fits one
linear regression per split column against the final time, then predicts the
splits needed for a goal time.

## Run it

```bash
pip install numpy
python python/split_predictor.py
```

It looks for event CSVs under `python/CSV-data/<course>/<event>.csv`. Each CSV
needs a `time` column plus split columns named `split_50m`, `split_100m`, … and
relay files (anything with "relay" in the name) are skipped.

## Web version

The same model is ported to TypeScript and runs entirely in the browser — no
backend, no Python needed:

- `app/lib/predictor.ts` — the ported model (parse/format times, CSV parsing,
  per-column regression, monotonic enforcement, back-half splits).
- `app/lib/events.ts` — reads `public/csv_data/<course>/*.csv` at build time and
  builds the course/event menu (relays skipped, same as this script).
- `app/page.tsx` — Server Component that passes the event menu to the UI.
- `app/predictor.tsx` — the client UI; fetches the selected event's CSV as a
  static asset on demand and shows the predicted splits.

The web app reads its data from `public/csv_data/` (the same CSVs this script
reads from `CSV-data/`). Run it with `npm run dev`.
