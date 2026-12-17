import { createDb, type Database } from "@cmumaps/db";
import { building, eatery, floor, node, room } from "@cmumaps/db/schema";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vite-plus/test";
import { populateEateries } from "./populate.ts";
import type { ScrapedEatery } from "./source.ts";
import type { EateryTarget } from "./targets.ts";

// These tests use a throwaway database on a real PostgreSQL server, so the constraints and
// locking are the real ones. Set TEST_POSTGRES_URL to use a server other than the local default.
// They are skipped when no server is reachable.
const serverUrl =
  process.env["TEST_POSTGRES_URL"] ??
  "postgresql://postgres:donotuseinprod@localhost:5432/postgres";
const testDatabase = `cmumaps_eateries_${process.pid}_${Date.now()}`;

async function connect() {
  const admin = createDb(serverUrl);
  try {
    await admin.execute(sql`select 1`);
    return admin;
  } catch {
    await admin.$client.end().catch(() => undefined);
    return null;
  }
}

const admin = await connect();
if (!admin) console.warn("Skipping eatery database tests: no PostgreSQL server is reachable");

let db: Database;

const withDatabase = (name: string) => {
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  return url.href;
};

beforeAll(async () => {
  if (!admin) return;
  await admin.execute(sql.raw(`CREATE DATABASE "${testDatabase}"`));
  db = createDb(withDatabase(testDatabase));
  await migrate(db, {
    migrationsFolder: new URL("../../../../../packages/db/drizzle", import.meta.url).pathname,
  });
});

afterAll(async () => {
  if (!admin) return;
  await db.$client.end();
  await admin.execute(sql.raw(`DROP DATABASE IF EXISTS "${testDatabase}" WITH (FORCE)`));
  await admin.$client.end();
});

const point = { labelLatitude: 40.44, labelLongitude: -79.94 };

async function seedMap(rooms: [buildingCode: string, floorLevel: string, name: string][]) {
  await db.execute(sql`TRUNCATE TABLE "Building", "Floor", "Room", "Node", "Eatery" CASCADE`);
  const buildings = [...new Set(rooms.map(([code]) => code))];
  await db
    .insert(building)
    .values(
      buildings.map((buildingCode) => ({ buildingCode, name: buildingCode, shape: [], ...point })),
    );
  const floors = [...new Set(rooms.map(([code, level]) => `${code}/${level}`))];
  await db.insert(floor).values(
    floors.map((entry) => {
      const [buildingCode = "", floorLevel = ""] = entry.split("/");
      return {
        buildingCode,
        floorLevel,
        isDefault: true,
        centerX: 0,
        centerY: 0,
        centerLatitude: 40.44,
        centerLongitude: -79.94,
        scale: 1,
        angle: 0,
      };
    }),
  );
  await db.insert(room).values(
    rooms.map(([buildingCode, floorLevel, name], index) => ({
      roomId: `room-${index}`,
      name,
      type: "Dining",
      polygon: [],
      buildingCode,
      floorLevel,
      ...point,
    })),
  );
}

const listing = (conceptId: number, name = `Eatery ${conceptId}`): ScrapedEatery => ({
  conceptId,
  name,
  location: "Somewhere",
  description: null,
  imageUrl: null,
  menuUrl: null,
  hours: [{ start: 1_000, end: 2_000 }],
});

const at = (buildingCode: string, floorLevel: string, name: string): EateryTarget => ({
  buildingCode,
  floorLevel,
  room: name,
});

const stored = async () =>
  (await db.select().from(eatery).orderBy(eatery.conceptId)).map(
    ({ conceptId, roomId, nodeId }) => ({ conceptId, roomId, nodeId }),
  );

describe.skipIf(!admin)("populateEateries", () => {
  beforeEach(() =>
    seedMap([
      ["CUC", "2", "233"],
      ["TEP", "2", "2016"],
    ]),
  );

  const targets = new Map<number, EateryTarget>([
    [1, at("CUC", "2", "233")],
    [2, at("TEP", "2", "2016")],
  ]);

  test("stores every eatery and lets eateries share a Room", async () => {
    const shared = new Map(targets).set(3, at("CUC", "2", "233"));
    const result = await populateEateries(db, {
      scrape: async () => [listing(1), listing(2), listing(3)],
      targets: shared,
    });
    expect(result).toMatchObject({ omitted: [], exitCode: 0 });
    expect(await stored()).toEqual([
      { conceptId: 1, roomId: "room-0", nodeId: null },
      { conceptId: 2, roomId: "room-1", nodeId: null },
      { conceptId: 3, roomId: "room-0", nodeId: null },
    ]);
    const [row] = await db.select().from(eatery).where(eq(eatery.conceptId, 1));
    expect(row?.hours).toEqual([{ start: 1_000, end: 2_000 }]);
    expect(row?.scrapedAt).toBeInstanceOf(Date);
  });

  test("fills a missing menu link from the override, but never replaces a published one", async () => {
    const menuUrls = new Map([
      [1, "https://override.example/1.pdf"],
      [2, "https://override.example/2.pdf"],
    ]);
    await populateEateries(db, {
      scrape: async () => [listing(1), { ...listing(2), menuUrl: "https://cmu.example/2.pdf" }],
      targets,
      menuUrls,
    });
    const menus = await db.select({ id: eatery.conceptId, menu: eatery.menuUrl }).from(eatery);
    expect(menus.toSorted((a, b) => a.id - b.id)).toEqual([
      { id: 1, menu: "https://override.example/1.pdf" },
      { id: 2, menu: "https://cmu.example/2.pdf" },
    ]);
  });

  test("commits the valid eateries and exits 1 when some cannot be placed", async () => {
    // Concept 2 maps to a Room the new floorplan removed. Concept 3 was never mapped.
    const removed = new Map(targets).set(2, at("TEP", "2", "2999"));
    const result = await populateEateries(db, {
      scrape: async () => [listing(1), listing(2, "Taqueria"), listing(3, "New Place")],
      targets: removed,
    });
    expect(result.exitCode).toBe(1);
    expect(result.omitted).toEqual([
      "2 (Taqueria): no Room for TEP 2 / 2999",
      "3 (New Place): no map target",
    ]);
    expect(await stored()).toEqual([{ conceptId: 1, roomId: "room-0", nodeId: null }]);
  });

  test("replaces earlier rows, so retired and unplaceable eateries disappear", async () => {
    await populateEateries(db, { scrape: async () => [listing(1), listing(2)], targets });
    const result = await populateEateries(db, { scrape: async () => [listing(2)], targets });
    expect(result.exitCode).toBe(0);
    expect(await stored()).toEqual([{ conceptId: 2, roomId: "room-1", nodeId: null }]);

    // Nothing placeable: the table empties and the run still fails.
    const none = await populateEateries(db, {
      scrape: async () => [listing(9)],
      targets,
    });
    expect(none.exitCode).toBe(1);
    expect(await stored()).toEqual([]);
  });

  test("rerunning after the mapping is fixed fills in the missing eatery", async () => {
    const scrape = async () => [listing(1), listing(3)];
    const first = await populateEateries(db, { scrape, targets });
    expect(first.exitCode).toBe(1);
    const second = await populateEateries(db, {
      scrape,
      targets: new Map(targets).set(3, at("TEP", "2", "2016")),
    });
    expect(second.exitCode).toBe(0);
    expect((await stored()).map((row) => row.conceptId)).toEqual([1, 3]);
  });

  test("leaves earlier rows alone when the source fails or looks wrong", async () => {
    await populateEateries(db, { scrape: async () => [listing(1)], targets });
    await expect(
      populateEateries(db, { scrape: () => Promise.reject(new Error("HTTP 503")), targets }),
    ).rejects.toThrow("HTTP 503");
    await expect(populateEateries(db, { scrape: async () => [], targets })).rejects.toThrow(
      "nonempty dining list",
    );
    await expect(
      populateEateries(db, { scrape: async () => [listing(1), listing(1)], targets }),
    ).rejects.toThrow("distinct concept IDs");
    expect(await stored()).toEqual([{ conceptId: 1, roomId: "room-0", nodeId: null }]);
  });

  test("a dry run reports the result without writing", async () => {
    const result = await populateEateries(db, {
      scrape: async () => [listing(1), listing(3)],
      targets,
      dryRun: true,
    });
    expect(result.rows.map((row) => row.conceptId)).toEqual([1]);
    expect(result.exitCode).toBe(1);
    expect(await stored()).toEqual([]);
  });

  test("omits an eatery whose key names more than one Room", async () => {
    await seedMap([
      ["CUC", "2", "233"],
      ["CUC", "2", "233"],
    ]);
    const result = await populateEateries(db, { scrape: async () => [listing(1)], targets });
    expect(result.omitted).toEqual(["1 (Eatery 1): several Rooms for CUC 2 / 233"]);
    expect(await stored()).toEqual([]);
  });

  describe("outside targets", () => {
    const truck = new Map<number, EateryTarget>([
      [6, { outside: { latitude: 40.4427718, longitude: -79.9414776 } }],
    ]);

    test("points at the nearest outside node, ignoring nodes inside buildings", async () => {
      await db.insert(node).values([
        { nodeId: "near", latitude: 40.4427646, longitude: -79.9414597 },
        { nodeId: "far", latitude: 40.443, longitude: -79.941 },
        // Closest of all, but inside a building.
        {
          nodeId: "inside",
          latitude: 40.4427718,
          longitude: -79.9414776,
          buildingCode: "CUC",
          floorLevel: "2",
        },
      ]);
      const result = await populateEateries(db, {
        scrape: async () => [listing(6)],
        targets: truck,
      });
      expect(result.exitCode).toBe(0);
      expect(await stored()).toEqual([{ conceptId: 6, roomId: null, nodeId: "near" }]);
    });

    test("omits the eatery when no outside node is close enough", async () => {
      await db.insert(node).values({ nodeId: "far", latitude: 40.45, longitude: -79.9 });
      const result = await populateEateries(db, {
        scrape: async () => [listing(6, "Truck")],
        targets: truck,
      });
      expect(result.exitCode).toBe(1);
      expect(result.omitted).toEqual(["6 (Truck): no outside node within 30 m"]);
      expect(await stored()).toEqual([]);
    });
  });

  describe("integrity", () => {
    test("every eatery needs exactly one existing target", async () => {
      const base = { name: "X", location: "Y", hours: [], scrapedAt: new Date() };
      await expect(
        db.insert(eatery).values({ ...base, conceptId: 1, roomId: "missing-room" }),
      ).rejects.toThrow();
      await expect(db.insert(eatery).values({ ...base, conceptId: 2 })).rejects.toThrow();
      await expect(
        db
          .insert(eatery)
          .values({ ...base, conceptId: 3, roomId: "room-0", nodeId: "missing-node" }),
      ).rejects.toThrow();
    });

    test("a Room that an eatery points at cannot be deleted on its own", async () => {
      await populateEateries(db, { scrape: async () => [listing(1)], targets });
      await expect(db.delete(room).where(eq(room.roomId, "room-0"))).rejects.toThrow();
    });

    test("the map refill's truncate clears eateries, and the next populate restores them", async () => {
      await populateEateries(db, { scrape: async () => [listing(1)], targets });
      await db.execute(sql`TRUNCATE TABLE "Building", "Floor", "Room", "Node" CASCADE`);
      expect(await stored()).toEqual([]);
      await seedMap([
        ["CUC", "2", "233"],
        ["TEP", "2", "2016"],
      ]);
      const result = await populateEateries(db, { scrape: async () => [listing(1)], targets });
      expect(result.exitCode).toBe(0);
      expect(await stored()).toEqual([{ conceptId: 1, roomId: "room-0", nodeId: null }]);
    });
  });
});
