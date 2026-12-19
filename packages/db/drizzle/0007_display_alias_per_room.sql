CREATE UNIQUE INDEX "Alias_display_alias_per_room_idx" ON "Alias" USING btree ("buildingCode","roomName") WHERE "Alias"."isDisplayAlias";
