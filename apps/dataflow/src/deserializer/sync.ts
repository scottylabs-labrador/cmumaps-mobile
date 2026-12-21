import type { Database } from "@cmumaps/db";
import { sql } from "drizzle-orm";
import { eateryTargets, type EateryTarget } from "../scrapers/eateries/targets.ts";
import { MAX_OUTSIDE_METERS, outsideNodeDistance } from "./outsideNode.ts";
import type { Rows } from "./populate.ts";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export async function lockMapImport(tx: Tx) {
  // Both the regular sync and the manual TRUNCATE must enter before taking table locks.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(1129141575, 1)`);
}

function snapshot<Row extends object>(
  tableName: string,
  keys: readonly (keyof Row & string)[],
  fields: readonly (keyof Row & string)[],
) {
  const table = sql.identifier(tableName);
  const temporary = sql.identifier(`incoming_${tableName}`);
  const incoming = sql`pg_temp.${temporary}`;
  const columns = sql.join([...keys, ...fields].map(sql.identifier), sql`, `);
  const fieldList = (alias: string) =>
    sql.join(
      fields.map((name) => sql`${sql.identifier(alias)}.${sql.identifier(name)}`),
      sql`, `,
    );
  const match = sql.join(
    keys.map((key) => sql`desired.${sql.identifier(key)} = current.${sql.identifier(key)}`),
    sql` AND `,
  );
  const missing = sql`NOT EXISTS (SELECT 1 FROM ${incoming} AS desired WHERE ${match})`;
  return {
    table,
    incoming,
    missing,
    async stage(tx: Tx, rows: readonly Row[]) {
      await tx.execute(
        sql`CREATE TEMP TABLE ${temporary} (LIKE ${table} INCLUDING INDEXES) ON COMMIT DROP`,
      );
      for (let index = 0; index < rows.length; index += 5000) {
        const batch = JSON.stringify(rows.slice(index, index + 5000));
        await tx.execute(sql`
          INSERT INTO ${incoming} (${columns})
          SELECT ${columns} FROM jsonb_populate_recordset(NULL::${table}, ${batch}::jsonb)
        `);
      }
      await tx.execute(sql`ANALYZE ${incoming}`);
    },
    async upsert(tx: Tx) {
      const conflict = sql.join(keys.map(sql.identifier), sql`, `);
      const update = fields.length
        ? sql`DO UPDATE SET ${sql.join(
            fields.map((name) => sql`${sql.identifier(name)} = excluded.${sql.identifier(name)}`),
            sql`, `,
          )} WHERE ROW(${fieldList("current")}) IS DISTINCT FROM ROW(${fieldList("excluded")})`
        : sql`DO NOTHING`;
      await tx.execute(sql`
        INSERT INTO ${table} AS current (${columns})
        SELECT ${columns} FROM ${incoming}
        ON CONFLICT (${conflict}) ${update}
      `);
    },
    async prune(tx: Tx) {
      await tx.execute(sql`DELETE FROM ${table} AS current WHERE ${missing}`);
    },
  };
}

const buildings = snapshot<Rows["buildings"][number]>(
  "Building",
  ["buildingCode"],
  ["name", "osmId", "labelLatitude", "labelLongitude", "shape", "hitbox", "defaultOrdinal"],
);
const floors = snapshot<Rows["floors"][number]>(
  "Floor",
  ["buildingCode", "floorLevel"],
  ["isDefault", "centerX", "centerY", "centerLatitude", "centerLongitude", "scale", "angle"],
);
const rooms = snapshot<Rows["rooms"][number]>(
  "Room",
  ["buildingCode", "name"],
  ["floorLevel", "type", "labelLatitude", "labelLongitude", "polygon"],
);
const aliases = snapshot<Rows["aliases"][number]>(
  "Alias",
  ["buildingCode", "roomName", "alias"],
  ["isDisplayAlias"],
);
const nodes = snapshot<Rows["nodes"][number]>(
  "Node",
  ["nodeId"],
  ["latitude", "longitude", "buildingCode", "floorLevel", "roomName"],
);
const edges = snapshot<Rows["edges"][number]>("Edge", ["inNodeId", "outNodeId"], []);
const printers = snapshot<Rows["printers"][number]>(
  "Printer",
  ["displayText"],
  [
    "buildingCode",
    "floorLevel",
    "roomName",
    "blackAndWhite",
    "color",
    "letter",
    "tabloid",
    "duplex",
    "copyAndScan",
    "support",
  ],
);

async function assertMapCoverage(tx: Tx) {
  const { rows } = await tx.execute<{ problem: string; key: string }>(sql`
    SELECT problem, key FROM (
      SELECT 'Missing Building' AS problem, current."buildingCode" AS key
        FROM ${buildings.table} AS current WHERE ${buildings.missing}
      UNION ALL
      SELECT 'Missing Floor', concat_ws(' / ', current."buildingCode", current."floorLevel")
        FROM ${floors.table} AS current WHERE ${floors.missing}
      UNION ALL
      SELECT 'Missing Room', concat_ws(' / ', current."buildingCode", current."name")
        FROM ${rooms.table} AS current WHERE ${rooms.missing}
      UNION ALL
      SELECT 'Room changed Floors', concat_ws(' / ', current."buildingCode", current."name")
        || ' (' || current."floorLevel" || ' to ' || desired."floorLevel" || ')'
        FROM ${rooms.table} AS current JOIN ${rooms.incoming} AS desired USING ("buildingCode", "name")
        WHERE current."floorLevel" <> desired."floorLevel"
    ) AS problems ORDER BY problem, key LIMIT 11
  `);
  if (rows.length === 0) return;
  const details = rows.slice(0, 10).map(({ problem, key }) => `${problem}: ${key}`);
  if (rows.length > 10) details.push("Additional differences omitted.");
  throw new Error(`Map sync rejected. ${details.join("; ")}`);
}

async function planRetargets(tx: Tx, targets: ReadonlyMap<number, EateryTarget>) {
  const { rows } = await tx.execute<{ conceptId: number; name: string; nodeId: string }>(sql`
    SELECT "conceptId", "name", "nodeId" FROM "Eatery" WHERE "nodeId" IS NOT NULL
    ORDER BY "conceptId"
  `);
  const retargets: { conceptId: number; nodeId: string }[] = [];
  const unresolved: string[] = [];
  for (const { conceptId, name, nodeId } of rows) {
    const target = targets.get(conceptId);
    const label = `Eatery ${conceptId} (${name}), Node ${nodeId}`;
    if (!target || !("outside" in target)) {
      unresolved.push(`${label}: no configured outside point`);
      continue;
    }
    const distance = outsideNodeDistance(
      sql`latitude`,
      sql`longitude`,
      target.outside.latitude,
      target.outside.longitude,
    );
    const { rows: candidates } = await tx.execute<{ nodeId: string }>(sql`
      SELECT "nodeId" FROM ${nodes.incoming}
      WHERE "buildingCode" IS NULL AND ${distance} <= ${MAX_OUTSIDE_METERS}
      ORDER BY ("nodeId" = ${nodeId}) DESC, ${distance}, "nodeId"
      LIMIT 1
    `);
    const candidate = candidates[0];
    if (!candidate) unresolved.push(`${label}: no outside Node within ${MAX_OUTSIDE_METERS} m`);
    else if (candidate.nodeId !== nodeId) retargets.push({ conceptId, nodeId: candidate.nodeId });
  }
  if (unresolved.length) throw new Error(`Map sync rejected. ${unresolved.join("; ")}`);
  return retargets;
}

export async function syncMap(
  db: Database,
  rows: Rows,
  targets: ReadonlyMap<number, EateryTarget> = eateryTargets,
) {
  await db.transaction(async (tx) => {
    await lockMapImport(tx);
    await buildings.stage(tx, rows.buildings);
    await floors.stage(tx, rows.floors);
    await rooms.stage(tx, rows.rooms);
    await aliases.stage(tx, rows.aliases);
    await nodes.stage(tx, rows.nodes);
    await edges.stage(tx, rows.edges);
    await printers.stage(tx, rows.printers);

    // Serialize map writers and respect the Eatery writer's Room, Node, Eatery lock order.
    // Cache readers can still read the prior committed snapshot.
    await tx.execute(sql`
      LOCK TABLE "Building", "Floor", "Room", "Alias", "Node", "Edge", "Poi", "Printer", "Eatery"
      IN SHARE ROW EXCLUSIVE MODE
    `);
    await assertMapCoverage(tx);
    const retargets = await planRetargets(tx, targets);

    await buildings.upsert(tx);
    await floors.upsert(tx);
    await rooms.upsert(tx);
    await aliases.prune(tx);
    // Clear a retained former display alias before promoting the new one.
    await tx.execute(sql`
      UPDATE ${aliases.table} AS current SET "isDisplayAlias" = false
      FROM ${aliases.incoming} AS desired
      WHERE current."buildingCode" = desired."buildingCode"
        AND current."roomName" = desired."roomName"
        AND current."alias" = desired."alias"
        AND current."isDisplayAlias" AND NOT desired."isDisplayAlias"
    `);
    await aliases.upsert(tx);
    await nodes.upsert(tx);
    await edges.prune(tx);
    await edges.upsert(tx);
    for (const { conceptId, nodeId } of retargets) {
      await tx.execute(
        sql`UPDATE "Eatery" SET "nodeId" = ${nodeId} WHERE "conceptId" = ${conceptId}`,
      );
    }
    await nodes.prune(tx);
    await printers.prune(tx);
    await printers.upsert(tx);
  });
}
