// backend/tests/unit/oauthStateStore.test.js
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { createOAuthStateStore, OAUTH_STATE_COOKIE_NAME } from "../../src/utils/oauthStateStore.js";

function makeMockRes() {
  const cookies = new Map();
  const cleared = [];
  return {
    cookies,
    cleared,
    cookie(name, value, options) {
      cookies.set(name, { value, options });
    },
    clearCookie(name, options) {
      cleared.push({ name, options });
      cookies.delete(name);
    }
  };
}

describe("OAuth state and PKCE store", () => {
  const prevSecret = process.env.JWT_SECRET;
  const prevPrevSecret = process.env.JWT_SECRET_PREVIOUS;
  const prevEnv = process.env.NODE_ENV;

  beforeEach(() => {
    process.env.NODE_ENV = "test";
    process.env.JWT_SECRET = "oauth_test_secret_at_least_32_characters_long";
    delete process.env.JWT_SECRET_PREVIOUS;
  });

  afterEach(() => {
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
    if (prevPrevSecret === undefined) delete process.env.JWT_SECRET_PREVIOUS;
    else process.env.JWT_SECRET_PREVIOUS = prevPrevSecret;
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  });

  test("store issues signed HttpOnly SameSite=Lax state cookie and verify returns PKCE verifier once", async () => {
    const store = createOAuthStateStore();
    const res = makeMockRes();
    const req = { res, headers: {}, secure: false };

    const state = await new Promise((resolve, reject) => {
      store.store(req, "pkce_verifier_abc", null, {}, (err, s) => (err ? reject(err) : resolve(s)));
    });

    assert.equal(typeof state, "string");
    assert.ok(state.length >= 32);

    const saved = res.cookies.get(OAUTH_STATE_COOKIE_NAME);
    assert.ok(saved);
    assert.equal(saved.options.httpOnly, true);
    assert.equal(saved.options.sameSite, "lax");
    assert.equal(saved.options.path, "/auth/github");
    assert.equal(saved.options.secure, false);

    const verifyRes = makeMockRes();
    const verifyReq = {
      res: verifyRes,
      cookies: { [OAUTH_STATE_COOKIE_NAME]: saved.value },
      headers: {}
    };

    const result1 = await new Promise((resolve, reject) => {
      store.verify(verifyReq, state, (err, ok, info) => (err ? reject(err) : resolve({ ok, info })));
    });
    assert.equal(result1.ok, "pkce_verifier_abc");
    assert.equal(verifyRes.cleared.length, 1);
    assert.equal(verifyRes.cleared[0].name, OAUTH_STATE_COOKIE_NAME);

    // Replay with the same cookie & state must fail
    const replayReq = {
      res: makeMockRes(),
      cookies: { [OAUTH_STATE_COOKIE_NAME]: saved.value },
      headers: {}
    };
    const result2 = await new Promise((resolve, reject) => {
      store.verify(replayReq, state, (err, ok, info) => (err ? reject(err) : resolve({ ok, info })));
    });
    assert.equal(result2.ok, false);
  });

  test("verify rejects missing state, missing cookie, mismatched state, and tampered cookie", async () => {
    const store = createOAuthStateStore();
    const res = makeMockRes();
    const req = { res, headers: {} };

    const state = await new Promise((resolve, reject) => {
      store.store(req, "pkce_verifier_xyz", null, {}, (err, s) => (err ? reject(err) : resolve(s)));
    });
    const cookieVal = res.cookies.get(OAUTH_STATE_COOKIE_NAME).value;

    const verifyCase = (cookies, providedState) =>
      new Promise((resolve, reject) => {
        store.verify({ res: makeMockRes(), cookies, headers: {} }, providedState, (err, ok) =>
          err ? reject(err) : resolve(ok)
        );
      });

    assert.equal(await verifyCase({ [OAUTH_STATE_COOKIE_NAME]: cookieVal }, ""), false);
    assert.equal(await verifyCase({}, state), false);
    assert.equal(await verifyCase({ [OAUTH_STATE_COOKIE_NAME]: cookieVal }, "wrong_state"), false);
    assert.equal(await verifyCase({ [OAUTH_STATE_COOKIE_NAME]: `${cookieVal}tamper` }, state), false);
  });

  test("verify accepts state cookie signed with JWT_SECRET_PREVIOUS during secret rotation", async () => {
    const store = createOAuthStateStore();
    const oldSecret = "old_oauth_secret_at_least_32_characters_long";
    const newSecret = "new_oauth_secret_at_least_32_characters_long";
    process.env.JWT_SECRET = oldSecret;

    const res = makeMockRes();
    const state = await new Promise((resolve, reject) => {
      store.store({ res, headers: {} }, "pkce_rotated_verifier", null, {}, (err, s) =>
        err ? reject(err) : resolve(s)
      );
    });
    const cookieVal = res.cookies.get(OAUTH_STATE_COOKIE_NAME).value;

    process.env.JWT_SECRET = newSecret;
    process.env.JWT_SECRET_PREVIOUS = oldSecret;

    const ok = await new Promise((resolve, reject) => {
      store.verify(
        { res: makeMockRes(), cookies: { [OAUTH_STATE_COOKIE_NAME]: cookieVal }, headers: {} },
        state,
        (err, verified) => (err ? reject(err) : resolve(verified))
      );
    });
    assert.equal(ok, "pkce_rotated_verifier");
  });

  test("rejects JWT signed for another purpose and fails closed in production without JWT_SECRET", async () => {
    const store = createOAuthStateStore();
    const wrongPurposeCookie = jwt.sign(
      { purpose: "session", state: "s123", verifier: "v123" },
      process.env.JWT_SECRET,
      { algorithm: "HS256", expiresIn: "10m" }
    );

    const ok = await new Promise((resolve, reject) => {
      store.verify(
        { res: makeMockRes(), cookies: { [OAUTH_STATE_COOKIE_NAME]: wrongPurposeCookie }, headers: {} },
        "s123",
        (err, verified) => (err ? reject(err) : resolve(verified))
      );
    });
    assert.equal(ok, false);

    process.env.NODE_ENV = "production";
    delete process.env.JWT_SECRET;
    await assert.rejects(
      () =>
        new Promise((resolve, reject) => {
          store.store({ res: makeMockRes(), headers: {} }, "v", null, {}, (err, s) =>
            err ? reject(err) : resolve(s)
          );
        }),
      /JWT_SECRET is required/i
    );
  });
});
