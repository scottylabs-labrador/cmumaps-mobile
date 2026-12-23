import { z } from "zod";

export const RESERVATIONS_KEY = "reservations.json";

export const reservationTimestampSchema = z.iso.datetime({ offset: true });

export const reservationSchema = z.looseObject({
  reservation_id: z.number().int().positive(),
  reservation_start_dt: reservationTimestampSchema,
  reservation_end_dt: reservationTimestampSchema,
  spaces: z.looseObject({ space_id: z.number().int().positive() }),
  event: z.looseObject({ event_id: z.number().int().positive() }),
});

export const reservationsSchema = z
  .record(z.string().regex(/^[1-9]\d*$/), z.array(reservationSchema))
  .superRefine((locations, ctx) => {
    for (const [spaceId, rows] of Object.entries(locations)) {
      for (const [index, row] of rows.entries()) {
        if (String(row.spaces.space_id) !== spaceId) {
          ctx.addIssue({
            code: "custom",
            path: [spaceId, index, "spaces", "space_id"],
            message: "Space ID must match the enclosing key.",
          });
        }
      }
    }
  });
