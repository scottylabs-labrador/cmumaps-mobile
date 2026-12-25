import { z } from "zod";

export const TARTANCONNECT_EVENTS_KEY = "tartanconnect-events.json";

export const tartanConnectEventSchema = z.strictObject({
  eventId: z.string().min(1),
  eventName: z.string(),
  eventDates: z.string().min(1),
  eventCategory: z.string(),
  eventLocation: z.string(),
  clubName: z.string(),
});

export const tartanConnectEventsSchema = z
  .array(tartanConnectEventSchema)
  .min(1)
  .superRefine((events, ctx) => {
    const ids = new Set<string>();
    for (const [index, { eventId }] of events.entries()) {
      if (ids.has(eventId)) {
        ctx.addIssue({
          code: "custom",
          path: [index, "eventId"],
          message: `Duplicate TartanConnect event: ${eventId}`,
        });
      }
      ids.add(eventId);
    }
  });

export type TartanConnectEvent = z.infer<typeof tartanConnectEventSchema>;
