import crypto from "node:crypto";
import jwt from "jsonwebtoken";

export function signAccessToken(user, config) {
  const jti = `tok_${crypto.randomUUID().replaceAll("-", "")}`;
  return jwt.sign(
    {
      role: user.role,
      ver: user.token_version ?? 1,
      jti,
    },
    config.jwtAccessSecret,
    {
      algorithm: "HS256",
      subject: user.user_id,
      issuer: config.jwtIssuer,
      audience: config.jwtAudience,
      expiresIn: config.accessTokenTtlSeconds,
    }
  );
}

export function verifyAccessToken(token, config) {
  return jwt.verify(token, config.jwtAccessSecret, {
    algorithms: ["HS256"],
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
  });
}

export function generateRefreshTokenSecret() {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashRefreshToken(rawToken);
  return { rawToken, tokenHash };
}

export function hashRefreshToken(rawToken) {
  return crypto.createHash("sha256").update(String(rawToken)).digest("hex");
}
