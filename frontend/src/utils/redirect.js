/**
 * Sanitize an internal redirect path from router location state.
 * Rejects external URLs, protocol-relative paths, backslashes, control characters,
 * and encoded slash/backslash/control bypasses, falling back to "/".
 */
export function sanitizeRedirectPath(rawPath) {
  if (typeof rawPath !== "string") return "/";
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > 512) return "/";

  // Reject whitespace, control characters, backslashes, or protocol-relative prefixes
  if (!/^\/(?![/\\])[^\s\x00-\x1f\x7f\\]*$/.test(trimmed)) {
    return "/";
  }

  // Reject encoded slash, backslash, whitespace, or control-character bypass attempts
  if (/%2f|%5c|%00|%09|%0a|%0d/i.test(trimmed)) {
    return "/";
  }

  // Decode and re-validate so double-decoded/percent-encoded paths cannot smuggle "//" or "\"
  let decoded;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return "/";
  }
  if (!/^\/(?![/\\])[^\s\x00-\x1f\x7f\\]*$/.test(decoded)) {
    return "/";
  }
  if (/%2f|%5c|%00|%09|%0a|%0d/i.test(decoded)) {
    return "/";
  }

  // Verify URL parser treats it strictly as same-origin relative path
  try {
    const parsed = new URL(trimmed, "https://app.local");
    if (parsed.origin !== "https://app.local") return "/";
    if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) return "/";
  } catch {
    return "/";
  }

  return trimmed;
}
