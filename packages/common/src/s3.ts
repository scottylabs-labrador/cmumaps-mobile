import { S3Client } from "bun";
import { z } from "zod";

const s3EnvSchema = z.object({
  S3_ACCESS_KEY: z.string().min(1),
  S3_BUCKET: z.string().min(1),
  S3_ENDPOINT: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
});

export type S3Env = z.infer<typeof s3EnvSchema>;

export function readS3Env(env: Record<string, string | undefined> = process.env): S3Env {
  const result = s3EnvSchema.safeParse(env);
  if (!result.success) {
    const keys = result.error.issues.map(({ path }) => path.join("."));
    throw new Error(`Missing or empty S3 settings: ${keys.join(", ")}`);
  }
  return result.data;
}

function endpointUrl(value: string): string {
  const endpoint = URL.parse(value.includes("://") ? value : `https://${value}`);
  if (!endpoint || endpoint.protocol !== "https:" || endpoint.username || endpoint.password) {
    throw new Error("S3_ENDPOINT must be an HTTPS URL without embedded credentials.");
  }
  return endpoint.href;
}

export function createS3Client(env: S3Env) {
  const client = new S3Client({
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
    bucket: env.S3_BUCKET,
    endpoint: endpointUrl(env.S3_ENDPOINT),
  });

  return {
    stat: (key: string) => client.file(key).stat(),
    readBytes: (key: string) => client.file(key).bytes(),
    readJson: (key: string): Promise<unknown> => client.file(key).json(),
    writeJson: (key: string, body: string) => client.write(key, body, { type: "application/json" }),
  };
}

export const isMissingS3Object = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "NoSuchKey";
