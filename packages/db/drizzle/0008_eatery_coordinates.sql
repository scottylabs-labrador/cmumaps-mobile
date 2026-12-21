ALTER TABLE "Eatery" DROP CONSTRAINT "Eatery_one_target";--> statement-breakpoint
ALTER TABLE "Eatery" DROP CONSTRAINT "Eatery_nodeId_Node_nodeId_fk";
--> statement-breakpoint
DROP INDEX "Eatery_nodeId_idx";--> statement-breakpoint
ALTER TABLE "Eatery" ADD COLUMN "latitude" double precision;--> statement-breakpoint
ALTER TABLE "Eatery" ADD COLUMN "longitude" double precision;--> statement-breakpoint
-- Preserve existing map pins until the next scrape writes the configured outdoor coordinates.
UPDATE "Eatery" AS eatery
SET "latitude" = node."latitude", "longitude" = node."longitude"
FROM "Node" AS node
WHERE eatery."nodeId" = node."nodeId";--> statement-breakpoint
ALTER TABLE "Eatery" DROP COLUMN "nodeId";--> statement-breakpoint
ALTER TABLE "Eatery" ADD CONSTRAINT "Eatery_one_target" CHECK (
	("buildingCode" IS NOT NULL AND "roomName" IS NOT NULL
		AND "latitude" IS NULL AND "longitude" IS NULL)
	OR ("buildingCode" IS NULL AND "roomName" IS NULL
		AND "latitude" IS NOT NULL AND "longitude" IS NOT NULL
		AND "latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180)
);
