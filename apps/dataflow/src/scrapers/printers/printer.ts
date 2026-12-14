import { type CheerioAPI, load } from "cheerio";
import { type Env, readEnv } from "../../deserializer/env.ts";
import { PRINTERS_KEY, type PrinterSnapshot, printersSchema } from "./printerSnapshot.ts";

const SOURCE_URL = "https://www.cmu.edu/computing/services/endpoint/printing-kiosks/locations.html";

const headers = [
  "Building",
  "Location",
  "Black & White",
  "Color",
  "Letter-sized (8.5 x 11)",
  "Tabloid (11 x 17)",
  "Double-sided (Duplex)",
  "Copy and Scan",
  "Printing Support",
];

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
const floor = /^(?:Floor\s+[\w-]+|[A-Z]-Level)$/i;
const room = /^(?:[A-Z]*\d+[A-Z]*)$/i;

function splitDestinations(location: string): string[] {
  const parts = location.split(/,\s*(?:and\s+)?/i);
  const [first = "", second = ""] = parts;
  // A floor followed by a Room or corridor is one floor-qualified destination.
  if (parts.length === 2 && floor.test(first) && !floor.test(second)) return [location];
  if (parts.length > 1 && parts.every((part) => floor.test(part) || room.test(part))) {
    return parts;
  }
  // Named locations can contain commas, for example "Sorrells Library, Floor 4".
  return [location];
}

const markdownText = (text: string) => text.replace(/[\\`*_[\]<>~]/g, "\\$&");

type HtmlContents = ReturnType<ReturnType<CheerioAPI["root"]>["contents"]>;

function supportMarkdown($: CheerioAPI, contents: HtmlContents) {
  const nodeText = (node: HtmlContents[number]): string => {
    if (node.type === "text") return markdownText(node.data);
    if (node.type === "comment" || node.type === "script" || node.type === "style") return "";
    if (node.type === "tag" && node.name === "br") return " ";
    const text = $(node).contents().toArray().map(nodeText).join("");
    if (node.type !== "tag" || node.name !== "a") return text;

    const href = $(node).attr("href");
    if (!href) throw new Error("Printer support link has no href");
    const url = new URL(href, SOURCE_URL);
    if (!["http:", "https:", "mailto:", "tel:"].includes(url.protocol)) {
      throw new Error(`Unsupported printer support link protocol: ${url.protocol}`);
    }
    return `[${normalize(text)}](${url.href.replace(/[()<>\s\\]/g, encodeURIComponent)})`;
  };
  return normalize(contents.toArray().map(nodeText).join(""));
}

export function parsePrinterTable(html: string): PrinterSnapshot {
  const $ = load(html);
  const matchingTables = $("table")
    .toArray()
    .filter((table) => {
      const cells = $(table).find("tr").first().children("td, th").toArray();
      const labels = cells.map((cell) => normalize($(cell).text()));
      return headers.every((header) => labels.includes(header));
    });
  if (matchingTables.length !== 1) throw new Error("Expected one CMU printer table");

  const rows = $(matchingTables[0]).find("tr").toArray();
  const columns = $(rows[0])
    .children("td, th")
    .toArray()
    .map((cell) => normalize($(cell).text()));
  if (columns.length !== headers.length) throw new Error("Unexpected CMU printer table columns");

  return printersSchema.parse(
    rows.slice(1).flatMap((row, index) => {
      const cells = $(row).children("td, th").toArray();
      if (
        cells.length !== columns.length ||
        cells.some((cell) => $(cell).is("[colspan], [rowspan]"))
      ) {
        throw new Error(`Unexpected cells on CMU printer row ${index + 1}`);
      }
      const cell = (header: string) => cells[columns.indexOf(header)];
      const text = (header: string) => normalize($(cell(header)).text());
      const capability = (header: string) => {
        const images = $(cell(header)).find("img").toArray();
        if (text(header) === "" && images.length === 0) return false;
        const src = images.length === 1 ? $(images[0]).attr("src") : undefined;
        if (text(header) === "" && src && new URL(src, SOURCE_URL).pathname.endsWith("/dot.svg")) {
          return true;
        }
        throw new Error(`Unrecognized ${header} marker on CMU printer row ${index + 1}`);
      };
      const sourceBuilding = text("Building");
      const sourceLocation = text("Location");
      const listing = {
        sourceBuilding,
        sourceLocation,
        blackAndWhite: capability("Black & White"),
        color: capability("Color"),
        letter: capability("Letter-sized (8.5 x 11)"),
        tabloid: capability("Tabloid (11 x 17)"),
        duplex: capability("Double-sided (Duplex)"),
        copyAndScan: capability("Copy and Scan"),
        supportText: supportMarkdown($, $(cell("Printing Support")).contents()),
      };
      return splitDestinations(sourceLocation).map((destination) => ({ ...listing, destination }));
    }),
  );
}

export async function publishPrinters(
  write: (key: string, body: string) => Promise<unknown>,
  fetchPage: (url: string, options: RequestInit) => Promise<Response> = fetch,
): Promise<number> {
  const response = await fetchPage(SOURCE_URL, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`CMU printer page returned HTTP ${response.status}`);
  const printers = parsePrinterTable(await response.text());
  await write(PRINTERS_KEY, `${JSON.stringify(printers, null, 2)}\n`);
  return printers.length;
}

async function run(env: Env) {
  const { S3Client } = await import("bun");
  const client = new S3Client({
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
    bucket: env.S3_BUCKET,
    endpoint: /^https?:\/\//.test(env.S3_ENDPOINT) ? env.S3_ENDPOINT : `https://${env.S3_ENDPOINT}`,
  });
  const count = await publishPrinters((key, body) =>
    client.file(key).write(body, { type: "application/json" }),
  );
  console.log(`Published ${count} printer destinations to ${PRINTERS_KEY}`);
}

if (import.meta.main) await run(readEnv());
