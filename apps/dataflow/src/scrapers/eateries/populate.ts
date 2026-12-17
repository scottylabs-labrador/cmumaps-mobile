import type { Database } from "@cmumaps/db";
import { eatery, node, room } from "@cmumaps/db/schema";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import { type EateryTarget, eateryMenuUrls, eateryTargets } from "./targets.ts";
import { fetchEateries, type ScrapedEatery } from "./source.ts";

// An outside pin that is farther than this from every outside node is a mapping mistake.
const MAX_OUTSIDE_METERS = 30;

type Row = typeof eatery.$inferInsert;

export interface PopulateResult {
  rows: Row[];
  omitted: string[];
  exitCode: 0 | 1;
}

const key = (buildingCode: string, floorLevel: string, name: string) =>
  JSON.stringify([buildingCode, floorLevel, name]);

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

async function resolveRooms(tx: Tx, targets: Iterable<EateryTarget>) {
  const wanted = new Map<string, { buildingCode: string; floorLevel: string; name: string }>();
  for (const target of targets) {
    if ("outside" in target) continue;
    wanted.set(key(target.buildingCode, target.floorLevel, target.room), {
      buildingCode: target.buildingCode,
      floorLevel: target.floorLevel,
      name: target.room,
    });
  }
  const found = new Map<string, string[]>();
  if (!wanted.size) return found;
  const matches = await tx
    .select({
      roomId: room.roomId,
      buildingCode: room.buildingCode,
      floorLevel: room.floorLevel,
      name: room.name,
    })
    .from(room)
    .where(
      or(
        ...[...wanted.values()].map((w) =>
          and(
            eq(room.buildingCode, w.buildingCode),
            eq(room.floorLevel, w.floorLevel),
            eq(room.name, w.name),
          ),
        ),
      ),
    );
  for (const match of matches) {
    const id = key(match.buildingCode ?? "", match.floorLevel ?? "", match.name);
    found.set(id, [...(found.get(id) ?? []), match.roomId]);
  }
  return found;
}

async function nearestOutsideNode(tx: Tx, latitude: number, longitude: number) {
  const meters = sql<number>`sqrt(power((${node.latitude} - ${latitude}) * 111000, 2) + power((${node.longitude} - ${longitude}) * 84500, 2))`;
  const [nearest] = await tx
    .select({ nodeId: node.nodeId, meters })
    .from(node)
    .where(isNull(node.buildingCode))
    .orderBy(meters)
    .limit(1);
  return nearest && nearest.meters <= MAX_OUTSIDE_METERS ? nearest.nodeId : null;
}

/**
 * Replace the Eatery table with every scraped eatery that has a valid map target.
 *
 * Eateries without a mapping, or whose Room no longer resolves to exactly one Room, are left
 * out, listed in `omitted`, and make `exitCode` 1. Valid rows are still committed. A source
 * failure throws before the table is touched.
 */
export async function populateEateries(
  db: Database,
  {
    scrape = fetchEateries,
    targets = eateryTargets,
    menuUrls = eateryMenuUrls,
    dryRun = false,
  }: {
    scrape?: () => Promise<ScrapedEatery[]>;
    targets?: ReadonlyMap<number, EateryTarget>;
    menuUrls?: ReadonlyMap<number, string>;
    dryRun?: boolean;
  } = {},
): Promise<PopulateResult> {
  const listings = await scrape();
  if (
    listings.length === 0 ||
    new Set(listings.map((listing) => listing.conceptId)).size !== listings.length
  ) {
    throw new Error("Expected a nonempty dining list with distinct concept IDs");
  }
  const scrapedAt = new Date();
  return db.transaction(async (tx) => {
    // Hold the map tables still, so a map refill cannot commit between validation and the write.
    await tx.execute(sql`LOCK TABLE ${room}, ${node} IN SHARE MODE`);
    if (!dryRun) await tx.execute(sql`LOCK TABLE ${eatery} IN SHARE ROW EXCLUSIVE MODE`);

    const rooms = await resolveRooms(tx, targets.values());
    const rows: Row[] = [];
    const omitted: string[] = [];
    for (const listing of listings) {
      const label = `${listing.conceptId} (${listing.name})`;
      const target = targets.get(listing.conceptId);
      let destination: Pick<Row, "roomId" | "nodeId"> | null = null;
      if (!target) {
        omitted.push(`${label}: no map target`);
      } else if ("outside" in target) {
        const nodeId = await nearestOutsideNode(
          tx,
          target.outside.latitude,
          target.outside.longitude,
        );
        if (nodeId) destination = { roomId: null, nodeId };
        else omitted.push(`${label}: no outside node within ${MAX_OUTSIDE_METERS} m`);
      } else {
        const name = `${target.buildingCode} ${target.floorLevel} / ${target.room}`;
        const ids = rooms.get(key(target.buildingCode, target.floorLevel, target.room)) ?? [];
        const [roomId] = ids;
        if (ids.length === 1 && roomId) destination = { roomId, nodeId: null };
        else
          omitted.push(`${label}: ${ids.length === 0 ? "no Room" : "several Rooms"} for ${name}`);
      }
      if (destination) {
        const menuUrl = listing.menuUrl ?? menuUrls.get(listing.conceptId) ?? null;
        rows.push({ ...listing, ...destination, menuUrl, scrapedAt });
      }
    }
    if (!dryRun) {
      await tx.delete(eatery);
      if (rows.length) await tx.insert(eatery).values(rows);
    }
    return { rows, omitted, exitCode: omitted.length ? 1 : 0 };
  });
}

if (import.meta.main) {
  const { db } = await import("@cmumaps/db/client");
  try {
    const dryRun = process.argv.includes("--dry-run");
    const { rows, omitted, exitCode } = await populateEateries(db, { dryRun });
    if (dryRun) console.log(JSON.stringify({ rows, omitted }, null, 2));
    else console.log(`Populated ${rows.length} eateries; omitted ${omitted.length}`);
    for (const message of omitted) console.error(`Omitted ${message}`);
    process.exitCode = exitCode;
  } finally {
    await db.$client.end();
  }
}
