CREATE TABLE "Eatery" (
	"conceptId" integer PRIMARY KEY NOT NULL,
	"roomId" text,
	"nodeId" text,
	"name" text NOT NULL,
	"location" text NOT NULL,
	"description" text,
	"imageUrl" text,
	"menuUrl" text,
	"hours" jsonb NOT NULL,
	"scrapedAt" timestamp with time zone NOT NULL,
	CONSTRAINT "Eatery_one_target" CHECK (num_nonnulls("Eatery"."roomId", "Eatery"."nodeId") = 1)
);
--> statement-breakpoint
ALTER TABLE "Eatery" ADD CONSTRAINT "Eatery_roomId_Room_roomId_fk" FOREIGN KEY ("roomId") REFERENCES "public"."Room"("roomId") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Eatery" ADD CONSTRAINT "Eatery_nodeId_Node_nodeId_fk" FOREIGN KEY ("nodeId") REFERENCES "public"."Node"("nodeId") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "Eatery_roomId_idx" ON "Eatery" USING btree ("roomId");--> statement-breakpoint
CREATE INDEX "Eatery_nodeId_idx" ON "Eatery" USING btree ("nodeId");
