import { createDb, type Database } from "@cmumaps/db";
import { alias, building, eatery, edge, floor, node, poi, printer, room } from "@cmumaps/db/schema";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { buildEateryRows } from "./eateries.ts";
import type { EateryTarget } from "../scrapers/eateries/targets.ts";
import { buildRows, rebuildMap, type Rows } from "./populate.ts";
import type { FloorplanFiles } from "./s3.ts";
import { syncMap } from "./sync.ts";

const point = { latitude: 40.44, longitude: -79.94 };
const targets: ReadonlyMap<number, EateryTarget> = new Map([
  [1, { outside: point }],
  [2, { buildingCode: "TEST", floorLevel: "1", room: "101" }],
]);
const listings = [1, 2].map((conceptId) => ({
  conceptId,
  name: `Eatery ${conceptId}`,
  location: "Test",
  description: null,
  imageUrl: null,
  menuUrl: null,
  schedule: { "2026-12-20": [{ start: 1000, end: 2000 }] },
}));

function fixture(): FloorplanFiles {
  const placement = { localCenter: { x: 0, y: 0 }, geoCenter: point, scale: 1, angle: 0 };
  return {
    buildings: {
      TEST: {
        name: "Test",
        osmId: "1",
        floors: ["1", "2"],
        defaultFloor: "1",
        labelPosition: point,
        shapes: [],
        hitbox: null,
      },
    },
    placements: { TEST: { "1": placement, "2": placement } },
    floorplans: {
      TEST: {
        "1": {
          "101": {
            type: "Room",
            labelPosition: point,
            coordinates: [],
            aliases: ["New name", "Obsolete alias"],
            displayAlias: "Old name",
          },
        },
      },
    },
    graph: {
      pinned: {
        id: "pinned",
        coordinate: point,
        floor: { buildingCode: "outside", level: "0" },
        neighbors: { indoor: { dist: 2 } },
      },
      indoor: {
        id: "indoor",
        coordinate: point,
        floor: { buildingCode: "TEST", level: "1" },
        roomName: "101",
        neighbors: {},
      },
    },
    printers: [
      {
        sourceBuilding: "Test",
        destination: "Room 101",
        buildingCode: "TEST",
        floorLevel: "1",
        roomName: "101",
        blackAndWhite: true,
        color: false,
        letter: true,
        tabloid: false,
        duplex: false,
        copyAndScan: false,
        support: [{ type: "text", value: "Support" }],
      },
    ],
  };
}

test("rejects dangling edges and unknown indoor floors before staging", () => {
  const missing = fixture();
  delete missing.graph["indoor"];
  expect(() => buildRows(missing)).toThrow("Edge pinned -> indoor refers to a missing Node");

  const invalid = fixture();
  invalid.graph["indoor"]!.floor.level = "9";
  expect(() => buildRows(invalid)).toThrow("Node indoor refers to missing Floor TEST 9");
});

const serverUrl =
  process.env["TEST_POSTGRES_URL"] ??
  "postgresql://postgres:donotuseinprod@localhost:5432/postgres";
const databaseName = `cmumaps_map_sync_${process.pid}_${Date.now()}`;
const admin = createDb(serverUrl);
const available = await admin.execute(sql`SELECT 1`).then(
  () => true,
  async () => {
    await admin.$client.end();
    console.warn("Skipping map sync database tests: no PostgreSQL server is reachable");
    return false;
  },
);
let db: Database;

describe.skipIf(!available)("map reconciliation in PostgreSQL", () => {
  beforeAll(async () => {
    await admin.execute(sql`CREATE DATABASE ${sql.identifier(databaseName)}`);
    const url = new URL(serverUrl);
    url.pathname = `/${databaseName}`;
    db = createDb(url.href);
    await migrate(db, {
      migrationsFolder: new URL("../../../../packages/db/drizzle", import.meta.url).pathname,
    });
  });

  afterAll(async () => {
    await db?.$client.end();
    await admin.execute(sql`DROP DATABASE IF EXISTS ${sql.identifier(databaseName)} WITH (FORCE)`);
    await admin.$client.end();
  });

  const eateries = () => db.select().from(eatery).orderBy(eatery.conceptId);
  const diningRows = (rows: Rows, selected = listings) =>
    buildEateryRows({ scrapedAt: "2026-12-20T05:00:00Z", listings: selected }, rows.rooms, targets)
      .rows;
  beforeEach(async () => {
    const rows = buildRows(fixture());
    await rebuildMap(db, { ...rows, eateries: diningRows(rows) });
    await db.update(floor).set({ altitude: 10 }).where(eq(floor.floorLevel, "1"));
    await db
      .insert(poi)
      .values({ poiId: "poi", type: "test", ...point, buildingCode: "TEST", floorLevel: "1" });
  });

  test("stages and applies an initial map to empty tables", async () => {
    const rows = buildRows(fixture());
    await rebuildMap(db, {
      buildings: [],
      floors: [],
      rooms: [],
      aliases: [],
      nodes: [],
      edges: [],
      printers: [],
    });
    await syncMap(db, rows);
    expect(await db.select().from(room)).toMatchObject([{ name: "101", floorLevel: "1" }]);
    expect(await db.select().from(printer)).toMatchObject([
      { support: [{ type: "text", value: "Support" }] },
    ]);
  });

  test.each<[string, (rows: Rows) => void, string]>([
    [
      "building",
      (rows) => {
        rows.buildings = [];
      },
      "Missing Building: TEST",
    ],
    [
      "floor",
      (rows) => {
        rows.floors.pop();
      },
      "Missing Floor: TEST / 2",
    ],
    [
      "room",
      (rows) => {
        rows.rooms = [];
      },
      "Missing Room: TEST / 101",
    ],
    [
      "floor move",
      (rows) => {
        rows.rooms[0]!.floorLevel = "2";
      },
      "Room changed Floors: TEST / 101 (1 to 2)",
    ],
  ])("rejects missing protected data (%s) before persistent writes", async (_, change, message) => {
    const rows = buildRows(fixture());
    rows.printers = [];
    change(rows);
    const before = await eateries();
    await expect(syncMap(db, rows)).rejects.toThrow(message);
    expect(await eateries()).toEqual(before);
    expect(await db.select().from(printer)).toHaveLength(1);
    expect(await db.select().from(room)).toMatchObject([{ name: "101", floorLevel: "1" }]);
  });

  test("reconciles aliases, graph keys and Printers while preserving unowned data", async () => {
    const files = fixture();
    const details = files.floorplans["TEST"]!["1"]!["101"]!;
    details.displayAlias = "New name";
    details.aliases = ["Old name"];
    const old = files.graph["pinned"]!;
    delete files.graph["pinned"];
    files.graph["replacement"] = { ...old, id: "replacement", neighbors: {} };
    files.graph["indoor"]!.neighbors = { replacement: { dist: 2 } };
    files.printers[0]!.roomName = null;
    const rows = buildRows(files);
    const before = await eateries();
    await syncMap(db, rows);
    await syncMap(db, rows);
    expect(await eateries()).toEqual(before);
    expect(await db.select().from(edge)).toEqual([
      { inNodeId: "indoor", outNodeId: "replacement" },
    ]);
    expect(await db.select().from(node).where(eq(node.nodeId, "pinned"))).toEqual([]);
    expect(await db.select().from(alias).orderBy(alias.alias)).toMatchObject([
      { alias: "New name", isDisplayAlias: true },
      { alias: "Old name", isDisplayAlias: false },
    ]);
    expect(await db.select().from(printer)).toMatchObject([
      { displayText: "Test Floor 1 Printer", roomName: null },
    ]);
    expect(await db.select().from(floor).where(eq(floor.floorLevel, "1"))).toMatchObject([
      { altitude: 10 },
    ]);
    expect(await db.select().from(poi)).toMatchObject([{ poiId: "poi", floorLevel: "1" }]);
  });

  test("preserves outdoor Eatery coordinates when the graph has no nearby outdoor Node", async () => {
    const files = fixture();
    const moved = { ...point, latitude: point.latitude + 0.01 };
    files.graph["pinned"]!.coordinate = moved;
    const before = await eateries();
    await syncMap(db, buildRows(files));
    expect(await db.select().from(node).where(eq(node.nodeId, "pinned"))).toMatchObject([moved]);
    expect(await eateries()).toEqual(before);
  });

  test("reconciles dining with the map, removing retired listings and keeping the scrape timestamp", async () => {
    const rows = buildRows({
      ...fixture(),
      eateries: {
        scrapedAt: "2026-12-20T05:00:00Z",
        listings: [{ ...listings[1]!, name: "New name" }],
      },
      eateryTargets: targets,
    });
    expect(rows.omittedEateries).toEqual([]);
    await syncMap(db, rows);
    expect(await eateries()).toMatchObject([
      {
        conceptId: 2,
        name: "New name",
        roomName: "101",
        scrapedAt: new Date("2026-12-20T05:00:00Z"),
      },
    ]);
  });

  test("full rebuild restores dining against the rebuilt map", async () => {
    const rows = buildRows(fixture());
    await rebuildMap(db, { ...rows, eateries: diningRows(rows) });
    expect(await eateries()).toMatchObject([point, { buildingCode: "TEST", roomName: "101" }]);
    expect(await db.select().from(poi)).toEqual([]);
  });

  test("ordinary reads see the committed map while a full rebuild is in progress", async () => {
    const rows = buildRows(fixture());
    rows.buildings[0]!.name = "Rebuilt";
    let rebuild: Promise<void> | undefined;
    try {
      await db.transaction(async (blocker) => {
        // Pause the rebuild on its Building delete, after it has deleted dependent rows.
        const { rows: locked } = await blocker.execute<{ pid: number }>(
          sql`SELECT pg_backend_pid() AS pid FROM "Building" FOR UPDATE`,
        );
        rebuild = rebuildMap(db, rows);
        await vi.waitFor(async () => {
          const { rows: waiting } = await db.execute(sql`
            SELECT pid FROM pg_stat_activity
            WHERE datname = current_database()
              AND ${locked[0]!.pid} = ANY(pg_blocking_pids(pid))
          `);
          expect(waiting).toHaveLength(1);
        });

        await db.transaction(
          async (reader) => {
            await reader.execute(sql`SET LOCAL statement_timeout = '1s'`);
            expect(await reader.select().from(building)).toMatchObject([{ name: "Test" }]);
            expect(await reader.select().from(poi)).toMatchObject([{ poiId: "poi" }]);
          },
          { isolationLevel: "repeatable read", accessMode: "read only" },
        );
      });
    } finally {
      await rebuild;
    }
    expect(await db.select().from(building)).toMatchObject([{ name: "Rebuilt" }]);
    expect(await db.select().from(poi)).toEqual([]);
  }, 15_000);

  test("a late full rebuild failure leaves the previous map intact", async () => {
    const rows = buildRows(fixture());
    rows.buildings[0]!.name = "Rebuilt";
    rows.eateries = diningRows(rows);
    rows.eateries[1]!.roomName = "INVALID";
    const before = await eateries();

    await expect(rebuildMap(db, rows)).rejects.toThrow();
    expect(await db.select().from(building)).toMatchObject([{ name: "Test" }]);
    expect(await db.select().from(poi)).toMatchObject([{ poiId: "poi" }]);
    expect(await eateries()).toEqual(before);
  });

  test("a late database constraint failure rolls back earlier map writes", async () => {
    const rows = buildRows(fixture());
    rows.rooms[0]!.type = "Updated Room";
    const before = await eateries();
    rows.eateries = diningRows(rows);
    rows.eateries[1]!.roomName = "INVALID";
    await expect(syncMap(db, rows)).rejects.toThrow();
    expect(await db.select().from(room)).toMatchObject([{ type: "Room" }]);
    expect(await db.select().from(printer)).toMatchObject([{ buildingCode: "TEST" }]);
    expect(await eateries()).toEqual(before);
  });

  test("full rebuild can remove Rooms and does not repopulate POIs or Eateries", async () => {
    const files = fixture();
    files.floorplans = {};
    delete files.graph["indoor"]!.roomName;
    await rebuildMap(db, buildRows(files));
    expect(await db.select().from(room)).toEqual([]);
    expect(await db.select().from(poi)).toEqual([]);
    expect(await eateries()).toEqual([]);
  });
});
