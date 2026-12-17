-- Drizzle applies this migration in a transaction. Keep the legacy rows stable until
-- the backfill and all new constraints are in place.
LOCK TABLE "Room", "Alias", "Node", "Printer", "Eatery" IN ACCESS EXCLUSIVE MODE;
--> statement-breakpoint
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM "Room" WHERE "name" <> '' AND ("buildingCode" IS NULL OR "floorLevel" IS NULL)) THEN
		RAISE EXCEPTION 'Cannot key a named Room without a Building and Floor';
	END IF;
	IF EXISTS (
		SELECT 1 FROM "Room"
		WHERE "name" <> ''
		GROUP BY "buildingCode", CASE
			WHEN "buildingCode" = 'GQ3' AND "name" = 'CK01' AND "floorLevel" IN ('3', 'A')
			THEN "floorLevel" || "name" ELSE "name" END
		HAVING count(DISTINCT "floorLevel") > 1
	) THEN
		RAISE EXCEPTION 'Cannot key Rooms with an unexpected cross-floor name collision';
	END IF;
END $$;
--> statement-breakpoint
-- Keep metadata and aliases from the Room with the most graph references,
-- breaking ties by legacy UUID because source ordering is not persisted.
CREATE TEMPORARY TABLE "_room_key_backfill" ON COMMIT DROP AS
WITH "node_counts" AS (
	SELECT "roomId", count(*) AS "nodes" FROM "Node" WHERE "roomId" IS NOT NULL GROUP BY "roomId"
),
"named_rooms" AS (
	SELECT r.*,
		CASE WHEN r."buildingCode" = 'GQ3' AND r."name" = 'CK01' AND r."floorLevel" IN ('3', 'A')
			THEN r."floorLevel" || r."name" ELSE r."name" END AS "roomName",
		coalesce(n."nodes", 0) AS "nodes"
	FROM "Room" r LEFT JOIN "node_counts" n USING ("roomId")
	WHERE r."name" <> ''
)
SELECT "roomId", "buildingCode", "floorLevel", "roomName",
	first_value("roomId") OVER (
		PARTITION BY "buildingCode", "floorLevel", "roomName" ORDER BY "nodes" DESC, "roomId"
	) AS "canonicalId"
FROM "named_rooms";
--> statement-breakpoint
CREATE UNIQUE INDEX ON "_room_key_backfill" ("roomId");
--> statement-breakpoint
-- Never silently turn a room-targeted eatery into a different kind of target.
DO $$
BEGIN
	IF EXISTS (
		SELECT 1 FROM "Eatery" e LEFT JOIN "_room_key_backfill" r USING ("roomId")
		WHERE e."roomId" IS NOT NULL AND r."roomId" IS NULL
	) THEN
		RAISE EXCEPTION 'Cannot migrate an Eatery targeting an unnamed Room';
	END IF;
	IF EXISTS (
		SELECT 1 FROM "Node" n JOIN "_room_key_backfill" r USING ("roomId")
		WHERE (n."buildingCode", n."floorLevel") IS DISTINCT FROM (r."buildingCode", r."floorLevel")
	) OR EXISTS (
		SELECT 1 FROM "Printer" p JOIN "_room_key_backfill" r USING ("roomId")
		WHERE (p."buildingCode", p."floorLevel") IS DISTINCT FROM (r."buildingCode", r."floorLevel")
	) THEN
		RAISE EXCEPTION 'Cannot migrate a Node or Printer targeting a Room on a different Floor';
	END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "Alias" ADD COLUMN "buildingCode" text, ADD COLUMN "roomName" text;
ALTER TABLE "Node" ADD COLUMN "roomName" text;
ALTER TABLE "Printer" ADD COLUMN "roomName" text;
ALTER TABLE "Eatery" ADD COLUMN "buildingCode" text, ADD COLUMN "roomName" text;
--> statement-breakpoint
UPDATE "Alias" a SET "buildingCode" = r."buildingCode", "roomName" = r."roomName"
FROM "_room_key_backfill" r WHERE a."roomId" = r."roomId" AND r."roomId" = r."canonicalId";
DELETE FROM "Alias" WHERE "roomName" IS NULL;
UPDATE "Node" n SET "roomName" = r."roomName" FROM "_room_key_backfill" r WHERE n."roomId" = r."roomId";
UPDATE "Printer" p SET "roomName" = r."roomName" FROM "_room_key_backfill" r WHERE p."roomId" = r."roomId";
UPDATE "Eatery" e SET "buildingCode" = r."buildingCode", "roomName" = r."roomName"
FROM "_room_key_backfill" r WHERE e."roomId" = r."roomId";
--> statement-breakpoint
-- Combine polygon parts without changing their coordinate representation.
UPDATE "Room" r SET "polygon" = merged."polygon"
FROM (
	SELECT k."canonicalId", jsonb_agg(part.value ORDER BY source."roomId" <> k."canonicalId", source."roomId", part.ordinality) AS "polygon"
	FROM "_room_key_backfill" k
	JOIN "Room" source USING ("roomId")
	CROSS JOIN LATERAL jsonb_array_elements(source."polygon") WITH ORDINALITY AS part
	GROUP BY k."canonicalId"
	HAVING count(DISTINCT source."roomId") > 1
) merged
WHERE r."roomId" = merged."canonicalId";
--> statement-breakpoint
ALTER TABLE "Alias" DROP CONSTRAINT "Alias_roomId_fkey", DROP CONSTRAINT "Alias_pkey", DROP COLUMN "roomId";
ALTER TABLE "Node" DROP CONSTRAINT "Node_roomId_fkey", DROP COLUMN "roomId";
ALTER TABLE "Printer" DROP CONSTRAINT "Printer_roomId_Room_roomId_fk", DROP CONSTRAINT "Printer_room_requires_floor", DROP COLUMN "roomId";
ALTER TABLE "Eatery" DROP CONSTRAINT "Eatery_roomId_Room_roomId_fk", DROP CONSTRAINT "Eatery_one_target", DROP COLUMN "roomId";
--> statement-breakpoint
DELETE FROM "Room" r
WHERE NOT EXISTS (SELECT 1 FROM "_room_key_backfill" k WHERE k."canonicalId" = r."roomId");
UPDATE "Room" r SET "name" = k."roomName"
FROM "_room_key_backfill" k WHERE k."roomId" = r."roomId" AND r."name" <> k."roomName";
--> statement-breakpoint
ALTER TABLE "Room" DROP CONSTRAINT "Room_pkey", DROP CONSTRAINT "Room_buildingCode_floorLevel_fkey", DROP COLUMN "roomId",
	ALTER COLUMN "buildingCode" SET NOT NULL, ALTER COLUMN "floorLevel" SET NOT NULL,
	ADD CONSTRAINT "Room_pkey" PRIMARY KEY ("buildingCode", "name"),
	ADD CONSTRAINT "Room_buildingCode_floorLevel_fkey" FOREIGN KEY ("buildingCode", "floorLevel") REFERENCES "Floor" ("buildingCode", "floorLevel") ON DELETE RESTRICT ON UPDATE CASCADE;
--> statement-breakpoint
ALTER TABLE "Alias" ALTER COLUMN "buildingCode" SET NOT NULL, ALTER COLUMN "roomName" SET NOT NULL,
	ADD CONSTRAINT "Alias_pkey" PRIMARY KEY ("buildingCode", "roomName", "alias"),
	ADD CONSTRAINT "Alias_buildingCode_roomName_fkey" FOREIGN KEY ("buildingCode", "roomName") REFERENCES "Room" ("buildingCode", "name") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Node"
	ADD CONSTRAINT "Node_buildingCode_roomName_fkey" FOREIGN KEY ("buildingCode", "roomName") REFERENCES "Room" ("buildingCode", "name") ON DELETE RESTRICT ON UPDATE CASCADE,
	ADD CONSTRAINT "Node_room_requires_floor" CHECK ("roomName" IS NULL OR ("buildingCode" IS NOT NULL AND "floorLevel" IS NOT NULL));
ALTER TABLE "Printer"
	ADD CONSTRAINT "Printer_buildingCode_roomName_fkey" FOREIGN KEY ("buildingCode", "roomName") REFERENCES "Room" ("buildingCode", "name") ON UPDATE CASCADE,
	ADD CONSTRAINT "Printer_room_requires_floor" CHECK ("roomName" IS NULL OR "floorLevel" IS NOT NULL);
ALTER TABLE "Eatery"
	ADD CONSTRAINT "Eatery_buildingCode_roomName_fkey" FOREIGN KEY ("buildingCode", "roomName") REFERENCES "Room" ("buildingCode", "name") ON UPDATE CASCADE,
	ADD CONSTRAINT "Eatery_one_target" CHECK (
		("buildingCode" IS NOT NULL AND "roomName" IS NOT NULL AND "nodeId" IS NULL)
		OR ("buildingCode" IS NULL AND "roomName" IS NULL AND "nodeId" IS NOT NULL)
	);
--> statement-breakpoint
CREATE INDEX "Node_buildingCode_roomName_idx" ON "Node" ("buildingCode", "roomName");
CREATE INDEX "Printer_buildingCode_roomName_idx" ON "Printer" ("buildingCode", "roomName");
CREATE INDEX "Eatery_buildingCode_roomName_idx" ON "Eatery" ("buildingCode", "roomName");
