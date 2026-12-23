export const SESSION_COOKIE = "korus_session";

const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function isSessionToken(value: string | undefined): value is string {
  return value !== undefined && SESSION_TOKEN_PATTERN.test(value);
}

export function readSessionToken(cookieHeader: string | null): string | undefined {
  if (!cookieHeader) return undefined;

  const matches = cookieHeader
    .split(";")
    .map((cookie) => cookie.trim())
    .filter((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`));
  if (matches.length !== 1) return undefined;

  const token = matches[0]?.slice(SESSION_COOKIE.length + 1);
  return isSessionToken(token) ? token : undefined;
}

export function requiresSecureSessionCookie(
  url: URL,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): boolean {
  return nodeEnv === "production" || url.protocol === "https:";
}

function protectedCookieParts(value: string | null, secure: boolean): {
  cookieValue: string;
  attributes: string[];
} | undefined {
  if (!value) return undefined;
  const parts = value.split(";").map((part) => part.trim());
  const prefix = `${SESSION_COOKIE}=`;
  if (!parts[0]?.startsWith(prefix)) return undefined;

  const attributes = parts.slice(1).map((part) => part.toLowerCase());
  if (
    !attributes.includes("httponly") ||
    !attributes.includes("path=/") ||
    !attributes.includes("samesite=lax") ||
    (secure && !attributes.includes("secure")) ||
    attributes.some((attribute) => attribute.startsWith("domain="))
  ) {
    return undefined;
  }

  return { cookieValue: parts[0].slice(prefix.length), attributes };
}

export function isActiveSessionSetCookie(value: string | null, secure = false): value is string {
  const cookie = protectedCookieParts(value, secure);
  return cookie !== undefined && isSessionToken(cookie.cookieValue);
}

export function isClearedSessionSetCookie(value: string | null, secure = false): value is string {
  const cookie = protectedCookieParts(value, secure);
  if (!cookie || cookie.cookieValue !== "") return false;

  return cookie.attributes.some((attribute) => {
    if (attribute === "max-age=0") return true;
    if (!attribute.startsWith("expires=")) return false;
    const expiration = Date.parse(attribute.slice("expires=".length));
    return Number.isFinite(expiration) && expiration <= 0;
  });
}

export function clearedSessionCookie(secure: boolean): string {
  return [
    `${SESSION_COOKIE}=`,
    "Path=/",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "Max-Age=0",
    "HttpOnly",
    secure ? "Secure" : undefined,
    "SameSite=Lax",
  ]
    .filter(Boolean)
    .join("; ");
}
