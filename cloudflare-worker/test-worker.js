import { RateLimiter as ProductionRateLimiter } from "./worker.js";

// Extend the production limiter for local testing only
export class RateLimiter extends ProductionRateLimiter {

    // Insert simulated historical requests
    seedRequests(count, ageSeconds) {
        const timestamp = Date.now() - ageSeconds * 1000;

        this.ctx.storage.transactionSync(() => {
            for (let i = 0; i < count; i++) {
                this.sql.exec(
                    "INSERT INTO api_requests (timestamp) VALUES (?)",
                    timestamp
                );
            }
        });

        return {
            inserted: count,
            ageSeconds: ageSeconds
        };
    }
}

export default {
    async fetch(request, env) {

        // Require local testing authentication
        if (
            !env.PROXY_SECRET ||
            request.headers.get("Authorization") !==
                `Bearer ${env.PROXY_SECRET}`
        ) {
            return new Response("Unauthorized", {
                status: 401
            });
        }

        const url = new URL(request.url);

        const testName =
            url.searchParams.get("test") || "default";

        const id = env.RATE_LIMITER.idFromName(
            `local-test-${testName}`
        );

        const limiter = env.RATE_LIMITER.get(id);

        // Test request limits
        if (url.pathname === "/test-limit") {
            const result = await limiter.checkLimit();

            return Response.json(result, {
                status: result.allowed ? 200 : 429,
                headers: result.allowed ? {} : {
                    "Retry-After": String(result.retryAfter)
                }
            });
        }

        // Test cooldown
        if (url.pathname === "/test-cooldown") {
            await limiter.setCooldown(300);

            return Response.json({
                cooldown: true,
                seconds: 300
            });
        }

        // Insert simulated historical requests
        if (url.pathname === "/test-seed") {
            const count = Number(
                url.searchParams.get("count")
            );

            const age = Number(
                url.searchParams.get("age")
            );

            if (
                !Number.isInteger(count) ||
                count < 1 ||
                count > 2000 ||
                !Number.isInteger(age) ||
                age < 0 ||
                age > 172800
            ) {
                return new Response("Invalid test values", {
                    status: 400
                });
            }

            const result = await limiter.seedRequests(
                count,
                age
            );

            return Response.json(result);
        }

        return new Response("Not Found", {
            status: 404
        });
    }
};