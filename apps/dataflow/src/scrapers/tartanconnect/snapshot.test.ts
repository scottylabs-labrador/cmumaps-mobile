import { expect, test, vi } from "vite-plus/test";

vi.mock("bun", () => ({ S3Client: vi.fn() }));

import { TARTANCONNECT_EVENTS_KEY } from "../../schemas/tartanconnect-events.ts";
import { publishTartanConnectEvents } from "./snapshot.ts";

const events = [
  {
    eventId: "1",
    eventName: "Robot Night",
    eventDates: "Sat, Dec 26, 2026 5 PM \u2013 6 PM",
    eventCategory: "Academic",
    eventLocation: "Gates Hillman 1115",
    clubName: "CMU Robotics Club",
  },
];

test("writes minified JSON and verifies the bytes read back", async () => {
  const stored = new Map<string, string>();
  const writeJson = vi.fn(async (key: string, body: string) => {
    stored.set(key, body);
  });
  const readBytes = vi.fn(async (key: string) => new TextEncoder().encode(stored.get(key) ?? ""));

  await expect(publishTartanConnectEvents(events, { writeJson, readBytes })).resolves.toBe(1);
  expect(writeJson).toHaveBeenCalledExactlyOnceWith(
    TARTANCONNECT_EVENTS_KEY,
    JSON.stringify(events),
  );
});

test("fails when the object read back differs from what was written", async () => {
  const writeJson = vi.fn(async (_key: string, _body: string) => {});
  const readBytes = vi.fn(async (_key: string) => new TextEncoder().encode("[]"));

  await expect(publishTartanConnectEvents(events, { writeJson, readBytes })).rejects.toThrow(
    "Read-back verification failed",
  );
});

test("rejects an empty or duplicate event list before writing", async () => {
  const writeJson = vi.fn(async (_key: string, _body: string) => {});
  const readBytes = vi.fn(async (_key: string) => new Uint8Array());

  await expect(publishTartanConnectEvents([], { writeJson, readBytes })).rejects.toThrow();
  await expect(
    publishTartanConnectEvents([...events, ...events], { writeJson, readBytes }),
  ).rejects.toThrow("Duplicate TartanConnect event");
  expect(writeJson).not.toHaveBeenCalled();
});
