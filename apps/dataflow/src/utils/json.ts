import { FLOOR_LEVEL_ORDER } from "@cmumaps/common";
import { z } from "zod";

export type JsonOrderSchema = z.core.$ZodType;

export interface OrderJsonOptions {
  schema?: JsonOrderSchema;
  floorOrdered?: boolean;
  indent?: number;
}

function resolveSchema(
  schema: JsonOrderSchema | undefined,
  value: object,
): JsonOrderSchema | undefined {
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) {
    return resolveSchema(schema.unwrap(), value);
  }
  if (schema instanceof z.ZodUnion) {
    const branch = schema.options.find((option) => z.safeParse(option, value).success);
    return resolveSchema(branch, value);
  }
  return schema;
}

/**
 * Uses schemas for key ordering only. Serializes the original values, including untyped fields.
 * Declared ZodObject keys appear in schema order, followed by extra keys sorted alphabetically.
 * ZodRecord and untyped object keys are sorted alphabetically.
 */
export function stringifyOrderedJson(data: unknown, options: OrderJsonOptions = {}): string {
  const { schema, floorOrdered = false, indent } = options;
  const floorMaps = floorOrdered ? new Set(Object.values(data as Record<string, object>)) : null;
  const schemas = new WeakMap<object, JsonOrderSchema>();
  function track(value: unknown, hint: JsonOrderSchema | undefined) {
    if (hint && value !== null && typeof value === "object") schemas.set(value, hint);
  }
  track(data, schema);

  return JSON.stringify(
    data,
    (_key, value: unknown) => {
      if (value === null || typeof value !== "object") return value;
      const hint = resolveSchema(schemas.get(value), value);
      if (Array.isArray(value)) {
        if (hint instanceof z.ZodArray) {
          for (const entry of value) track(entry, hint.element);
        }
        return value;
      }
      const record = value as Record<string, unknown>;
      let ordered = Object.keys(record).sort();
      if (hint instanceof z.ZodObject) {
        const shape = hint.shape;
        const declared = Object.keys(shape).filter((key) => Object.hasOwn(record, key));
        ordered = [...declared, ...ordered.filter((key) => !Object.hasOwn(shape, key))];
        for (const key of declared) track(record[key], shape[key]);
      } else if (hint instanceof z.ZodRecord) {
        for (const key of ordered) track(record[key], hint.valueType);
      }
      if (floorMaps?.has(value)) {
        const levels = FLOOR_LEVEL_ORDER.filter((floor) => Object.hasOwn(value, floor));
        // A normal object would move numeric keys to the front, even if inserted last.
        return new Proxy(value, { ownKeys: () => levels });
      }
      return Object.fromEntries(ordered.map((key) => [key, record[key]]));
    },
    indent,
  );
}
