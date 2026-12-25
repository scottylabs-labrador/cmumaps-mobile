import { expect, test, vi } from "vite-plus/test";

import { readSnapshotFiles, SNAPSHOT_SOURCES } from "./source.ts";

const geo = { latitude: 40.44, longitude: -79.94 };
const placement = { geoCenter: geo, scale: 1, angle: 0, localCenter: { x: 1, y: 2 } };
const building = {
  name: "Wean",
  osmId: "1",
  floors: ["1"],
  defaultFloor: "1",
  labelPosition: geo,
  shapes: [[geo]],
  hitbox: null,
};

const mappedRoom = {
  mapTarget: { buildingCode: "WEH", floorLevel: "1", roomId: "100" },
  space_name: "WEH 100",
  formal_name: "Wean Hall 100",
  partition_id: "",
  partition_name: "",
  max_capacity: 20,
  waitlist: "request",
  always_shared: "F",
  category: [],
  feature: [],
  layout: [{ layout_id: 1, layout_name: "Classroom", layout_capacity: 20, default_layout: "T" }],
};

const listing = {
  conceptId: 113,
  name: "Campus Cafe",
  location: "Wean Hall",
  description: null,
  imageUrl: null,
  menuUrl: null,
  schedule: { "2026-12-22": [], "2026-12-23": [{ start: 1798034400000, end: 1798063200000 }] },
};

const reservation = {
  reservation_id: 10,
  reservation_start_dt: "2026-12-23T10:00:00-05:00",
  reservation_end_dt: "2026-12-23T11:00:00-05:00",
  spaces: { space_id: 42, formal_name: "Wean Hall 100" },
  event: { event_id: 20, event_title: { nil: true } },
  registration_url: "",
};

const shuttles = {
  agency: [{ agency_name: "CMU", agency_timezone: "America/New_York" }],
  routes: [{ route_id: "r", route_short_name: "A Route", route_color: "0000A0" }],
  stops: [{ stop_id: "s", stop_name: "Campus", stop_lat: "40.44", stop_lon: "-79.94" }],
  trips: [{ trip_id: "t", route_id: "r", service_id: "day", shape_id: "shape" }],
  stop_times: [
    {
      trip_id: "t",
      stop_id: "s",
      stop_sequence: "1",
      arrival_time: "24:00:00",
      departure_time: "24:00:00",
      drop_off_type: "3",
    },
  ],
  calendar_dates: [{ service_id: "day", date: "20261223", exception_type: "1" }],
  shapes: [
    { shape_id: "shape", shape_pt_sequence: "0", shape_pt_lat: "40", shape_pt_lon: "-79" },
    { shape_id: "shape", shape_pt_sequence: "1", shape_pt_lat: "40.1", shape_pt_lon: "-79.1" },
  ],
};

const objects: Record<string, unknown> = {
  "25live-rooms.json": {
    "42": mappedRoom,
    "43": { ...mappedRoom, mapTarget: geo },
    "44": {
      ...mappedRoom,
      building_id: "",
      building_name: "",
      last_mod_dt: "2024-09-05T19:36:48-04:00",
      last_mod_user: "service25",
      fill_ratio: 0,
      crc: "00000062",
      status: "est",
    },
    "45": { ...mappedRoom, mapTarget: { buildingCode: "WEH", floorLevel: null, roomId: null } },
  },
  "buildings.json": { WEH: building },
  "connections.json": [{ room1: "WEH-100", room2: "WEH-200", type: null }],
  "eateries.json": { scrapedAt: "2026-12-22T01:50:22.294Z", listings: [listing] },
  "eatery-menus.json": { "113": "https://example.com/menu.pdf" },
  "eatery-targets.json": { "113": { buildingCode: "WEH", floorLevel: "1", room: "100" } },
  "placements.json": {
    WEH: { "1": placement },
  },
  "reservations.json": {
    "42": [reservation, { ...reservation, reservation_id: 5 }],
    "99": [{ ...reservation, spaces: { space_id: 99, formal_name: "Unmapped location" } }],
  },
  "room-types.json": { Food: [], Office: ["Office", "Office-Workspace"], Unassigned: [""] },
  "rooms.json": {
    WEH: {
      "1": {
        "100": {
          labelPosition: geo,
          type: "Room",
        },
      },
    },
  },
  "shuttles.json": shuttles,
  "stellic-courses.json": {
    "15-112": [
      {
        course: {
          id: 5637,
          code: "15-112",
          name: "Fundamentals of Programming",
          units: 12,
        },
        section_groups: [
          {
            group_name: "Lecture",
            sections: [
              {
                id: 1001,
                name: "1",
                start_date: "2027-01-11",
                end_date: "2027-04-30",
                timings: [
                  {
                    time: { start: "09:30AM", end: "10:50AM", campus_timezone: "EST" },
                    days: ["tuesday", "thursday"],
                    building: "DH",
                    room: "2210",
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  "tartanconnect-events.json": [
    {
      eventId: "1",
      eventName: "Robot Night",
      eventDates: "Sat, Dec 26, 2026 5 PM \u2013 6 PM",
      eventCategory: "Academic",
      eventLocation: "Gates Hillman 1115",
      clubName: "CMU Robotics Club",
    },
  ],
  "outlines.json": { WEH: { "1": { "100": { coordinates: [[geo]] } } } },
  "graph.json": {
    n1: {
      neighbors: {},
      coordinate: geo,
      floor: { buildingCode: "WEH", level: "1" },
      id: "n1",
      roomName: "100",
    },
  },
  "printers.json": [
    {
      sourceBuilding: "Wean Hall",
      destination: "Floor 1",
      blackAndWhite: true,
      color: false,
      letter: true,
      tabloid: false,
      duplex: true,
      copyAndScan: false,
      support: [],
      buildingCode: "WEH",
      floorLevel: "1",
      roomName: null,
    },
  ],
};

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

function reader(overrides: Record<string, Uint8Array | Error> = {}) {
  return vi.fn(async (key: string) => {
    const override = overrides[key];
    if (override instanceof Error) throw override;
    if (override) return override;
    const value = objects[key];
    if (value === undefined) throw Object.assign(new Error("missing"), { code: "NoSuchKey" });
    return encode(value);
  });
}

test("lists, reads, and formats all required snapshots in alphabetical order", async () => {
  const paths = [
    "25live-rooms.json",
    "buildings.json",
    "connections.json",
    "eateries.json",
    "eatery-menus.json",
    "eatery-targets.json",
    "graph.json",
    "outlines.json",
    "placements.json",
    "printers.json",
    "reservations.json",
    "room-types.json",
    "rooms.json",
    "shuttles.json",
    "stellic-courses.json",
    "tartanconnect-events.json",
  ];
  expect(SNAPSHOT_SOURCES.map(({ key }) => key)).toEqual(paths);
  const read = reader();
  const files = await readSnapshotFiles(read);
  expect(read.mock.calls.map(([key]) => key)).toEqual(paths);
  expect(files.map((file) => file.path)).toEqual(paths);
  for (const { path, bytes } of files) {
    const text = new TextDecoder().decode(bytes);
    const data: unknown = JSON.parse(text);
    expect(data).toEqual(objects[path]);
    expect(text).toBe(`${JSON.stringify(data, null, 2)}\n`);
  }
});

test("rejects a shuttle snapshot with a broken stop reference", async () => {
  const key = "shuttles.json";
  const invalid = { ...shuttles, stops: [{ ...shuttles.stops[0], stop_id: "other" }] };
  await expect(readSnapshotFiles(reader({ [key]: encode(invalid) }))).rejects.toThrow(
    `Invalid ${key}`,
  );
});

test.each([
  {},
  {
    "15-122": (objects["stellic-courses.json"] as Record<string, unknown>)["15-112"],
  },
  {
    "15-112": [
      {
        ...(objects["stellic-courses.json"] as Record<string, Record<string, unknown>[]>)[
          "15-112"
        ]![0],
        current: true,
      },
    ],
  },
])("rejects invalid Stellic course snapshots %#", async (invalid) => {
  await expect(
    readSnapshotFiles(reader({ "stellic-courses.json": encode(invalid) })),
  ).rejects.toThrow("Invalid stellic-courses.json");
});

test("rejects duplicate FMS descriptions in the room type snapshot", async () => {
  const key = "room-types.json";
  await expect(
    readSnapshotFiles(reader({ [key]: encode({ Office: ["Office"], Operational: ["Office"] }) })),
  ).rejects.toThrow(`Invalid ${key}`);
});

test("requires a valid connections snapshot", async () => {
  const key = "connections.json";
  await expect(readSnapshotFiles(reader({ [key]: new Error("missing") }))).rejects.toThrow(
    `Cannot read ${key}`,
  );
  await expect(
    readSnapshotFiles(reader({ [key]: encode([{ room1: "WEH-100", room2: "WEH-200" }]) })),
  ).rejects.toThrow(`Invalid ${key}`);
});

test("requires the reservations snapshot but accepts an empty calendar", async () => {
  const key = "reservations.json";
  await expect(readSnapshotFiles(reader({ [key]: new Error("missing") }))).rejects.toThrow(
    `Cannot read ${key}`,
  );
  await expect(
    readSnapshotFiles(reader({ [key]: encode({ "99": [reservation] }) })),
  ).rejects.toThrow(`Invalid ${key}`);
  const files = await readSnapshotFiles(reader({ [key]: encode({}) }));
  expect(files.find(({ path }) => path === key)?.bytes).toEqual(new TextEncoder().encode("{}\n"));
});

test.each([
  ["eateries.json", { scrapedAt: "2026-12-22T01:50:22.294Z", listings: [listing, listing] }],
  [
    "eateries.json",
    {
      scrapedAt: "2026-12-22T01:50:22.294Z",
      listings: [{ ...listing, schedule: { "2026-12-22": [{ start: 2, end: 1 }] } }],
    },
  ],
  ["eatery-menus.json", { "113": "ftp://example.com/menu.pdf" }],
  ["eatery-targets.json", { "113": { outside: { latitude: 91, longitude: 0 } } }],
] as const)("rejects invalid dining data in %s (%#)", async (path, data) => {
  await expect(readSnapshotFiles(reader({ [path]: encode(data) }))).rejects.toThrow(
    `Invalid ${path}`,
  );
});

test("ignores 25Live object key moves, including inside array entries", async () => {
  const key = "25live-rooms.json";
  const assign_buffer = { assign_buffer_perm: "assign", assign_buffer_duration: "P60D" };
  const layout = [
    { layout_id: 2, layout_name: "Seminar", layout_capacity: 12, default_layout: "F" },
    ...mappedRoom.layout,
  ];
  const before = { "42": { assign_buffer, ...mappedRoom, layout } };
  const after = {
    "42": {
      ...mappedRoom,
      mapTarget: { roomId: "100", floorLevel: "1", buildingCode: "WEH" },
      layout: layout.map(({ default_layout, ...entry }) => ({ default_layout, ...entry })),
      assign_buffer: { assign_buffer_duration: "P60D", assign_buffer_perm: "assign" },
    },
  };

  const files = await readSnapshotFiles(reader({ [key]: encode(before) }));
  await expect(readSnapshotFiles(reader({ [key]: encode(after) }))).resolves.toEqual(files);
  const text = new TextDecoder().decode(files.find(({ path }) => path === key)?.bytes);
  const room = JSON.parse(text)["42"];
  expect(room).toEqual(before["42"]);
  expect(Object.keys(room)).toEqual([
    "mapTarget",
    "space_name",
    "formal_name",
    "partition_id",
    "partition_name",
    "max_capacity",
    "waitlist",
    "always_shared",
    "assign_buffer",
    "category",
    "feature",
    "layout",
  ]);
  expect(Object.keys(room.mapTarget)).toEqual(["buildingCode", "floorLevel", "roomId"]);
  expect(Object.keys(room.assign_buffer)).toEqual(["assign_buffer_perm", "assign_buffer_duration"]);
  expect(Object.keys(room.layout[0])).toEqual([
    "layout_id",
    "layout_name",
    "layout_capacity",
    "default_layout",
  ]);
});

test("uses schema order without applying transformations to printer values", async () => {
  const key = "printers.json";
  const support = [{ href: " https://example.com ", label: " Help ", type: "link" }];
  const printer = {
    roomName: null,
    floorLevel: "1",
    buildingCode: "WEH",
    support,
    copyAndScan: false,
    duplex: true,
    tabloid: false,
    letter: true,
    color: false,
    blackAndWhite: true,
    destination: "Floor 1",
    sourceBuilding: " Wean Hall ",
  };
  const files = await readSnapshotFiles(reader({ [key]: encode([printer]) }));
  const text = new TextDecoder().decode(files.find(({ path }) => path === key)?.bytes);
  const [result] = JSON.parse(text);
  expect(result).toEqual(printer);
  expect(Object.keys(result)).toEqual(Object.keys(printer).reverse());
  expect(Object.keys(result.support[0])).toEqual(["type", "label", "href"]);
});

test("sorts dynamic keys and untyped objects while preserving schema order around them", async () => {
  const key = "graph.json";
  const node = (id: string) => ({
    id,
    floor: { level: "1", buildingCode: "WEH" },
    coordinate: { longitude: -79.94, latitude: 40.44 },
    neighbors: { z: { toFloorInfo: { z: 1, a: { z: 2, a: 3 } }, dist: 5 }, a: { dist: 6 } },
  });
  const input = { z: node("z"), a: node("a") };
  const files = await readSnapshotFiles(reader({ [key]: encode(input) }));
  const text = new TextDecoder().decode(files.find(({ path }) => path === key)?.bytes);
  const result = JSON.parse(text);
  expect(result).toEqual(input);
  expect(Object.keys(result)).toEqual(["a", "z"]);
  expect(Object.keys(result.z)).toEqual(["neighbors", "coordinate", "floor", "id"]);
  expect(Object.keys(result.z.neighbors)).toEqual(["a", "z"]);
  expect(Object.keys(result.z.neighbors.z)).toEqual(["dist", "toFloorInfo"]);
  expect(Object.keys(result.z.neighbors.z.toFloorInfo.a)).toEqual(["a", "z"]);
});

test("produces identical GitHub files for compact and formatted bucket JSON", async () => {
  const formatted = new TextEncoder().encode(
    `  ${JSON.stringify(objects["graph.json"], null, 4)}\n`,
  );
  const expected = await readSnapshotFiles(reader());
  await expect(readSnapshotFiles(reader({ "graph.json": formatted }))).resolves.toEqual(expected);
});

test.each([
  { center: geo, pdfCenter: placement.localCenter, scale: 1, angle: 0 },
  { ...placement, center: geo, pdfCenter: placement.localCenter },
])("rejects legacy placement keys", async (floorPlacement) => {
  const bytes = encode({ WEH: { "1": floorPlacement } });
  await expect(readSnapshotFiles(reader({ "placements.json": bytes }))).rejects.toThrow(
    "Invalid placements.json",
  );
});

test("writes all floor-keyed snapshots in shared floor order without dropping floors", async () => {
  const inputLevels = ["12", "B.5", "G", "A", "2", "1", "4M", "M", "BM", "1M", "L", "B", "AM"];
  const floorFiles = {
    "placements.json": (level: string) => ({ ...placement, angle: level.length }),
    "rooms.json": (level: string) => ({ [`${level}00`]: { labelPosition: geo, type: "Room" } }),
    "outlines.json": (level: string) => ({ [`${level}00`]: { coordinates: [[geo]] } }),
  };
  const overrides = (levels: string[]): Record<string, Uint8Array> =>
    Object.fromEntries(
      Object.entries(floorFiles).map(([path, makeFloor]) => [
        path,
        // Build the input text directly so numeric keys can appear anywhere.
        new TextEncoder().encode(
          `{"WEH":{${levels.map((level) => `${JSON.stringify(level)}:${JSON.stringify(makeFloor(level))}`).join(",")}}}`,
        ),
      ]),
    );

  const input = overrides(inputLevels);
  const files = await readSnapshotFiles(reader(input));
  const decoder = new TextDecoder();
  const orderedFiles = files.filter(({ path }) => Object.hasOwn(floorFiles, path));
  expect(orderedFiles).toHaveLength(3);
  for (const { path, bytes } of orderedFiles) {
    const text = decoder.decode(bytes);
    const keys = [...text.matchAll(/^    "([^"]+)":/gm)].map((match) => match[1]);
    expect(keys).toEqual(["B", "BM", "A", "AM", "L", "G", "1", "1M", "M", "2", "4M", "B.5", "12"]);
    expect(JSON.parse(text)).toEqual(JSON.parse(decoder.decode(input[path])));
    if (path === "placements.json") {
      expect(Object.keys(JSON.parse(text).WEH.B)).toEqual([
        "geoCenter",
        "scale",
        "angle",
        "localCenter",
      ]);
    }
  }
  await expect(readSnapshotFiles(reader(overrides([...inputLevels].reverse())))).resolves.toEqual(
    files,
  );
});

test.each([
  ["placements.json", { WEH: { Z: placement } }],
  ["rooms.json", { WEH: { Z: {} } }],
  ["outlines.json", { WEH: { "1": { "100": { coordinates: [[geo]] } }, Z: {} } }],
] as const)("rejects an unlisted floor in %s", async (path, data) => {
  await expect(readSnapshotFiles(reader({ [path]: encode(data) }))).rejects.toThrow(
    `${path}: unlisted floor WEH/Z`,
  );
});

test.each(Object.keys(objects))("requires %s", async (path) => {
  const missing = Object.assign(new Error(`missing ${path}`), { code: "NoSuchKey" });
  await expect(readSnapshotFiles(reader({ [path]: missing }))).rejects.toThrow(missing.message);
});

test("rejects room files with unmatched outlines", async () => {
  await expect(readSnapshotFiles(reader({ "outlines.json": encode({}) }))).rejects.toThrow(
    "Missing floorplan outline: WEH/1/100",
  );
});

test("rejects a file that does not match its schema", async () => {
  await expect(
    readSnapshotFiles(reader({ "buildings.json": encode({ WEH: { name: 1 } }) })),
  ).rejects.toThrow("Invalid buildings.json");
});

test.each([
  {},
  { "0": mappedRoom },
  { "42": { ...mappedRoom, mapTarget: null } },
  { "42": { ...mappedRoom, mapTarget: { ...geo, latitude: 91 } } },
  { "42": { ...mappedRoom, mapTarget: { ...mappedRoom.mapTarget, floorLevel: null } } },
])("rejects invalid 25Live room mappings %#", async (rooms) => {
  await expect(readSnapshotFiles(reader({ "25live-rooms.json": encode(rooms) }))).rejects.toThrow(
    "Invalid 25live-rooms.json",
  );
});

test("rejects graph entries that still use UUID room references", async () => {
  await expect(
    readSnapshotFiles(
      reader({
        "graph.json": encode({
          n1: {
            neighbors: {},
            coordinate: geo,
            floor: { buildingCode: "WEH", level: "1" },
            id: "n1",
            roomId: "r1",
          },
        }),
      }),
    ),
  ).rejects.toThrow("Invalid graph.json");
});

test("rejects text that is not JSON", async () => {
  await expect(
    readSnapshotFiles(reader({ "placements.json": new TextEncoder().encode("{oops") })),
  ).rejects.toThrow("Invalid placements.json");
});

test("fails when an object cannot be read", async () => {
  const read = reader({ "printers.json": new Error("access denied") });
  await expect(readSnapshotFiles(read)).rejects.toThrow("Cannot read printers.json: access denied");
});
