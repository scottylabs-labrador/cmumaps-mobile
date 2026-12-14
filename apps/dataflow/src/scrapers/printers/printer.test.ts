import { expect, test, vi } from "vite-plus/test";
import { parsePrinterTable, publishPrinters } from "./printer.ts";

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

test("preserves capability column positions, support links, and qualified locations", () => {
  const printers = parsePrinterTable(`<table><tr><td>Other</td></tr></table>${fixture}`);
  expect(printers[0]).toEqual({
    sourceBuilding: "Baker Hall",
    sourceLocation: "Floor 1, 140 Corridor",
    destination: "Floor 1, 140 Corridor",
    blackAndWhite: true,
    color: false,
    letter: true,
    tabloid: false,
    duplex: true,
    copyAndScan: false,
    supportText: "[Computing Services](mailto:it-help@cmu.edu), 412-268-4357 (HELP)",
  });
  expect(printers.at(-1)).toMatchObject({
    destination: "Sorrells Library, Floor 4",
    supportText: library,
  });
});

test("splits multiple floors and mixed room and floor stops while preserving source text", () => {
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
  expect(printers[4]?.sourceLocation).toBe("2104, 2202, Floor 3, and 3805");
});

test("publishes one validated JSON object at the agreed S3 key", async () => {
  const write = vi.fn(async () => {});
  const fetchPage = vi.fn(async () => new Response(fixture));
  await expect(publishPrinters(write, fetchPage)).resolves.toBe(9);
  expect(write).toHaveBeenCalledExactlyOnceWith(
    "floorplans/printers.json",
    `${JSON.stringify(parsePrinterTable(fixture), null, 2)}\n`,
  );
});

test("does not write an object when the HTTP response or source table is invalid", async () => {
  const invalid = [
    new Response(fixture, { status: 503 }),
    new Response("<html>Missing table</html>"),
    new Response(`<table>${header}</table>`),
    new Response(`<table>${header}${baker}${baker}</table>`),
    new Response(fixture.replace(dot, "unknown")),
    new Response(fixture.replace("<td></td>", "")),
  ];
  for (const response of invalid) {
    const write = vi.fn(async () => {});
    await expect(publishPrinters(write, async () => response)).rejects.toThrow();
    expect(write).not.toHaveBeenCalled();
  }
});
