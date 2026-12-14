import { z } from "zod";

export const PRINTERS_KEY = "floorplans/printers.json";

const printerSchema = z.strictObject({
  sourceBuilding: z.string().trim().min(1),
  sourceLocation: z.string().trim().min(1),
  destination: z.string().trim().min(1),
  blackAndWhite: z.boolean(),
  color: z.boolean(),
  letter: z.boolean(),
  tabloid: z.boolean(),
  duplex: z.boolean(),
  copyAndScan: z.boolean(),
  supportText: z.string().trim(),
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
