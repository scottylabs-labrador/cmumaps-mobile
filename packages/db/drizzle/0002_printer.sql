CREATE TABLE "Printer" (
	"displayText" text PRIMARY KEY NOT NULL,
	"buildingCode" text NOT NULL,
	"floorLevel" text,
	"roomId" text,
	"blackAndWhite" boolean NOT NULL,
	"color" boolean NOT NULL,
	"letter" boolean NOT NULL,
	"tabloid" boolean NOT NULL,
	"duplex" boolean NOT NULL,
	"copyAndScan" boolean NOT NULL,
	"supportText" text NOT NULL,
	CONSTRAINT "Printer_room_requires_floor" CHECK ("Printer"."roomId" IS NULL OR "Printer"."floorLevel" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "Printer" ADD CONSTRAINT "Printer_buildingCode_Building_buildingCode_fk" FOREIGN KEY ("buildingCode") REFERENCES "public"."Building"("buildingCode") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Printer" ADD CONSTRAINT "Printer_roomId_Room_roomId_fk" FOREIGN KEY ("roomId") REFERENCES "public"."Room"("roomId") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Printer" ADD CONSTRAINT "Printer_buildingCode_floorLevel_fkey" FOREIGN KEY ("buildingCode","floorLevel") REFERENCES "public"."Floor"("buildingCode","floorLevel") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "Printer_buildingCode_floorLevel_idx" ON "Printer" USING btree ("buildingCode","floorLevel");--> statement-breakpoint
CREATE INDEX "Printer_roomId_idx" ON "Printer" USING btree ("roomId");
