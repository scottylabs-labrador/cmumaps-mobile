import { z } from "zod";

export const PRINTERS_KEY = "floorplans/printers.json";

export const printerSupportPartSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("text"), value: z.string().min(1) }),
  z.strictObject({
    type: z.literal("link"),
    label: z.string().trim().min(1),
    href: z.string().trim().min(1),
  }),
]);

export const printerListingSchema = z.strictObject({
  sourceBuilding: z.string().trim().min(1),
  destination: z.string().trim().min(1),
  blackAndWhite: z.boolean(),
  color: z.boolean(),
  letter: z.boolean(),
  tabloid: z.boolean(),
  duplex: z.boolean(),
  copyAndScan: z.boolean(),
  support: z.array(printerSupportPartSchema),
});

export type PrinterListing = z.infer<typeof printerListingSchema>;

const mapField = z.string().trim().min(1);
const printerSchema = printerListingSchema
  .extend({
    buildingCode: mapField,
    floorLevel: mapField.nullable(),
    roomName: mapField.nullable(),
  })
  .refine(({ floorLevel, roomName }) => roomName === null || floorLevel !== null, {
    path: ["roomName"],
    message: "A mapped room requires a mapped floor",
  });

export const printersSchema = z
  .array(printerSchema)
  .min(1)
  .superRefine((printers, ctx) => {
    const keys = new Set<string>();
    for (const [index, { sourceBuilding, destination }] of printers.entries()) {
      const key = JSON.stringify([sourceBuilding, destination]);
      if (keys.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: [index, "destination"],
          message: `Duplicate printer destination: ${sourceBuilding}, ${destination}`,
        });
      }
      keys.add(key);
    }
  });

export type PrinterSnapshot = z.infer<typeof printersSchema>;
