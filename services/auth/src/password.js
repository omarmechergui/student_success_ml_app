import crypto from "node:crypto";
import { promisify } from "node:util";

const argon2Async = promisify(crypto.argon2);

const MEMORY_COST = 65536; // 64 MiB
const TIME_COST = 3;
const PARALLELISM = 1;
const TAG_LENGTH = 32;

export function validatePasswordStrength(password) {
  if (typeof password !== "string") {
    return "Password must be a string.";
  }
  if (password.length < 10 || password.length > 128) {
    return "Password must be between 10 and 128 characters long.";
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return "Password must contain at least one letter and one number.";
  }
  return null;
}

export async function hashPassword(password) {
  const err = validatePasswordStrength(password);
  if (err) {
    throw new Error(err);
  }
  const salt = crypto.randomBytes(16);
  const derived = await argon2Async("argon2id", {
    message: password,
    nonce: salt,
    memory: MEMORY_COST,
    passes: TIME_COST,
    parallelism: PARALLELISM,
    tagLength: TAG_LENGTH,
  });
  return `$argon2id$v=19$m=${MEMORY_COST},t=${TIME_COST},p=${PARALLELISM}$${salt.toString("base64")}$${derived.toString("base64")}`;
}

export async function verifyPassword(password, phcHash) {
  if (typeof password !== "string" || typeof phcHash !== "string") {
    return false;
  }
  const parts = phcHash.split("$");
  // Expected: ['', 'argon2id', 'v=19', 'm=65536,t=3,p=1', '<salt_b64>', '<hash_b64>']
  if (parts.length !== 6 || parts[1] !== "argon2id") {
    return false;
  }
  const params = Object.fromEntries(
    parts[3].split(",").map((kv) => {
      const [k, v] = kv.split("=");
      return [k, Number(v)];
    })
  );
  if (!params.m || !params.t || !params.p) {
    return false;
  }
  let salt;
  let expected;
  try {
    salt = Buffer.from(parts[4], "base64");
    expected = Buffer.from(parts[5], "base64");
  } catch {
    return false;
  }
  if (salt.length < 8 || expected.length < 16) {
    return false;
  }

  const candidate = await argon2Async("argon2id", {
    message: password,
    nonce: salt,
    memory: params.m,
    passes: params.t,
    parallelism: params.p,
    tagLength: expected.length,
  });

  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}
