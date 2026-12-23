import { parse } from "csv-parse/sync";
import { unzipSync } from "fflate";
import { type ShuttleStaticFeed, shuttleStaticSchema } from "../../schemas/shuttles.ts";

const decoder = new TextDecoder("utf-8", { fatal: true });
const maxTableBytes = 32 * 1024 * 1024;
const maxFeedBytes = 64 * 1024 * 1024;

export function parseShuttleStaticFeed(zip: Uint8Array): ShuttleStaticFeed {
  const fileNames = new Set<string>();
  let bytes = 0;
  const files = unzipSync(zip, {
    filter({ name, originalSize }) {
      if (!/^[a-z][a-z0-9_]*\.txt$/.test(name)) return false;
      if (fileNames.has(name)) throw new Error(`Duplicate GTFS table: ${name}`);
      fileNames.add(name);
      bytes += originalSize;
      if (originalSize > maxTableBytes || bytes > maxFeedBytes) {
        throw new Error(`GTFS archive exceeds the extraction limit at ${name}`);
      }
      return true;
    },
  });

  const tables: Record<string, unknown> = Object.create(null);
  for (const [name, contents] of Object.entries(files)) {
    try {
      tables[name.slice(0, -4)] = parse(decoder.decode(contents), {
        bom: true,
        columns: (headers: string[]) => {
          if (
            headers.some((header) => !header || header === "__proto__") ||
            new Set(headers).size !== headers.length
          ) {
            throw new Error("Invalid or duplicate column names");
          }
          return headers;
        },
        skip_empty_lines: true,
      });
    } catch (error) {
      throw new Error(`Cannot parse GTFS table ${name}`, { cause: error });
    }
  }
  return shuttleStaticSchema.parse(tables);
}
