import { expect, test, vi } from "vite-plus/test";

vi.mock("bun", () => ({ S3Client: vi.fn() }));

import { formatSupportPhone, parsePrinterTable, publishPrinters } from "./snapshot.ts";

// Representative rows from the live CMU table, with layout attributes omitted.
const header = `<tr>
  <td><strong>Building</strong></td><td><strong>Location</strong></td>
  <td>Black &amp; White</td><td>Color</td><td>Letter-sized (8.5 x 11)</td>
  <td>Tabloid (11 x 17)</td><td>Double-sided (Duplex)</td><td>Copy and Scan</td>
  <td>Printing Support</td>
</tr>`;
const dot = '<img alt="" src="dot.svg">';
const support = '<a href="mailto:it-help@cmu.edu">Computing Services</a>, 412-268-4357 (HELP)';
const library = "University Libraries Staff on Duty";

function row(building: string, location: string, flags: string, help: string) {
  const capabilities = flags
    .split("")
    .map((flag) => `<td>${flag === "1" ? dot : ""}</td>`)
    .join("");
  return `<tr><td>${building}</td><td>${location}</td>${capabilities}<td>${help}</td></tr>`;
}

const baker = row("Baker Hall", "Floor 1, 140 Corridor", "101010", support);
const fixture = `<table>${header}${baker}
  ${row("Hamburg Hall", "A-Level", "101010", support)}
  ${row("Hunt Library", "Floor 1, Floor 4", "111111", library)}
  ${row("Tepper Quad", "<span>2104, 2202, Floor 3, and 3805</span>", "101010", support)}
  ${row("Wean Hall", "Sorrells Library, Floor 4", "111111", library)}
</table>`;

const map = {
  buildings: [
    { buildingCode: "BH", name: "Baker Hall" },
    { buildingCode: "HBH", name: "Hamburg Hall" },
    { buildingCode: "HL", name: "Hunt Library" },
    { buildingCode: "TEP", name: "Tepper Building" },
    { buildingCode: "WEH", name: "Wean Hall" },
  ],
  floors: [
    { buildingCode: "BH", floorLevel: "1" },
    { buildingCode: "HBH", floorLevel: "A" },
    { buildingCode: "HL", floorLevel: "1" },
    { buildingCode: "HL", floorLevel: "4" },
    { buildingCode: "TEP", floorLevel: "2" },
    { buildingCode: "TEP", floorLevel: "3" },
    { buildingCode: "WEH", floorLevel: "4" },
  ],
  rooms: [
    { buildingCode: "BH", floorLevel: "1", name: "140", aliases: [] },
    { buildingCode: "TEP", floorLevel: "2", name: "2104", aliases: [] },
    { buildingCode: "TEP", floorLevel: "2", name: "2202", aliases: [] },
    { buildingCode: "TEP", floorLevel: "3", name: "3805", aliases: [] },
    {
      buildingCode: "WEH",
      floorLevel: "4",
      name: "4400",
      aliases: ["Sorrells Library"],
    },
  ],
};

test("preserves capability column positions, support links, and qualified locations", () => {
  const printers = parsePrinterTable(`<table><tr><td>Other</td></tr></table>${fixture}`);
  expect(printers[0]).toEqual({
    sourceBuilding: "Baker Hall",
    destination: "Floor 1, 140 Corridor",
    blackAndWhite: true,
    color: false,
    letter: true,
    tabloid: false,
    duplex: true,
    copyAndScan: false,
    support: [
      { type: "link", label: "Email Computing Services", href: "mailto:it-help@cmu.edu" },
      { type: "link", label: "Call 412-268-4357 (HELP)", href: "tel:4122684357" },
    ],
  });
  expect(printers.at(-1)).toMatchObject({
    destination: "Sorrells Library, Floor 4",
    support: [{ type: "text", value: `Contact ${library}` }],
  });
});

test("formats support phones for Call labels", () => {
  expect(formatSupportPhone("412-268-4357")).toBe("412-268-4357");
  expect(formatSupportPhone("+14122683425")).toBe("412-268-3425");
  expect(formatSupportPhone("4122684357")).toBe("412-268-4357");
});

test("splits multiple floors and mixed room and floor stops", () => {
  const printers = parsePrinterTable(fixture);
  expect(printers.map(({ destination }) => destination)).toEqual([
    "Floor 1, 140 Corridor",
    "A-Level",
    "Floor 1",
    "Floor 4",
    "2104",
    "2202",
    "Floor 3",
    "3805",
    "Sorrells Library, Floor 4",
  ]);
});

function memoryStore() {
  const stored = new Map<string, string>();
  return {
    writeJson: vi.fn(async (key: string, body: string) => {
      stored.set(key, body);
    }),
    readBytes: vi.fn(async (key: string) => new TextEncoder().encode(stored.get(key) ?? "")),
  };
}

test("publishes minified, validated JSON at the agreed S3 key", async () => {
  const store = memoryStore();
  const fetchPage = vi.fn(async () => new Response(fixture));
  await expect(publishPrinters(map, store, fetchPage)).resolves.toBe(9);
  expect(store.writeJson).toHaveBeenCalledExactlyOnceWith("printers.json", expect.any(String));
  expect(store.readBytes).toHaveBeenCalledExactlyOnceWith("printers.json");
  const body = store.writeJson.mock.calls[0]?.[1] ?? "";
  const data: unknown = JSON.parse(body);
  expect(body).toBe(JSON.stringify(data));
  expect(data).toMatchObject([
    { buildingCode: "BH", floorLevel: "1", roomName: "140" },
    { buildingCode: "HBH", floorLevel: "A", roomName: null },
    { buildingCode: "HL", floorLevel: "1", roomName: null },
    { buildingCode: "HL", floorLevel: "4", roomName: null },
    { buildingCode: "TEP", floorLevel: "2", roomName: "2104" },
    { buildingCode: "TEP", floorLevel: "2", roomName: "2202" },
    { buildingCode: "TEP", floorLevel: "3", roomName: null },
    { buildingCode: "TEP", floorLevel: "3", roomName: "3805" },
    { buildingCode: "WEH", floorLevel: "4", roomName: "4400" },
  ]);
});

test("maps Intersection Lounge to the verified Plaza floor without guessing a Room", async () => {
  const html = `<table>${header}${row("Margaret Morrison Plaza (MMP)", "Intersection Lounge", "101010", support)}</table>`;
  const store = memoryStore();
  await expect(
    publishPrinters(
      {
        buildings: [
          { buildingCode: "MMA", name: "Margaret Morrison Apartments Greek Housing" },
          { buildingCode: "MMC", name: "Margaret Morrison Apartments C & Plaza" },
        ],
        floors: [
          { buildingCode: "MMC", floorLevel: "1" },
          { buildingCode: "MMC", floorLevel: "A" },
        ],
        rooms: [
          { buildingCode: "MMC", floorLevel: "A", name: "A20", aliases: [] },
          { buildingCode: "MMC", floorLevel: "A", name: "A22", aliases: [] },
        ],
      },
      store,
      async () => new Response(html),
    ),
  ).resolves.toBe(1);
  expect(JSON.parse(store.writeJson.mock.calls[0]?.[1] ?? "")).toMatchObject([
    { destination: "Intersection Lounge", buildingCode: "MMC", floorLevel: "A", roomName: null },
  ]);
});

test("converts support markup to structured parts without copying HTML", () => {
  const help = '<a href="tel:+14122684357"><strong>Call</strong></a><br>&lt;desk&gt;';
  const html = `<table>${header}${row("Baker Hall", "Floor 1", "101010", help)}</table>`;
  expect(parsePrinterTable(html)[0]?.support).toEqual([
    { type: "link", label: "Call 412-268-4357", href: "tel:+14122684357" },
    { type: "text", value: "<desk>" },
  ]);
});

test("does not write an object when the HTTP response or source table is invalid", async () => {
  const invalid = [
    new Response(fixture, { status: 503 }),
    new Response("<html>Missing table</html>"),
    new Response(`<table>${header}</table>`),
    new Response(`<table>${header}${baker}${baker}</table>`),
    new Response(fixture.replace(dot, "unknown")),
    new Response(fixture.replace("<td></td>", "")),
    new Response(fixture.replace("mailto:it-help@cmu.edu", "javascript:void(0)")),
    new Response(fixture.replace("Baker Hall", "Unmapped Hall")),
    new Response(fixture.replace("A-Level", "Unmapped room")),
    new Response(`<table>${header}${baker}${row("Baker Hall", "140", "101010", support)}</table>`),
  ];
  for (const response of invalid) {
    const store = memoryStore();
    await expect(publishPrinters(map, store, async () => response)).rejects.toThrow();
    expect(store.writeJson).not.toHaveBeenCalled();
  }
});
