import { createHmac, scrypt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import sql from "@/lib/database";

const SUPERADMIN_SESSION_COOKIE = "superadmin_session";
const SUPERADMIN_SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;

interface SessionPayload {
  superadminId: string;
  expiresAt: number;
}

export interface SuperadminSession {
  superadminId: string;
  name: string;
}

function getAuthSecret() {
  const secret = process.env.SUPERADMIN_AUTH_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error("SUPERADMIN_AUTH_SECRET must be at least 32 bytes.");
  }

  return secret;
}

function signPayload(payload: string, secret: string) {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function signaturesMatch(actual: string, expected: string) {
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  return (
    actualBuffer.length === expectedBuffer.length &&
    timingSafeEqual(actualBuffer, expectedBuffer)
  );
}

export async function hashSuperadminPassword(
  username: string,
  password: string,
) {
  const secret = getAuthSecret();
  const salt = createHmac("sha256", secret)
    .update(`superadmin-password:${username.trim().toLowerCase()}`)
    .digest();
  const derivedKey = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, (error, key) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(key);
    });
  });
  const hash = derivedKey.toString("hex");

  return `scrypt-v1:${hash}`;
}

export async function setSuperadminSession(record: {
  superadmin_id: string;
  name: string;
}) {
  const secret = getAuthSecret();
  const payload = Buffer.from(
    JSON.stringify({
      superadminId: record.superadmin_id,
      expiresAt: Date.now() + SUPERADMIN_SESSION_MAX_AGE_SECONDS * 1000,
    } satisfies SessionPayload),
  ).toString("base64url");
  const token = `${payload}.${signPayload(payload, secret)}`;
  const cookieStore = await cookies();

  cookieStore.set(SUPERADMIN_SESSION_COOKIE, token, {
    path: "/",
    maxAge: SUPERADMIN_SESSION_MAX_AGE_SECONDS,
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
  });
}

export async function clearSuperadminSession() {
  const cookieStore = await cookies();
  cookieStore.delete(SUPERADMIN_SESSION_COOKIE);
}

export async function getSuperadminSession(): Promise<SuperadminSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SUPERADMIN_SESSION_COOKIE)?.value;
  if (!token) return null;

  try {
    const secret = getAuthSecret();
    const [payload, signature, ...extraParts] = token.split(".");
    if (
      !payload ||
      !signature ||
      extraParts.length > 0 ||
      !signaturesMatch(signature, signPayload(payload, secret))
    ) {
      cookieStore.delete(SUPERADMIN_SESSION_COOKIE);
      return null;
    }

    const session = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as SessionPayload;
    if (
      typeof session.superadminId !== "string" ||
      !session.superadminId ||
      typeof session.expiresAt !== "number" ||
      session.expiresAt <= Date.now()
    ) {
      cookieStore.delete(SUPERADMIN_SESSION_COOKIE);
      return null;
    }

    const [record] = await sql<{ superadmin_id: string; name: string }[]>`
      SELECT * FROM public.superadmin_read(${session.superadminId}::uuid);
    `;
    if (!record) {
      cookieStore.delete(SUPERADMIN_SESSION_COOKIE);
      return null;
    }

    return { superadminId: record.superadmin_id, name: record.name };
  } catch (error) {
    console.error("Failed to validate superadmin session:", error);
    return null;
  }
}
