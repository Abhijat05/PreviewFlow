// backend/src/utils/oauthStateStore.js
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { resolveJwtSecrets } from "./jwtHelper.js";

export const OAUTH_STATE_COOKIE_NAME = "pf_oauth_state";
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const OAUTH_STATE_PURPOSE = "github_oauth_state";
const MAX_CONSUMED_STATES = 10_000;

let devFallbackSecret = null;

function resolveOAuthStateSecrets() {
  const { active, all } = resolveJwtSecrets();
  if (active) {
    return { active, all };
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET is required for OAuth state protection in production");
  }
  if (!devFallbackSecret) {
    devFallbackSecret = crypto.randomBytes(32).toString("hex");
  }
  return {
    active: devFallbackSecret,
    all: all.length ? [devFallbackSecret, ...all] : [devFallbackSecret]
  };
}

function isSecureRequest(req) {
  return Boolean(
    req?.secure ||
    req?.headers?.["x-forwarded-proto"] === "https" ||
    process.env.NODE_ENV === "production"
  );
}

function getCookieOptions(req) {
  return {
    httpOnly: true,
    secure: isSecureRequest(req),
    sameSite: "lax",
    path: "/auth/github"
  };
}

function readStateCookie(req) {
  if (req?.cookies && typeof req.cookies[OAUTH_STATE_COOKIE_NAME] === "string") {
    return req.cookies[OAUTH_STATE_COOKIE_NAME];
  }
  const rawHeader = req?.headers?.cookie;
  if (typeof rawHeader !== "string" || !rawHeader) {
    return null;
  }
  for (const part of rawHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === OAUTH_STATE_COOKIE_NAME) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function verifySignedStateCookie(rawCookie) {
  const { all } = resolveOAuthStateSecrets();
  for (let i = 0; i < all.length; i++) {
    try {
      const payload = jwt.verify(rawCookie, all[i], { algorithms: ["HS256"] });
      if (
        payload &&
        typeof payload === "object" &&
        payload.purpose === OAUTH_STATE_PURPOSE &&
        typeof payload.state === "string" &&
        payload.state.length > 0 &&
        typeof payload.verifier === "string" &&
        payload.verifier.length > 0
      ) {
        return payload;
      }
      return null;
    } catch (err) {
      if (err?.name === "TokenExpiredError") {
        return null;
      }
    }
  }
  return null;
}

/**
 * Stateless signed-cookie OAuth 2.0 state + PKCE verifier store compatible with
 * passport-oauth2's store(req, verifier, state, meta, cb) / verify(req, providedState, cb) API.
 */
export function createOAuthStateStore() {
  const consumedStates = new Map();

  function pruneConsumedStates(now) {
    if (consumedStates.size <= MAX_CONSUMED_STATES) return;
    for (const [k, exp] of consumedStates.entries()) {
      if (exp <= now) consumedStates.delete(k);
    }
    while (consumedStates.size > MAX_CONSUMED_STATES) {
      const oldestKey = consumedStates.keys().next().value;
      if (oldestKey === undefined) break;
      consumedStates.delete(oldestKey);
    }
  }

  return {
    // passport-oauth2 checks Function.length === 5 to pass the PKCE verifier
    store(req, verifier, _state, _meta, cb) {
      try {
        if (!req?.res?.cookie) {
          return cb(new Error("Express response object is required to set OAuth state cookie"));
        }
        if (typeof verifier !== "string" || verifier.length === 0) {
          return cb(new Error("PKCE code verifier is required"));
        }
        const { active } = resolveOAuthStateSecrets();
        const stateNonce = crypto.randomBytes(32).toString("base64url");
        const sealed = jwt.sign(
          {
            purpose: OAUTH_STATE_PURPOSE,
            state: stateNonce,
            verifier
          },
          active,
          { algorithm: "HS256", expiresIn: Math.floor(OAUTH_STATE_TTL_MS / 1000) }
        );

        req.res.cookie(OAUTH_STATE_COOKIE_NAME, sealed, {
          ...getCookieOptions(req),
          maxAge: OAUTH_STATE_TTL_MS
        });

        return cb(null, stateNonce);
      } catch (err) {
        return cb(err);
      }
    },

    verify(req, providedState, cb) {
      try {
        if (req?.res?.clearCookie) {
          req.res.clearCookie(OAUTH_STATE_COOKIE_NAME, getCookieOptions(req));
        }

        if (typeof providedState !== "string" || providedState.length === 0) {
          return cb(null, false, { message: "Missing OAuth state parameter" });
        }

        const rawCookie = readStateCookie(req);
        if (!rawCookie) {
          return cb(null, false, { message: "Missing OAuth state cookie" });
        }

        const decoded = verifySignedStateCookie(rawCookie);
        if (!decoded) {
          return cb(null, false, { message: "Invalid or expired OAuth state cookie" });
        }

        const expectedBuf = Buffer.from(decoded.state, "utf8");
        const providedBuf = Buffer.from(providedState, "utf8");
        if (
          expectedBuf.length !== providedBuf.length ||
          !crypto.timingSafeEqual(expectedBuf, providedBuf)
        ) {
          return cb(null, false, { message: "OAuth state mismatch" });
        }

        const now = Date.now();
        pruneConsumedStates(now);
        const existingExp = consumedStates.get(decoded.state);
        if (existingExp && existingExp > now) {
          return cb(null, false, { message: "OAuth state already consumed" });
        }

        const expiresAt = typeof decoded.exp === "number" ? decoded.exp * 1000 : now + OAUTH_STATE_TTL_MS;
        consumedStates.set(decoded.state, expiresAt);

        return cb(null, decoded.verifier);
      } catch (err) {
        return cb(err);
      }
    }
  };
}
