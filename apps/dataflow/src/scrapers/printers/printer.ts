import { type CheerioAPI, load } from "cheerio";
import { type Env, readEnv } from "../../deserializer/env.ts";
import { buildPrinterRows } from "../../deserializer/printers.ts";
import { buildingsSchema, floorplansSchema, placementsSchema } from "../../deserializer/schemas.ts";
import {
  PRINTERS_KEY,
  type PrinterListing,
  printerListingSchema,
  printersSchema,
} from "./printerSnapshot.ts";
import { type PrinterMap, resolvePrinterTargets } from "./printerTargets.ts";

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

type HtmlContents = ReturnType<ReturnType<CheerioAPI["root"]>["contents"]>;
type SupportPart = PrinterListing["support"][number];

const PHONE_RE = /(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/u;
const PHONE_WITH_NOTE_RE = /((?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4})(\s*\([^)]+\))?/u;

/** Prefer scraped punctuation; otherwise group digits as 412-268-4357. */
export function formatSupportPhone(raw: string): string {
  const trimmed = raw.trim();
  if (PHONE_RE.test(trimmed) && /[-().\s]/u.test(trimmed)) {
    return trimmed.replace(/^\+?1[-.\s]/u, "").trim();
  }
  const digits = trimmed.replace(/\D/gu, "");
  const local = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (local.length === 10) {
    return `${local.slice(0, 3)}-${local.slice(3, 6)}-${local.slice(6)}`;
  }
  return trimmed;
}

/**
 * Turn scraped support markup into action-ready parts for the place card:
 * mailto → "Email {name}", phones → tel links labeled "Call {number} (NOTE)".
 */
export function normalizeSupportParts(parts: readonly SupportPart[]): SupportPart[] {
  const normalized: SupportPart[] = [];

  for (const part of parts) {
    if (part.type === "link") {
      const href = part.href;
      const protocol = href.slice(0, href.indexOf(":") + 1).toLowerCase();
      if (protocol === "mailto:") {
        const name = part.label.trim();
        normalized.push({
          type: "link",
          href,
          label: name
            ? name.toLowerCase().startsWith("email ")
              ? name
              : `Email ${name}`
            : "Email",
        });
        continue;
      }
      if (protocol === "tel:") {
        const name = part.label.trim();
        const phone = formatSupportPhone(href.replace(/^tel:/iu, ""));
        const label =
          !name || /^call$/iu.test(name)
            ? phone
              ? `Call ${phone}`
              : "Call"
            : name.toLowerCase().startsWith("call ")
              ? name
              : `Call ${name}`;
        normalized.push({ type: "link", href, label });
        continue;
      }
      normalized.push(part);
      continue;
    }

    let value = part.value;
    let match = PHONE_WITH_NOTE_RE.exec(value);
    while (match?.[1]) {
      const before = value.slice(0, match.index).replace(/^[\s,]+|[\s,]+$/gu, "");
      if (before) normalized.push({ type: "text", value: before });
      const phone = match[1];
      const note = match[2]?.trim() ?? "";
      const display = formatSupportPhone(phone);
      normalized.push({
        type: "link",
        href: `tel:${phone.replace(/\D/gu, "")}`,
        label: note ? `Call ${display} ${note}` : `Call ${display}`,
      });
      value = value.slice(match.index + match[0].length);
      match = PHONE_WITH_NOTE_RE.exec(value);
    }
    value = value.replace(/^[\s,]+|[\s,]+$/gu, "");
    if (value) normalized.push({ type: "text", value });
  }

  // Text-only support (no Email/Call links) becomes "Contact …".
  if (normalized.length > 0 && normalized.every((part) => part.type === "text")) {
    return normalized.map((part) =>
      part.type === "text" && !part.value.toLowerCase().startsWith("contact ")
        ? { type: "text" as const, value: `Contact ${part.value}` }
        : part,
    );
  }

  return normalized;
}

function supportParts($: CheerioAPI, contents: HtmlContents): SupportPart[] {
  const parts: SupportPart[] = [];
  const pushText = (value: string) => {
    if (!value) return;
    const last = parts.at(-1);
    if (last?.type === "text") last.value += value;
    else parts.push({ type: "text", value });
  };

  const walk = (nodes: HtmlContents) => {
    for (const node of nodes.toArray()) {
      if (node.type === "text") {
        pushText(node.data);
        continue;
      }
      if (node.type === "comment" || node.type === "script" || node.type === "style") continue;
      if (node.type === "tag" && node.name === "br") {
        pushText(" ");
        continue;
      }
      if (node.type === "tag" && node.name === "a") {
        const href = $(node).attr("href");
        if (!href) throw new Error("Printer support link has no href");
        const url = new URL(href, SOURCE_URL);
        if (!["http:", "https:", "mailto:", "tel:"].includes(url.protocol)) {
          throw new Error(`Unsupported printer support link protocol: ${url.protocol}`);
        }
        parts.push({ type: "link", label: normalize($(node).text()), href: url.href });
        continue;
      }
      walk($(node).contents());
    }
  };

  walk(contents);
  const cleaned = parts
    .map((part) =>
      part.type === "text"
        ? { type: "text" as const, value: part.value.replace(/\s+/g, " ") }
        : part,
    )
    .filter((part) => part.type === "link" || part.value.length > 0)
    .map((part, index, all) => {
      if (part.type !== "text") return part;
      let value = part.value;
      if (index === 0) value = value.replace(/^\s+/, "");
      if (index === all.length - 1) value = value.replace(/\s+$/, "");
      return { type: "text" as const, value };
    })
    .filter((part) => part.type === "link" || part.value.length > 0);
  return normalizeSupportParts(cleaned);
}

export function parsePrinterTable(html: string): PrinterListing[] {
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

  if (rows.length < 2) throw new Error("CMU printer table is empty");
  return rows.slice(1).flatMap((row, index) => {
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
    const location = text("Location");
    const listing = {
      sourceBuilding,
      blackAndWhite: capability("Black & White"),
      color: capability("Color"),
      letter: capability("Letter-sized (8.5 x 11)"),
      tabloid: capability("Tabloid (11 x 17)"),
      duplex: capability("Double-sided (Duplex)"),
      copyAndScan: capability("Copy and Scan"),
      support: supportParts($, $(cell("Printing Support")).contents()),
    };
    return splitDestinations(location).map((destination) =>
      printerListingSchema.parse({ ...listing, destination }),
    );
  });
}

export async function publishPrinters(
  map: PrinterMap,
  write: (key: string, body: string) => Promise<unknown>,
  fetchPage: (url: string, options: RequestInit) => Promise<Response> = fetch,
): Promise<number> {
  const response = await fetchPage(SOURCE_URL, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`CMU printer page returned HTTP ${response.status}`);
  const printers = printersSchema.parse(
    resolvePrinterTargets(parsePrinterTable(await response.text()), map),
  );
  buildPrinterRows(printers, map);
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
  const read = (name: string) => client.file(`floorplans/${name}.json`).json();
  const [rawBuildings, rawPlacements, rawFloorplans] = await Promise.all([
    read("buildings"),
    read("placements"),
    read("floorplans"),
  ]);
  const map: PrinterMap = {
    buildings: Object.entries(buildingsSchema.parse(rawBuildings)).map(([buildingCode, entry]) => ({
      buildingCode,
      name: entry.name,
    })),
    floors: Object.entries(placementsSchema.parse(rawPlacements)).flatMap(
      ([buildingCode, levels]) =>
        buildingCode === "outside"
          ? []
          : Object.keys(levels).map((floorLevel) => ({ buildingCode, floorLevel })),
    ),
    rooms: Object.entries(floorplansSchema.parse(rawFloorplans)).flatMap(([buildingCode, levels]) =>
      buildingCode === "outside"
        ? []
        : Object.values(levels).flatMap((rooms) =>
            Object.values(rooms).map(({ floor, id, name, aliases }) => ({
              buildingCode: floor.buildingCode,
              floorLevel: floor.level,
              roomId: id,
              name,
              aliases: aliases ?? [],
            })),
          ),
    ),
  };
  const count = await publishPrinters(map, (key, body) =>
    client.file(key).write(body, { type: "application/json" }),
  );
  console.log(`Published ${count} printer destinations to ${PRINTERS_KEY}`);
}

if (import.meta.main) await run(readEnv());
