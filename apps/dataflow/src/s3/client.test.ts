import { beforeEach, expect, test, vi } from "vite-plus/test";
import { createS3Client, readS3Env } from "./client.ts";
import { publishS3 } from "../scrapers/25live/s3.ts";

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

test("25Live publishes JSON and reports a sanitized write failure", async () => {
  const inventory = {
    count: 1,
    entries: [
      {
        space_id: 1,
        space_name: "TEST",
        formal_name: "",
        building_name: "",
        max_capacity: 0,
        category: [],
        feature: [],
        layout: [],
      },
    ],
  };
  write.mockResolvedValueOnce(1).mockRejectedValueOnce(new Error("provider error details"));
  await publishS3(env, inventory);
  expect(write).toHaveBeenCalledWith("roomspecs.json", JSON.stringify(inventory), {
    type: "application/json",
  });
  await expect(publishS3(env, inventory)).rejects.toThrow(
    /^Could not publish the 25Live snapshot to S3\.$/,
  );
});
