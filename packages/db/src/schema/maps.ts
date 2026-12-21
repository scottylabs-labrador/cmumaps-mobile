import { relations } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const building = pgTable(
  "Building",
  {
    buildingCode: text("buildingCode").notNull(),
    name: text("name").notNull(),
    osmId: text("osmId"),
    labelLatitude: doublePrecision("labelLatitude").notNull(),
    labelLongitude: doublePrecision("labelLongitude").notNull(),
    shape: jsonb("shape").notNull(),
    hitbox: jsonb("hitbox"),
    defaultOrdinal: integer("defaultOrdinal"),
  },
  (table) => [primaryKey({ columns: [table.buildingCode], name: "Building_pkey" })],
);

export const floor = pgTable(
  "Floor",
  {
    buildingCode: text("buildingCode").notNull(),
    floorLevel: text("floorLevel").notNull(),
    isDefault: boolean("isDefault").notNull(),
    centerX: doublePrecision("centerX").notNull(),
    centerY: doublePrecision("centerY").notNull(),
    centerLatitude: doublePrecision("centerLatitude").notNull(),
    centerLongitude: doublePrecision("centerLongitude").notNull(),
    scale: doublePrecision("scale").notNull(),
    angle: doublePrecision("angle").notNull(),
    altitude: doublePrecision("altitude"),
  },
  (table) => [
    primaryKey({ columns: [table.buildingCode, table.floorLevel], name: "Floor_pkey" }),
    foreignKey({
      columns: [table.buildingCode],
      foreignColumns: [building.buildingCode],
      name: "Floor_buildingCode_fkey",
    })
      .onDelete("restrict")
      .onUpdate("cascade"),
  ],
);

export const room = pgTable(
  "Room",
  {
    name: text("name").notNull(),
    type: text("type").notNull(),
    labelLatitude: doublePrecision("labelLatitude").notNull(),
    labelLongitude: doublePrecision("labelLongitude").notNull(),
    polygon: jsonb("polygon").notNull(),
    buildingCode: text("buildingCode").notNull(),
    floorLevel: text("floorLevel").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.buildingCode, table.name], name: "Room_pkey" }),
    foreignKey({
      columns: [table.buildingCode, table.floorLevel],
      foreignColumns: [floor.buildingCode, floor.floorLevel],
      name: "Room_buildingCode_floorLevel_fkey",
    })
      .onDelete("restrict")
      .onUpdate("cascade"),
    index("Room_buildingCode_floorLevel_idx").on(table.buildingCode, table.floorLevel),
  ],
);

export const alias = pgTable(
  "Alias",
  {
    alias: text("alias").notNull(),
    isDisplayAlias: boolean("isDisplayAlias").notNull(),
    buildingCode: text("buildingCode").notNull(),
    roomName: text("roomName").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.buildingCode, table.roomName, table.alias], name: "Alias_pkey" }),
    uniqueIndex("Alias_display_alias_per_room_idx")
      .on(table.buildingCode, table.roomName)
      .where(sql`${table.isDisplayAlias}`),
    foreignKey({
      columns: [table.buildingCode, table.roomName],
      foreignColumns: [room.buildingCode, room.name],
      name: "Alias_buildingCode_roomName_fkey",
    })
      .onDelete("restrict")
      .onUpdate("cascade"),
  ],
);

export const node = pgTable(
  "Node",
  {
    nodeId: text("nodeId").notNull(),
    latitude: doublePrecision("latitude").notNull(),
    longitude: doublePrecision("longitude").notNull(),
    buildingCode: text("buildingCode"),
    floorLevel: text("floorLevel"),
    roomName: text("roomName"),
  },
  (table) => [
    primaryKey({ columns: [table.nodeId], name: "Node_pkey" }),
    foreignKey({
      columns: [table.buildingCode, table.floorLevel],
      foreignColumns: [floor.buildingCode, floor.floorLevel],
      name: "Node_buildingCode_floorLevel_fkey",
    })
      .onDelete("set null")
      .onUpdate("cascade"),
    foreignKey({
      columns: [table.buildingCode, table.roomName],
      foreignColumns: [room.buildingCode, room.name],
      name: "Node_buildingCode_roomName_fkey",
    })
      .onDelete("restrict")
      .onUpdate("cascade"),
    check(
      "Node_room_requires_floor",
      sql`${table.roomName} IS NULL OR (${table.buildingCode} IS NOT NULL AND ${table.floorLevel} IS NOT NULL)`,
    ),
    index("Node_buildingCode_floorLevel_idx").on(table.buildingCode, table.floorLevel),
    index("Node_buildingCode_roomName_idx").on(table.buildingCode, table.roomName),
  ],
);

export const edge = pgTable(
  "Edge",
  {
    inNodeId: text("inNodeId").notNull(),
    outNodeId: text("outNodeId").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.inNodeId, table.outNodeId], name: "Edge_pkey" }),
    foreignKey({
      columns: [table.inNodeId],
      foreignColumns: [node.nodeId],
      name: "Edge_inNodeId_fkey",
    })
      .onDelete("restrict")
      .onUpdate("cascade"),
    foreignKey({
      columns: [table.outNodeId],
      foreignColumns: [node.nodeId],
      name: "Edge_outNodeId_fkey",
    })
      .onDelete("restrict")
      .onUpdate("cascade"),
  ],
);

export const poi = pgTable(
  "Poi",
  {
    poiId: text("poiId").notNull(),
    type: text("type").notNull(),
    latitude: doublePrecision("latitude").notNull(),
    longitude: doublePrecision("longitude").notNull(),
    buildingCode: text("buildingCode"),
    floorLevel: text("floorLevel"),
  },
  (table) => [
    primaryKey({ columns: [table.poiId], name: "Poi_pkey" }),
    foreignKey({
      columns: [table.buildingCode, table.floorLevel],
      foreignColumns: [floor.buildingCode, floor.floorLevel],
      name: "Poi_buildingCode_floorLevel_fkey",
    })
      .onDelete("set null")
      .onUpdate("cascade"),
    index("Poi_buildingCode_floorLevel_idx").on(table.buildingCode, table.floorLevel),
  ],
);

export const printer = pgTable(
  "Printer",
  {
    displayText: text("displayText").primaryKey(),
    buildingCode: text("buildingCode")
      .notNull()
      .references(() => building.buildingCode),
    floorLevel: text("floorLevel"),
    roomName: text("roomName"),
    blackAndWhite: boolean("blackAndWhite").notNull(),
    color: boolean("color").notNull(),
    letter: boolean("letter").notNull(),
    tabloid: boolean("tabloid").notNull(),
    duplex: boolean("duplex").notNull(),
    copyAndScan: boolean("copyAndScan").notNull(),
    support: jsonb("support")
      .$type<({ type: "text"; value: string } | { type: "link"; label: string; href: string })[]>()
      .notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.buildingCode, table.floorLevel],
      foreignColumns: [floor.buildingCode, floor.floorLevel],
      name: "Printer_buildingCode_floorLevel_fkey",
    }),
    foreignKey({
      columns: [table.buildingCode, table.roomName],
      foreignColumns: [room.buildingCode, room.name],
      name: "Printer_buildingCode_roomName_fkey",
    }).onUpdate("cascade"),
    check(
      "Printer_room_requires_floor",
      sql`${table.roomName} IS NULL OR ${table.floorLevel} IS NOT NULL`,
    ),
    index("Printer_buildingCode_floorLevel_idx").on(table.buildingCode, table.floorLevel),
    index("Printer_buildingCode_roomName_idx").on(table.buildingCode, table.roomName),
  ],
);

export const eatery = pgTable(
  "Eatery",
  {
    conceptId: integer("conceptId").primaryKey(),
    // Exactly one target is set: a Room or an outdoor coordinate.
    buildingCode: text("buildingCode"),
    roomName: text("roomName"),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    name: text("name").notNull(),
    location: text("location").notNull(),
    description: text("description"),
    imageUrl: text("imageUrl"),
    menuUrl: text("menuUrl"),
    // Both endpoints are Unix timestamps in milliseconds.
    hours: jsonb("hours").$type<{ start: number; end: number }[]>().notNull(),
    // Pittsburgh calendar dates (YYYY-MM-DD), including days explicitly marked closed.
    publishedScheduleDates: text("publishedScheduleDates").array().notNull().default([]),
    scrapedAt: timestamp("scrapedAt", { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.buildingCode, table.roomName],
      foreignColumns: [room.buildingCode, room.name],
      name: "Eatery_buildingCode_roomName_fkey",
    }).onUpdate("cascade"),
    check(
      "Eatery_one_target",
      sql`(${table.buildingCode} IS NOT NULL AND ${table.roomName} IS NOT NULL
          AND ${table.latitude} IS NULL AND ${table.longitude} IS NULL)
        OR (${table.buildingCode} IS NULL AND ${table.roomName} IS NULL
          AND ${table.latitude} IS NOT NULL AND ${table.longitude} IS NOT NULL
          AND ${table.latitude} BETWEEN -90 AND 90 AND ${table.longitude} BETWEEN -180 AND 180)`,
    ),
    index("Eatery_buildingCode_roomName_idx").on(table.buildingCode, table.roomName),
  ],
);

export const buildingRelations = relations(building, ({ many }) => ({
  floors: many(floor),
}));

export const floorRelations = relations(floor, ({ one, many }) => ({
  building: one(building, {
    fields: [floor.buildingCode],
    references: [building.buildingCode],
  }),
  nodes: many(node),
  rooms: many(room),
  pois: many(poi),
}));

export const roomRelations = relations(room, ({ one, many }) => ({
  aliases: many(alias),
  eateries: many(eatery),
  nodes: many(node),
  floor: one(floor, {
    fields: [room.buildingCode, room.floorLevel],
    references: [floor.buildingCode, floor.floorLevel],
  }),
}));

export const eateryRelations = relations(eatery, ({ one }) => ({
  room: one(room, {
    fields: [eatery.buildingCode, eatery.roomName],
    references: [room.buildingCode, room.name],
  }),
}));

export const aliasRelations = relations(alias, ({ one }) => ({
  room: one(room, {
    fields: [alias.buildingCode, alias.roomName],
    references: [room.buildingCode, room.name],
  }),
}));

export const nodeRelations = relations(node, ({ one, many }) => ({
  outEdges: many(edge, { relationName: "outEdges" }),
  inEdges: many(edge, { relationName: "inEdges" }),
  floor: one(floor, {
    fields: [node.buildingCode, node.floorLevel],
    references: [floor.buildingCode, floor.floorLevel],
  }),
  room: one(room, {
    fields: [node.buildingCode, node.roomName],
    references: [room.buildingCode, room.name],
  }),
}));

export const edgeRelations = relations(edge, ({ one }) => ({
  inNode: one(node, {
    fields: [edge.inNodeId],
    references: [node.nodeId],
    relationName: "outEdges",
  }),
  outNode: one(node, {
    fields: [edge.outNodeId],
    references: [node.nodeId],
    relationName: "inEdges",
  }),
}));

export const poiRelations = relations(poi, ({ one }) => ({
  floor: one(floor, {
    fields: [poi.buildingCode, poi.floorLevel],
    references: [floor.buildingCode, floor.floorLevel],
  }),
}));
