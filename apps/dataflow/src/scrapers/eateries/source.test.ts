import { afterEach, expect, test, vi } from "vite-plus/test";
import { fetchEateries } from "./source.ts";

// Markup follows the live CMU Dining pages, with layout attributes omitted.
const card = (id: number) =>
  `<div class="card"><div class="cardTop"><h3 class="name" onclick="location.href = 'Concept/${id}'">X</h3></div>
  <div class="cardBottom"><div class="links"><a href="Concept/${id}"><img src="x.png"></a></div></div></div>`;
const list = (ids: number[]) =>
  `<html><body><div class="conceptCards">${ids.map(card).join("")}</div></body></html>`;

const detail = ({
  title = "HUNAN EXPRESS",
  location = "Newell-Simon Atrium",
  menu = "",
  schedule,
}: {
  title?: string;
  location?: string;
  menu?: string;
  schedule: string[];
}) => `<html><head><base href="https://apps.studentaffairs.cmu.edu/dining/conceptinfo/"></head><body>
<div class="conceptDetail"><div class="columnLeft"><h1 class="title">${title}</h1>
<div class="location">
  Location: <a href="https://www.google.com/maps/place/40.44,-79.94">${location}</a></div>
<div class="description"><p>Authentic Chinese cuisine.</p><p>Boba tea too.</p></div>
<h2>Hours</h2>
<div class="nextSevenSchedule"><ul class="schedule">${schedule
  .map(
    (row) =>
      `<li><div><strong>${row.split(" ")[0]}</strong> ${row.split(" ").slice(1).join(" ")}</div></li>`,
  )
  .join("")}</ul></div></div>
<div class="columnRight"><div class="conceptImage"><img src="https://img.example/pics/110.jpg"></div>
<div class="navItems">${menu}</div></div></div></body></html>`;

const html = (body: string) =>
  new Response(body, {
    headers: { "Content-Type": "text/html", Date: "Wed, 16 Dec 2026 12:00:00 GMT" },
  });

function serve(pages: Record<string, Response | (() => Response)>) {
  const fetchPage = vi.fn(async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const page = pages[url];
    if (!page) throw new Error(`Unexpected request: ${url}`);
    return typeof page === "function" ? page() : page.clone();
  });
  vi.stubGlobal("fetch", fetchPage);
  return fetchPage;
}

const LIST = "https://apps.studentaffairs.cmu.edu/dining/conceptinfo/?page=listConcepts";
const concept = (id: number) =>
  `https://apps.studentaffairs.cmu.edu/dining/conceptinfo/Concept/${id}`;
const ny = (iso: string) => Date.parse(`${iso}-05:00`);

afterEach(() => vi.unstubAllGlobals());

test("reads name, location, description, image, and menu from the official pages", async () => {
  serve({
    [LIST]: html(list([110])),
    [concept(110)]: html(
      detail({
        menu: '<a id="getMenu" href="https://menus.example/110.pdf">Menu</a>',
        schedule: ["Wednesday December 16, 11:00 AM - 7:00 PM"],
      }),
    ),
  });
  expect(await fetchEateries()).toEqual([
    {
      conceptId: 110,
      name: "HUNAN EXPRESS",
      location: "Newell-Simon Atrium",
      description: "Authentic Chinese cuisine. Boba tea too.",
      imageUrl: "https://img.example/pics/110.jpg",
      menuUrl: "https://menus.example/110.pdf",
      schedule: { "2026-12-16": [{ start: ny("2026-12-16T11:00"), end: ny("2026-12-16T19:00") }] },
    },
  ]);
});

test("has no menu link when CMU Dining publishes none", async () => {
  serve({
    [LIST]: html(list([110])),
    [concept(110)]: html(detail({ schedule: ["Wednesday December 16, CLOSED"] })),
  });
  const [eatery] = await fetchEateries();
  expect(eatery?.menuUrl).toBeNull();
  expect(eatery?.schedule).toEqual({ "2026-12-16": [] });
});

test("handles closed days, overnight hours, and several ranges in one day", async () => {
  serve({
    [LIST]: html(list([1])),
    [concept(1)]: html(
      detail({
        schedule: [
          "Wednesday December 16, 8:00 AM - 2:00 PM, 5:00 PM - 2:00 AM",
          "Thursday December 17, CLOSED",
          "Friday December 18, 11:30 AM - 1:00 PM",
        ],
      }),
    ),
  });
  const [eatery] = await fetchEateries();
  expect(eatery?.schedule).toEqual({
    "2026-12-16": [
      { start: ny("2026-12-16T08:00"), end: ny("2026-12-16T14:00") },
      { start: ny("2026-12-16T17:00"), end: ny("2026-12-17T02:00") },
    ],
    "2026-12-17": [],
    "2026-12-18": [{ start: ny("2026-12-18T11:30"), end: ny("2026-12-18T13:00") }],
  });
});

test("does not infer published dates from gaps or overnight hours", async () => {
  serve({
    [LIST]: html(list([1])),
    [concept(1)]: html(
      detail({
        schedule: ["Saturday December 19, CLOSED", "Wednesday December 16, 9:00 PM - 2:00 AM"],
      }),
    ),
  });
  const [eatery] = await fetchEateries();
  expect(eatery?.schedule).toEqual({
    "2026-12-16": [{ start: ny("2026-12-16T21:00"), end: ny("2026-12-17T02:00") }],
    "2026-12-19": [],
  });
});

test("keeps back-to-back 24 hour days under their published dates", async () => {
  serve({
    [LIST]: html(list([1])),
    [concept(1)]: html(
      detail({
        schedule: ["Wednesday December 16, Open 24 hrs", "Thursday December 17, 24 hours"],
      }),
    ),
  });
  const [eatery] = await fetchEateries();
  expect(eatery?.schedule).toEqual({
    "2026-12-16": [{ start: ny("2026-12-16T00:00"), end: ny("2026-12-17T00:00") }],
    "2026-12-17": [{ start: ny("2026-12-17T00:00"), end: ny("2026-12-18T00:00") }],
  });
});

test("uses Pittsburgh time across a daylight saving change", async () => {
  serve({
    [LIST]: html(list([1])),
    [concept(1)]: new Response(
      detail({
        schedule: ["Saturday March 7, 9:00 AM - 5:00 PM", "Sunday March 8, 9:00 AM - 5:00 PM"],
      }),
      { headers: { Date: "Sat, 07 Mar 2026 12:00:00 GMT" } },
    ),
  });
  const [eatery] = await fetchEateries();
  // Clocks moved forward at 2:00 AM on March 8, so the same wall clock is an hour earlier in UTC.
  expect(Object.values(eatery?.schedule ?? {}).flat()).toEqual([
    {
      start: Date.parse("2026-03-07T09:00:00-05:00"),
      end: Date.parse("2026-03-07T17:00:00-05:00"),
    },
    {
      start: Date.parse("2026-03-08T09:00:00-04:00"),
      end: Date.parse("2026-03-08T17:00:00-04:00"),
    },
  ]);
});

test("reads the year from the page date when the week crosses New Year", async () => {
  serve({
    [LIST]: html(list([1])),
    [concept(1)]: new Response(
      detail({
        schedule: [
          "Thursday December 31, 9:00 AM - 5:00 PM",
          "Friday January 1, 9:00 AM - 5:00 PM",
        ],
      }),
      { headers: { Date: "Thu, 31 Dec 2026 15:00:00 GMT" } },
    ),
  });
  const [eatery] = await fetchEateries();
  expect(
    Object.values(eatery?.schedule ?? {})
      .flat()
      .map((h) => h.start),
  ).toEqual([ny("2026-12-31T09:00"), ny("2027-01-01T09:00")]);
  expect(Object.keys(eatery?.schedule ?? {})).toEqual(["2026-12-31", "2027-01-01"]);
});

test("fails rather than publishing a partial list", async () => {
  serve({
    [LIST]: html(list([1, 2])),
    [concept(1)]: html(detail({ schedule: ["Wednesday December 16, CLOSED"] })),
    [concept(2)]: new Response("down", { status: 503 }),
  });
  await expect(fetchEateries()).rejects.toThrow("HTTP 503");
});

test("rejects an empty directory, a duplicate concept, and a page without a schedule", async () => {
  serve({ [LIST]: html(list([])) });
  await expect(fetchEateries()).rejects.toThrow("Empty CMU Dining directory");

  serve({ [LIST]: html(list([1, 1])) });
  await expect(fetchEateries()).rejects.toThrow("Duplicate dining concept ID: 1");

  serve({
    [LIST]: html(list([1])),
    [concept(1)]: html(detail({ schedule: [] })),
  });
  await expect(fetchEateries()).rejects.toThrow("Missing dining schedule");
});

test("rejects schedule text it cannot read", async () => {
  serve({
    [LIST]: html(list([1])),
    [concept(1)]: html(detail({ schedule: ["Wednesday December 16, by appointment"] })),
  });
  await expect(fetchEateries()).rejects.toThrow("Invalid dining hours");
});
