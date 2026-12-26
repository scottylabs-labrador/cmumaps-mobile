import { beforeEach, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { createS3Client, readS3Env, writeJsonVerified } from "./s3.ts";

const { mockClient, file, write } = vi.hoisted(() => ({
  mockClient: vi.fn(),
  file: vi.fn(),
  write: vi.fn(),
}));

vi.mock("bun", () => ({
  S3Client: class {
    constructor(options: unknown) {
      mockClient(options);
    }
    file = file;
    write = write;
  },
}));

const env = {
  S3_BUCKET: "test-bucket",
  S3_ENDPOINT: "s3.example.test",
  S3_ACCESS_KEY: "test-access-key",
  S3_SECRET_KEY: "test-secret-key",
};

beforeEach(() => {
  vi.resetAllMocks();
});

test.each(["S3_BUCKET", "S3_ENDPOINT", "S3_ACCESS_KEY", "S3_SECRET_KEY"])(
  "requires a nonempty %s",
  (name) => {
    expect(() => readS3Env({ ...env, [name]: undefined })).toThrow(name);
    expect(() => readS3Env({ ...env, [name]: "" })).toThrow(name);
  },
);

test.each(["s3.example.test", "https://s3.example.test"])(
  "normalizes %s to HTTPS and passes explicit configuration to Bun",
  (endpoint) => {
    createS3Client(readS3Env({ ...env, S3_ENDPOINT: endpoint }));
    expect(mockClient).toHaveBeenCalledWith({
      endpoint: "https://s3.example.test/",
      bucket: env.S3_BUCKET,
      accessKeyId: env.S3_ACCESS_KEY,
      secretAccessKey: env.S3_SECRET_KEY,
    });
  },
);

test.each([
  "http://s3.example.test",
  "ftp://s3.example.test",
  "https://username:password@s3.example.test",
  "https://%",
])("rejects unsupported endpoint %s before constructing a client", (endpoint) => {
  expect(() => createS3Client({ ...env, S3_ENDPOINT: endpoint })).toThrow(
    "S3_ENDPOINT must be an HTTPS URL without embedded credentials.",
  );
  expect(mockClient).not.toHaveBeenCalled();
});

test("reads bytes and JSON without changing the data or swallowing transport errors", async () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const failure = Object.assign(new Error("missing"), { code: "NoSuchKey" });
  file.mockReturnValueOnce({ bytes: async () => bytes });
  file.mockReturnValueOnce({ json: async () => ({ valid: true }) });
  file.mockReturnValueOnce({ json: () => Promise.reject(failure) });

  const client = createS3Client(env);
  await expect(client.readBytes("raw.json")).resolves.toBe(bytes);
  await expect(client.readJson("valid.json")).resolves.toEqual({ valid: true });
  await expect(client.readJson("missing.json")).rejects.toBe(failure);
  expect(file.mock.calls).toEqual([["raw.json"], ["valid.json"], ["missing.json"]]);
});

function memoryStore() {
  const stored = new Map<string, string>();
  return {
    stored,
    writeJson: vi.fn(async (key: string, body: string) => {
      stored.set(key, body);
    }),
    readBytes: vi.fn(async (key: string) => new TextEncoder().encode(stored.get(key) ?? "")),
  };
}

test("writes canonically ordered minified JSON, then reads the same key back", async () => {
  const store = memoryStore();
  await writeJsonVerified(store, "data.json", { b: [1, 2], a: "é" });
  expect(store.writeJson).toHaveBeenCalledExactlyOnceWith("data.json", '{"a":"é","b":[1,2]}');
  expect(store.readBytes).toHaveBeenCalledExactlyOnceWith("data.json");
});

test("uses schema declaration order first, then sorts extra and dynamic keys", async () => {
  const store = memoryStore();
  const schema = z.record(
    z.string(),
    z.looseObject({
      second: z.number(),
      first: z.string(),
    }),
  );
  await writeJsonVerified(
    store,
    "ordered.json",
    {
      "95-851": { zExtra: 1, first: "a", aExtra: 2, second: 3 },
      "15-112": { first: "b", second: 4 },
    },
    schema,
  );
  expect(store.writeJson).toHaveBeenCalledExactlyOnceWith(
    "ordered.json",
    '{"15-112":{"second":4,"first":"b"},"95-851":{"second":3,"first":"a","aExtra":2,"zExtra":1}}',
  );
});

test("rejects an object whose read-back bytes differ", async () => {
  const store = { ...memoryStore(), readBytes: async () => new TextEncoder().encode("{}") };
  await expect(writeJsonVerified(store, "data.json", { a: 1 })).rejects.toThrow(
    "Read-back verification failed for data.json",
  );
});

test("does not read back when the write fails", async () => {
  const store = memoryStore();
  store.writeJson.mockRejectedValueOnce(new Error("S3 unavailable"));
  await expect(writeJsonVerified(store, "data.json", { a: 1 })).rejects.toThrow("S3 unavailable");
  expect(store.readBytes).not.toHaveBeenCalled();
});
