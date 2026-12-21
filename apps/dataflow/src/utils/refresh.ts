import { z } from "zod";

const refreshConfig = z.object({
  SERVER_URL: z.url({ protocol: /^https?$/ }),
  AUTH_ISSUER: z.url({ protocol: /^https$/ }),
  AUTH_CLIENT_ID: z.string().min(1),
  AUTH_CLIENT_SECRET: z.string().min(1),
});

export function readRefreshConfig(required: boolean) {
  return required ? refreshConfig.parse(process.env) : undefined;
}

type RefreshConfig = z.infer<typeof refreshConfig>;
type Fetch = (url: URL, options: RequestInit) => Promise<Response>;

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "unknown error");

export async function refillThenRefresh(
  refill: () => Promise<void>,
  refresh: (() => Promise<void>) | undefined,
) {
  await refill();
  if (!refresh) return;
  try {
    await refresh();
  } catch (error) {
    throw new Error(`Postgres committed, but server cache refresh failed: ${errorMessage(error)}`, {
      cause: error,
    });
  }
}

class HttpFailure extends Error {
  constructor(
    operation: string,
    readonly status: number,
  ) {
    super(`${operation} returned HTTP ${status}`);
  }
}

const rebuildTargets = {
  map: { path: "/admin/caches/rebuild", label: "Map cache rebuild" },
  eateries: { path: "/admin/caches/eateries/rebuild", label: "Eatery cache rebuild" },
} as const;

export async function requestCacheRebuild(
  config: RefreshConfig,
  fetchRequest: Fetch = fetch,
  delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  target: keyof typeof rebuildTargets = "map",
): Promise<void> {
  const { path, label } = rebuildTargets[target];
  for (let attempt = 0; ; attempt++) {
    try {
      const tokenUrl = new URL(
        `${config.AUTH_ISSUER.replace(/\/$/, "")}/protocol/openid-connect/token`,
      );
      const tokenResponse = await fetchRequest(tokenUrl, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
        body: new URLSearchParams({
          grant_type: "client_credentials",
          client_id: config.AUTH_CLIENT_ID,
          client_secret: config.AUTH_CLIENT_SECRET,
        }),
      });
      if (!tokenResponse.ok) throw new HttpFailure("Keycloak token request", tokenResponse.status);
      const { access_token: token } = z
        .object({ access_token: z.string().min(1) })
        .parse(await tokenResponse.json());
      const response = await fetchRequest(new URL(path, config.SERVER_URL), {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(60_000),
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.status !== 204) throw new HttpFailure(label, response.status);
      return;
    } catch (error) {
      const transient =
        error instanceof HttpFailure
          ? error.status === 408 || error.status === 429 || error.status >= 500
          : error instanceof TypeError ||
            (error instanceof DOMException && error.name === "TimeoutError");
      if (!transient || attempt === 2) throw error;
      await delay(500 * 2 ** attempt);
    }
  }
}

export async function requestMapAndEateryCacheRebuild(
  config: RefreshConfig,
  fetchRequest?: Fetch,
  delay?: (ms: number) => Promise<void>,
): Promise<void> {
  const [map, eateries] = await Promise.allSettled([
    requestCacheRebuild(config, fetchRequest, delay, "map"),
    requestCacheRebuild(config, fetchRequest, delay, "eateries"),
  ]);
  const results = [
    [rebuildTargets.map, map],
    [rebuildTargets.eateries, eateries],
  ] as const;
  const failures = results.flatMap(([{ path }, result]) => {
    if (result.status === "fulfilled") return [];
    return [new Error(`POST ${path}: ${errorMessage(result.reason)}`, { cause: result.reason })];
  });
  if (failures.length) {
    throw new AggregateError(failures, failures.map((failure) => failure.message).join("; "));
  }
}
