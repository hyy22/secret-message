import { NextResponse } from "next/server";
import { getMessageStore, StorageNotConfiguredError } from "@/lib/message-store";
import type { DestroyMode, StoredEncryptedPayload, StoredMessage } from "@/lib/message-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_TEXT_CIPHERTEXT_BYTES = 150_000;
const MIN_TTL_SECONDS = 60;
const MAX_TTL_SECONDS = 60 * 60 * 24 * 7;

type CreateMessageBody = {
  accessTokenHash?: unknown;
  destroyTokenHash?: unknown;
  payload?: unknown;
  destroyMode?: unknown;
  ttlSeconds?: unknown;
};

export async function POST(request: Request) {
  let body: CreateMessageBody;

  try {
    body = (await request.json()) as CreateMessageBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const validation = validateCreateBody(body);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + validation.ttlSeconds * 1000);
  const message: StoredMessage = {
    accessTokenHash: validation.accessTokenHash,
    destroyTokenHash: validation.destroyTokenHash,
    payload: validation.payload,
    destroyMode: validation.destroyMode,
    ttlSeconds: validation.ttlSeconds,
    createdAt: createdAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    destroyedAt: null,
  };

  try {
    await getMessageStore().set(message);
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    throw error;
  }

  return NextResponse.json({
    createdAt: message.createdAt,
    expiresAt: message.expiresAt,
  });
}

function validateCreateBody(body: CreateMessageBody):
  | {
      ok: true;
      accessTokenHash: string;
      destroyTokenHash: string | null;
      payload: StoredEncryptedPayload;
      destroyMode: DestroyMode;
      ttlSeconds: number;
    }
  | { ok: false; error: string } {
  const ttlSeconds = body.ttlSeconds;

  if (typeof body.accessTokenHash !== "string" || body.accessTokenHash.length < 32) {
    return { ok: false, error: "Invalid access token hash." };
  }

  if (body.destroyMode !== "after_decrypt" && body.destroyMode !== "timer") {
    return { ok: false, error: "Invalid destroy mode." };
  }

  if (typeof ttlSeconds !== "number" || !Number.isInteger(ttlSeconds)) {
    return { ok: false, error: "Invalid TTL." };
  }

  if (ttlSeconds < MIN_TTL_SECONDS || ttlSeconds > MAX_TTL_SECONDS) {
    return { ok: false, error: "TTL must be between 60 seconds and 7 days." };
  }

  if (body.destroyMode === "after_decrypt") {
    if (typeof body.destroyTokenHash !== "string" || body.destroyTokenHash.length < 32) {
      return { ok: false, error: "Invalid destroy token hash." };
    }
  }

  if (!isPayload(body.payload)) {
    return { ok: false, error: "Invalid encrypted payload." };
  }

  if (body.payload.ciphertext.length > MAX_TEXT_CIPHERTEXT_BYTES) {
    return { ok: false, error: "Ciphertext is too large." };
  }

  const destroyTokenHash =
    body.destroyMode === "after_decrypt" && typeof body.destroyTokenHash === "string"
      ? body.destroyTokenHash
      : null;

  return {
    ok: true,
    accessTokenHash: body.accessTokenHash,
    destroyTokenHash,
    payload: body.payload,
    destroyMode: body.destroyMode,
    ttlSeconds,
  };
}

function isPayload(value: unknown): value is StoredEncryptedPayload {
  if (!value || typeof value !== "object") {
    return false;
  }

  const payload = value as Partial<StoredEncryptedPayload>;
  return (
    payload.version === 1 &&
    payload.alg === "AES-GCM-256" &&
    typeof payload.iv === "string" &&
    typeof payload.ciphertext === "string" &&
    payload.iv.length > 0 &&
    payload.ciphertext.length > 0
  );
}
