import { createDb, type Database } from "@cmumaps/db";
import { building, eatery, floor, room } from "@cmumaps/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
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
const migrationsFolder = new URL("../../../../../packages/db/drizzle", import.meta.url).pathname;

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
  await migrate(db, { migrationsFolder });
});

afterAll(async () => {
  if (!admin) return;
  await db.$client.end();
  await admin.execute(sql.raw(`DROP DATABASE IF EXISTS "${testDatabase}" WITH (FORCE)`));
  await admin.$client.end();
});

const point = { labelLatitude: 40.44, labelLongitude: -79.94 };

test.skipIf(!admin)(
  "backfills legacy room targets without resetting map or auth data",
  async () => {
    if (!admin) return;
    const legacyName = `${testDatabase}_legacy`;
    await admin.execute(sql.raw(`CREATE DATABASE "${legacyName}"`));
    const legacy = createDb(withDatabase(legacyName));
    try {
      const migrations = readMigrationFiles({ migrationsFolder });
      await legacy.transaction(async (tx) => {
        for (const { sql: statements } of migrations.slice(0, 5)) {
          for (const statement of statements) await tx.execute(sql.raw(statement));
        }
      });
      await legacy.execute(
        sql.raw(`
      INSERT INTO "Building" ("buildingCode", "name", "labelLatitude", "labelLongitude", "shape")
      VALUES ('GQ3', 'GQ3', 0, 0, '[]');
      INSERT INTO "Floor" ("buildingCode", "floorLevel", "isDefault", "centerX", "centerY", "centerLatitude", "centerLongitude", "scale", "angle")
      VALUES ('GQ3', '3', true, 0, 0, 0, 0, 1, 0), ('GQ3', 'A', false, 0, 0, 0, 0, 1, 0);
      INSERT INTO "Room" ("roomId", "name", "type", "labelLatitude", "labelLongitude", "polygon", "buildingCode", "floorLevel")
      VALUES ('less', 'CK01', 'Stairs', 0, 0, '[[{"latitude": 2, "longitude": 2}]]', 'GQ3', '3'),
        ('more', 'CK01', 'Dining', 1, 1, '[[{"latitude": 1, "longitude": 1}]]', 'GQ3', '3'),
        ('other-floor', 'CK01', 'Room', 0, 0, '[]', 'GQ3', 'A'),
        ('unnamed', '', '', 0, 0, '[]', 'GQ3', '3');
      INSERT INTO "Alias" ("alias", "isDisplayAlias", "roomId")
      VALUES ('Losing alias', true, 'less'), ('Dining alias', true, 'more');
      INSERT INTO "Node" ("nodeId", "latitude", "longitude", "buildingCode", "floorLevel", "roomId")
      VALUES ('loser', 0, 0, 'GQ3', '3', 'less'), ('winner-1', 0, 0, 'GQ3', '3', 'more'),
        ('winner-2', 0, 0, 'GQ3', '3', 'more'), ('unlinked', 0, 0, 'GQ3', '3', 'unnamed');
      INSERT INTO "Edge" ("inNodeId", "outNodeId") VALUES ('unlinked', 'winner-1');
      INSERT INTO "Printer" ("displayText", "buildingCode", "floorLevel", "roomId",
        "blackAndWhite", "color", "letter", "tabloid", "duplex", "copyAndScan", "support")
      VALUES ('Printer', 'GQ3', '3', 'less', true, false, true, false, false, false, '[]');
      INSERT INTO "Eatery" ("conceptId", "roomId", "name", "location", "hours", "scrapedAt")
      VALUES (1, 'less', 'Dining', 'GQ3', '[{"start":1000,"end":2000}]', now());
      INSERT INTO "auth_verification" ("id", "identifier", "value", "expires_at", "created_at", "updated_at")
      VALUES ('verification', 'identifier', 'value', now(), now(), now());
    `),
      );
      await legacy.transaction(async (tx) => {
        const migration = migrations[5];
        if (!migration) throw new Error("Missing room-key migration");
        for (const statement of migration.sql) await tx.execute(sql.raw(statement));
      });
      expect(
        (await legacy.execute(sql`SELECT "name", "type", "polygon" FROM "Room" ORDER BY "name"`))
          .rows,
      ).toEqual([
        {
          name: "3CK01",
          type: "Dining",
          polygon: [[{ latitude: 1, longitude: 1 }], [{ latitude: 2, longitude: 2 }]],
        },
        { name: "ACK01", type: "Room", polygon: [] },
      ]);
      expect(
        (await legacy.execute(sql`SELECT "alias", "buildingCode", "roomName" FROM "Alias"`)).rows,
      ).toEqual([{ alias: "Dining alias", buildingCode: "GQ3", roomName: "3CK01" }]);
      expect(
        (await legacy.execute(sql`SELECT "nodeId", "roomName" FROM "Node" ORDER BY "nodeId"`)).rows,
      ).toEqual([
        { nodeId: "loser", roomName: "3CK01" },
        { nodeId: "unlinked", roomName: null },
        { nodeId: "winner-1", roomName: "3CK01" },
        { nodeId: "winner-2", roomName: "3CK01" },
      ]);
      for (const table of ["Printer", "Eatery"]) {
        expect(
          (
            await legacy.execute(
              sql`SELECT "buildingCode", "roomName" FROM ${sql.identifier(table)}`,
            )
          ).rows,
        ).toEqual([{ buildingCode: "GQ3", roomName: "3CK01" }]);
      }
      expect((await legacy.execute(sql`SELECT "inNodeId" FROM "Edge"`)).rows).toEqual([
        { inNodeId: "unlinked" },
      ]);
      expect((await legacy.execute(sql`SELECT "id" FROM "auth_verification"`)).rows).toEqual([
        { id: "verification" },
      ]);
      const scheduleMigration = migrations[6];
      if (!scheduleMigration) throw new Error("Missing Eatery schedule migration");
      for (const statement of scheduleMigration.sql) await legacy.execute(sql.raw(statement));
      expect(
        (await legacy.execute(sql`SELECT "hours", "publishedScheduleDates" FROM "Eatery"`)).rows,
      ).toEqual([{ hours: [{ start: 1_000, end: 2_000 }], publishedScheduleDates: [] }]);
      await legacy.execute(sql`
        INSERT INTO "Node" ("nodeId", "latitude", "longitude") VALUES ('outside', 40.44, -79.94)
      `);
      await legacy.execute(sql`
        INSERT INTO "Eatery" ("conceptId", "nodeId", "name", "location", "hours", "scrapedAt")
        VALUES (2, 'outside', 'Truck', 'Plaza', '[]', now())
      `);
      await legacy.transaction(async (tx) => {
        for (const { sql: statements } of migrations.slice(7)) {
          for (const statement of statements) await tx.execute(sql.raw(statement));
        }
      });
      await legacy.execute(sql`DELETE FROM "Node" WHERE "nodeId" = 'outside'`);
      expect(
        (
          await legacy.execute(sql`
          SELECT "conceptId", "buildingCode", "roomName", "latitude", "longitude"
          FROM "Eatery" ORDER BY "conceptId"
        `)
        ).rows,
      ).toEqual([
        { conceptId: 1, buildingCode: "GQ3", roomName: "3CK01", latitude: null, longitude: null },
        { conceptId: 2, buildingCode: null, roomName: null, latitude: 40.44, longitude: -79.94 },
      ]);
    } finally {
      await legacy.$client.end();
      await admin.execute(sql.raw(`DROP DATABASE "${legacyName}" WITH (FORCE)`));
    }
  },
);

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
    rooms.map(([buildingCode, floorLevel, name]) => ({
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
  hours: [{ start: Date.parse("2026-12-16T16:00Z"), end: Date.parse("2026-12-16T18:00Z") }],
  publishedScheduleDates: ["2026-12-16", "2026-12-17"],
});

const at = (buildingCode: string, floorLevel: string, name: string): EateryTarget => ({
  buildingCode,
  floorLevel,
  room: name,
});

const stored = async () =>
  (await db.select().from(eatery).orderBy(eatery.conceptId)).map(
    ({ conceptId, buildingCode, roomName, latitude, longitude }) => ({
      conceptId,
      buildingCode,
      roomName,
      latitude,
      longitude,
    }),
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
      { conceptId: 1, buildingCode: "CUC", roomName: "233", latitude: null, longitude: null },
      { conceptId: 2, buildingCode: "TEP", roomName: "2016", latitude: null, longitude: null },
      { conceptId: 3, buildingCode: "CUC", roomName: "233", latitude: null, longitude: null },
    ]);
    const [row] = await db.select().from(eatery).where(eq(eatery.conceptId, 1));
    expect(row?.hours).toEqual(listing(1).hours);
    expect(row?.publishedScheduleDates).toEqual(["2026-12-16", "2026-12-17"]);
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
    expect(await stored()).toEqual([
      { conceptId: 1, buildingCode: "CUC", roomName: "233", latitude: null, longitude: null },
    ]);
  });

  test("replaces earlier rows, so retired and unplaceable eateries disappear", async () => {
    await populateEateries(db, { scrape: async () => [listing(1), listing(2)], targets });
    const result = await populateEateries(db, { scrape: async () => [listing(2)], targets });
    expect(result.exitCode).toBe(0);
    expect(await stored()).toEqual([
      { conceptId: 2, buildingCode: "TEP", roomName: "2016", latitude: null, longitude: null },
    ]);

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
    expect(await stored()).toEqual([
      { conceptId: 1, buildingCode: "CUC", roomName: "233", latitude: null, longitude: null },
    ]);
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

  test("requires the mapped building and floor even when a Room has the same name", async () => {
    await seedMap([
      ["CUC", "1", "233"],
      ["TEP", "2", "233"],
    ]);
    const result = await populateEateries(db, { scrape: async () => [listing(1)], targets });
    expect(result.omitted).toEqual(["1 (Eatery 1): no Room for CUC 2 / 233"]);
    expect(await stored()).toEqual([]);
  });

  describe("outside targets", () => {
    const truck = new Map<number, EateryTarget>([
      [6, { outside: { latitude: 40.4427718, longitude: -79.9414776 } }],
    ]);

    test("stores the exact coordinates even with an empty routing graph", async () => {
      const result = await populateEateries(db, {
        scrape: async () => [listing(6)],
        targets: truck,
      });
      expect(result.exitCode).toBe(0);
      expect(await stored()).toEqual([
        {
          conceptId: 6,
          buildingCode: null,
          roomName: null,
          latitude: 40.4427718,
          longitude: -79.9414776,
        },
      ]);
    });
  });

  describe("integrity", () => {
    test("every eatery needs exactly one existing target", async () => {
      const base = { name: "X", location: "Y", hours: [], scrapedAt: new Date() };
      const outdoor = { latitude: 40.44, longitude: -79.94 };
      await expect(
        db.insert(eatery).values({ ...base, conceptId: 1, buildingCode: "TEP", roomName: "233" }),
      ).rejects.toThrow();
      await expect(db.insert(eatery).values({ ...base, conceptId: 2 })).rejects.toThrow();
      await expect(
        db.insert(eatery).values({
          ...base,
          conceptId: 3,
          buildingCode: "CUC",
          roomName: "233",
          ...outdoor,
        }),
      ).rejects.toThrow();
      for (const target of [
        { ...outdoor, buildingCode: "CUC" },
        { ...outdoor, roomName: "233" },
        { latitude: 40.44 },
        { longitude: -79.94 },
        { ...outdoor, latitude: 91 },
        { ...outdoor, longitude: -181 },
      ]) {
        await expect(
          db.insert(eatery).values({ ...base, ...target, conceptId: 4 }),
        ).rejects.toThrow();
      }
    });

    test("a Room that an eatery points at cannot be deleted on its own", async () => {
      await populateEateries(db, { scrape: async () => [listing(1)], targets });
      await expect(
        db.delete(room).where(and(eq(room.buildingCode, "CUC"), eq(room.name, "233"))),
      ).rejects.toThrow();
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
      expect(await stored()).toEqual([
        { conceptId: 1, buildingCode: "CUC", roomName: "233", latitude: null, longitude: null },
      ]);
    });
  });
});
