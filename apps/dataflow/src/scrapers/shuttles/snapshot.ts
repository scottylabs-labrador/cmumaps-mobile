import { Buffer } from "node:buffer";
import { SHUTTLES_KEY } from "../../schemas/shuttles.ts";
import { createS3Client, readS3Env } from "../../utils/s3.ts";
import { postSlackFailure } from "../../utils/slack.ts";
import { parseShuttleStaticFeed } from "./staticFeed.ts";

const staticFeedUrl =
  "https://cmu.tripshot.com/v2/gtfs.zip?regionId=CA558DDC-D7F2-4B48-9CAC-DEEA1134F820";
const maxZipBytes = 16 * 1024 * 1024;

export async function fetchShuttleStaticZip(
  request: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<Uint8Array> {
  const response = await request(staticFeedUrl, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(`Cannot download TripShot static feed: HTTP ${response.status}`);
  }

  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > maxZipBytes) throw new Error("TripShot static feed exceeds the download limit");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

type SnapshotStore = Pick<ReturnType<typeof createS3Client>, "writeJson" | "readBytes">;

export async function publishShuttles(
  { writeJson, readBytes }: SnapshotStore,
  download = fetchShuttleStaticZip,
) {
  const snapshot = parseShuttleStaticFeed(await download());
  const body = JSON.stringify(snapshot);
  await writeJson(SHUTTLES_KEY, body);
  const uploaded = await readBytes(SHUTTLES_KEY);
  if (!Buffer.from(uploaded).equals(Buffer.from(body))) {
    throw new Error(`Read-back verification failed for ${SHUTTLES_KEY}`);
  }
  return { routes: snapshot.routes.length, stops: snapshot.stops.length };
}

if (import.meta.main) {
  try {
    const { routes, stops } = await publishShuttles(createS3Client(readS3Env()));
    console.log(`Published and verified ${routes} routes and ${stops} stops in ${SHUTTLES_KEY}`);
  } catch (error) {
    await postSlackFailure("@cmumaps/shuttles", 1, error);
    throw error;
  }
}
