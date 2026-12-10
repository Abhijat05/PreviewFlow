// backend/tests/integration/authRoutes.test.js
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app from "../../src/server.js";
import { prisma } from "../../src/db.js";
import { generateTestToken } from "../helpers/authHelper.js";

describe("5.1 Authentication API Integration Tests", () => {
  let originalFindUnique;

  beforeEach(() => {
    originalFindUnique = prisma.user.findUnique;
  });

  afterEach(() => {
    prisma.user.findUnique = originalFindUnique;
  });

  test("GET /health responds with 200 and healthy status without auth", async () => {
    const res = await request(app).get("/health");
    assert.equal(res.status, 200);
    assert.equal(res.body.status, "healthy");
    assert.ok(res.body.timestamp);
  });

  test("GET /api/user/me succeeds with 200 for valid JWT and returns fresh user info", async () => {
    prisma.user.findUnique = async ({ where }) => {
      if (where.id === "user_jwt_valid") {
        return {
          id: "user_jwt_valid",
          githubId: "987654321",
          name: "Octocat Pro",
          username: "octocatpro",
          tier: "PRO"
        };
      }
      return null;
    };

    const token = generateTestToken({ userId: "user_jwt_valid", tier: "FREE" }); // Token says FREE, DB says PRO
    const res = await request(app)
      .get("/api/user/me")
      .set("Authorization", `Bearer ${token}`);

    assert.equal(res.status, 200);
    assert.equal(res.body.id, "user_jwt_valid");
    assert.equal(res.body.tier, "PRO", "Fresh database tier must be returned");
  });

  test("GET /api/user/me returns 401 when Authorization header is missing", async () => {
    const res = await request(app).get("/api/user/me");
    assert.equal(res.status, 401);
    assert.match(res.body.error, /missing token/i);
  });

  test("GET /api/user/me returns 401 when Bearer token is malformed", async () => {
    const res = await request(app)
      .get("/api/user/me")
      .set("Authorization", "Bearer not.a.valid.jwt");

    assert.equal(res.status, 401);
  });

  test("GET /api/user/me returns 401 when JWT is expired", async () => {
    const expiredToken = generateTestToken({
      userId: "user_expired",
      expiresIn: "-1s"
    });

    const res = await request(app)
      .get("/api/user/me")
      .set("Authorization", `Bearer ${expiredToken}`);

    assert.equal(res.status, 401);
    assert.match(res.body.error, /jwt expired/i);
  });

  test("GET /api/user/me returns 401 when user in JWT does not exist in database", async () => {
    prisma.user.findUnique = async () => null;

    const token = generateTestToken({ userId: "user_non_existent" });
    const res = await request(app)
      .get("/api/user/me")
      .set("Authorization", `Bearer ${token}`);

    assert.equal(res.status, 401);
    assert.match(res.body.error, /user not found/i);
  });

  test("protected routes reject non-Bearer authorization schemes with 401", async () => {
    const res = await request(app)
      .get("/api/user/me")
      .set("Authorization", "Basic dXNlcjpwYXNz");

    assert.equal(res.status, 401);
  });

  test("GET /auth/github issues OAuth state, PKCE challenge, and HttpOnly SameSite=Lax cookie", async () => {
    const res = await request(app).get("/auth/github");
    assert.equal(res.status, 302);

    const location = new URL(res.headers.location);
    assert.equal(location.origin, "https://github.com");
    assert.equal(location.pathname, "/login/oauth/authorize");
    assert.ok(location.searchParams.get("state"), "OAuth authorize redirect must include state");
    assert.ok(location.searchParams.get("code_challenge"), "OAuth authorize redirect must include PKCE code_challenge");
    assert.equal(location.searchParams.get("code_challenge_method"), "S256");

    const setCookies = res.headers["set-cookie"] || [];
    const stateCookie = setCookies.find((c) => c.startsWith("pf_oauth_state="));
    assert.ok(stateCookie, "GET /auth/github must set pf_oauth_state cookie");
    assert.match(stateCookie, /HttpOnly/i);
    assert.match(stateCookie, /SameSite=Lax/i);
    assert.match(stateCookie, /Path=\/auth\/github/i);
  });

  test("GET /auth/github/callback rejects login CSRF without matching state cookie", async () => {
    // 1. Callback with no cookie and no state
    const noStateRes = await request(app).get("/auth/github/callback?code=attacker_code_123");
    assert.equal(noStateRes.status, 302);
    assert.equal(noStateRes.headers.location, "/");

    // 2. Callback with a victim's state cookie but attacker's mismatched state
    const initRes = await request(app).get("/auth/github");
    const victimCookie = (initRes.headers["set-cookie"] || [])
      .find((c) => c.startsWith("pf_oauth_state="))
      .split(";")[0];

    const mismatchRes = await request(app)
      .get("/auth/github/callback?code=attacker_code_123&state=forged_state")
      .set("Cookie", victimCookie);

    assert.equal(mismatchRes.status, 302);
    assert.equal(mismatchRes.headers.location, "/");

    const clearedCookies = mismatchRes.headers["set-cookie"] || [];
    assert.ok(
      clearedCookies.some((c) => c.startsWith("pf_oauth_state=;") || c.includes("Expires=Thu, 01 Jan 1970")),
      "Failed callback must clear pf_oauth_state cookie"
    );
  });
});
