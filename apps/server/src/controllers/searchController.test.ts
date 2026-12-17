import { expect, test, vi } from "vite-plus/test";
import type { Document, SearchIndex } from "../utils/search/types.ts";

vi.mock("../lib/authentication.ts", () => ({ OIDC_AUTH: "oidc", BEARER_AUTH: "bearer" }));
vi.mock("../services/eateryCache.ts", () => ({
  eateryCache: { get: async () => ({ documents: {}, index: {}, avgDl: 0 }) },
}));
vi.mock("../services/mapCache.ts", () => {
  const keys = Array.from({ length: 22 }, (_, i) => `room-${String(i).padStart(2, "0")}`).reverse();
  const documents = Object.fromEntries(
    keys.map((id) => [
      id,
      {
        id,
        type: "room",
        nameWithSpace: id,
        fullNameWithSpace: id,
        labelPosition: null,
        alias: "",
        numTerms: 1,
      } satisfies Document,
    ]),
  );
  const index: SearchIndex = { "#a#": keys.map((id) => [id, 1]) };
  return { mapCache: { get: async () => ({ search: { documents, index, avgDl: 1 } }) } };
});

import { SearchController } from "./searchController.ts";

const controller = new SearchController();

test("pages tied scores by document key and stops on an exact final page", async () => {
  const first = await controller.searchPage("a", 0, 11);
  const second = await controller.searchPage("a", first.nextOffset!, 11);
  expect(first.nextOffset).toBe(11);
  expect(second.nextOffset).toBeNull();
  expect([...first.items, ...second.items].map(({ id }) => id)).toEqual(
    Array.from({ length: 22 }, (_, i) => `room-${String(i).padStart(2, "0")}`),
  );
});

test("defaults to 20 results, supports a short last page, and returns empty pages", async () => {
  const first = await controller.searchPage("a");
  expect(first.items).toHaveLength(20);
  expect(first.nextOffset).toBe(20);
  expect(await controller.searchPage("a", 20)).toMatchObject({
    items: [{ id: "room-20" }, { id: "room-21" }],
    nextOffset: null,
  });
  expect(await controller.searchPage("a", 22)).toEqual({ items: [], nextOffset: null });
  expect(await controller.searchPage("z")).toEqual({ items: [], nextOffset: null });
});

test.each([
  [-1, 20],
  [1.5, 20],
  [Number.MAX_SAFE_INTEGER + 1, 20],
  [0, 0],
  [0, 1.5],
  [0, 101],
])("rejects offset %s and limit %s when either is out of bounds", async (offset, limit) => {
  await expect(controller.searchPage("a", offset, limit)).rejects.toMatchObject({ status: 400 });
});

test("Food scope reports the evaluation time it was given", async () => {
  expect(
    await controller.searchPage("a", 0, 20, undefined, undefined, "food", undefined, 1_000),
  ).toEqual({
    items: [],
    nextOffset: null,
    evaluatedAt: 1_000,
  });
  const fresh = await controller.searchPage("a", 0, 20, undefined, undefined, "food");
  expect(fresh.evaluatedAt).toEqual(expect.any(Number));
});

test.each([
  ["a time outside Food scope", undefined, 1_000],
  ["a time with Printer scope", "printer", 1_000],
  ["a negative time", "food", -1],
  ["a fractional time", "food", 1.5],
  ["a time beyond the valid date range", "food", 8.64e15 + 1],
] as const)("rejects %s", async (_name, scope, at) => {
  await expect(
    controller.searchPage("a", 0, 20, undefined, undefined, scope, undefined, at),
  ).rejects.toMatchObject({ status: 400 });
});

test("capabilities are rejected outside Printer scope, including Food scope", async () => {
  await expect(
    controller.searchPage("a", 0, 20, undefined, undefined, "food", "color"),
  ).rejects.toMatchObject({ status: 400 });
});
