import { getEventManifest } from "./lib/events";
import Predictor from "./predictor";

// Server Component: reads public/csv_data at build time to list the available
// events, then hands the manifest to the client UI. The CSVs themselves are
// fetched on demand in the browser as static assets — no backend.
export default async function Home() {
  const manifest = await getEventManifest();
  return <Predictor manifest={manifest} />;
}
