import { DurableObject } from "cloudflare:workers";

// Persistent global API rate limiter
export class RateLimiter extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);

        this.sql = ctx.storage.sql;

        this.sql.exec(`
            CREATE TABLE IF NOT EXISTS api_requests (
                timestamp INTEGER NOT NULL
            )
        `);

        this.sql.exec(`
            CREATE INDEX IF NOT EXISTS request_timestamp
            ON api_requests(timestamp)
        `);

        this.sql.exec(`
            CREATE TABLE IF NOT EXISTS cooldown (
                id INTEGER PRIMARY KEY,
                until_time INTEGER NOT NULL
            )
        `);
    }

    // Check and reserve an outgoing API request
    async checkLimit() {
        const now = Date.now();

        return this.ctx.storage.transactionSync(() => {
            const cooldown = this.sql.exec(
                "SELECT until_time FROM cooldown WHERE id = 1"
            ).toArray()[0];

            if (cooldown && cooldown.until_time > now) {
                return {
                    allowed: false,
                    retryAfter: Math.ceil(
                        (cooldown.until_time - now) / 1000
                    )
                };
            }

            // Remove request records older than 24 hours
            this.sql.exec(
                "DELETE FROM api_requests WHERE timestamp <= ?",
                now - 86400000
            );

            // Rolling request limits
            const limits = [
                { duration: 60000, maximum: 60 },
                { duration: 3600000, maximum: 500 },
                { duration: 86400000, maximum: 2000 }
            ];

            for (const limit of limits) {
                const result = this.sql.exec(
                    `SELECT COUNT(*) AS total,
                            MIN(timestamp) AS oldest
                     FROM api_requests
                     WHERE timestamp > ?`,
                    now - limit.duration
                ).toArray()[0];

                if (result.total >= limit.maximum) {
                    return {
                        allowed: false,
                        retryAfter: Math.max(
                            1,
                            Math.ceil(
                                (result.oldest +
                                    limit.duration - now) / 1000
                            )
                        )
                    };
                }
            }

            // Reserve the request before contacting Open-Meteo
            this.sql.exec(
                "INSERT INTO api_requests (timestamp) VALUES (?)",
                now
            );

            return { allowed: true };
        });
    }

    // Activate cooldown after an upstream rate-limit response
    async setCooldown(seconds) {
        const until = Date.now() + Math.max(60, seconds) * 1000;

        this.sql.exec(`
            INSERT INTO cooldown (id, until_time)
            VALUES (1, ?)
            ON CONFLICT(id) DO UPDATE SET
                until_time = MAX(until_time, excluded.until_time)
        `, until);
    }
}


// Cloudflare weather proxy
export default {
    async fetch(request, env, ctx) {
        try {
            // Reject unauthorized requests
            if (
                !env.PROXY_SECRET ||
                request.headers.get("Authorization") !==
                    `Bearer ${env.PROXY_SECRET}`
            ) {
                return new Response("Unauthorized", {
                    status: 401
                });
            }

            // Only allow GET requests
            if (request.method !== "GET") {
                return new Response("Method Not Allowed", {
                    status: 405
                });
            }

            const url = new URL(request.url);

            // Approved Open-Meteo endpoints
            const endpoints = {
                "/forecast":
                    "https://api.open-meteo.com/v1/forecast",
                "/geocoding":
                    "https://geocoding-api.open-meteo.com/v1/search"
            };

            if (!Object.hasOwn(endpoints, url.pathname)) {
                return new Response("Not Found", {
                    status: 404
                });
            }

            const apiUrl = new URL(endpoints[url.pathname]);
            apiUrl.search = url.search;
            apiUrl.searchParams.sort();

            // Create a normalized cache key
            const cacheUrl = new URL(request.url);
            cacheUrl.searchParams.sort();

            const cache = caches.default;
            const cacheKey = new Request(cacheUrl.toString());

            // Check cache before consuming API allowance
            const cachedResponse = await cache.match(cacheKey);

            if (cachedResponse) {
                const result = new Response(
                    cachedResponse.body,
                    cachedResponse
                );

                result.headers.set(
                    "Cache-Control", "private, no-store"
                );

                result.headers.set("X-Cache", "HIT");

                return result;
            }

            // Connect to the shared global rate limiter
            const limiterId =
                env.RATE_LIMITER.idFromName("global-weather-limit");

            const limiter = env.RATE_LIMITER.get(limiterId);

            // Check and reserve API allowance
            const permission = await limiter.checkLimit();

            if (!permission.allowed) {
                return Response.json(
                    {
                        error: true,
                        reason: "Weather API request limit reached"
                    },
                    {
                        status: 429,
                        headers: {
                            "Retry-After":
                                String(permission.retryAfter),
                            "Cache-Control": "no-store"
                        }
                    }
                );
            }

            // Retrieve fresh data only when requested
            const response = await fetch(apiUrl.toString(), {
                redirect: "manual"
            });

            // Reject unexpected redirects
            if (response.status >= 300 && response.status < 400) {
                return new Response("Unexpected upstream redirect", {
                    status: 502
                });
            }

            // Activate cooldown if Open-Meteo returns 429
            if (response.status === 429) {
                const retryHeader =
                    response.headers.get("Retry-After");

                let retryAfter = 60;

                if (retryHeader) {
                    const seconds = Number(retryHeader);

                    if (Number.isFinite(seconds)) {
                        retryAfter = Math.max(60, seconds);
                    } else {
                        const retryDate = Date.parse(retryHeader);

                        if (Number.isFinite(retryDate)) {
                            retryAfter = Math.max(
                                60,
                                Math.ceil(
                                    (retryDate - Date.now()) / 1000
                                )
                            );
                        }
                    }
                }

                await limiter.setCooldown(retryAfter);

                console.warn(
                    "Open-Meteo cooldown activated:",
                    retryAfter
                );

                return Response.json(
                    {
                        error: true,
                        reason: "Weather API temporarily rate limited"
                    },
                    {
                        status: 429,
                        headers: {
                            "Retry-After": String(retryAfter),
                            "Cache-Control": "no-store"
                        }
                    }
                );
            }

            // Do not cache unsuccessful requests
            if (!response.ok) {
                console.error(
                    "Open-Meteo status:",
                    response.status
                );

                return new Response(response.body, {
                    status: response.status,
                    headers: {
                        "Content-Type": "application/json",
                        "Cache-Control": "no-store"
                    }
                });
            }

            // Forecast cache: 15 minutes
            // City lookup cache: 24 hours
            const cacheTime =
                url.pathname === "/forecast" ? 900 : 86400;

            const result = new Response(response.body, {
                status: 200,
                headers: {
                    "Content-Type": "application/json; charset=utf-8",
                    "Cache-Control": `public, max-age=${cacheTime}`
                }
            });

            // Store successful responses
            ctx.waitUntil(
                cache.put(cacheKey, result.clone()).catch(error => {
                    console.error("Cache error:", error.message);
                })
            );

            result.headers.set(
                "Cache-Control", "private, no-store"
            );

            result.headers.set("X-Cache", "MISS");

            return result;

        } catch (error) {
            console.error("Weather proxy error:", error.message);

            return new Response("Weather service unavailable", {
                status: 503
            });
        }
    }
};