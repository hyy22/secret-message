import { NextResponse } from "next/server";
import { getMessageStore, StorageNotConfiguredError } from "@/lib/message-store";
import { sha256Base64Url } from "@/lib/server-crypto";
import type { PublicMessage } from "@/lib/message-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    token: string;
  }>;
};

export async function GET(_request: Request, context: RouteContext) {
  const { token } = await context.params;
  const accessTokenHash = sha256Base64Url(token);
  const store = getMessageStore();
  let message;

  try {
    message = await store.get(accessTokenHash);
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    throw error;
  }

  if (!message) {
    return NextResponse.json(
      { error: "Message not found or destroyed.", reason: "destroyed_or_missing" },
      { status: 410 },
    );
  }

  if (Date.parse(message.expiresAt) <= Date.now()) {
    try {
      await store.delete(accessTokenHash);
    } catch (error) {
      if (!(error instanceof StorageNotConfiguredError)) {
        throw error;
      }
    }
    return NextResponse.json({ error: "Message expired.", reason: "expired" }, { status: 410 });
  }

  const response: PublicMessage = {
    payload: message.payload,
    destroyMode: message.destroyMode,
    ttlSeconds: message.ttlSeconds,
    createdAt: message.createdAt,
    expiresAt: message.expiresAt,
  };

  return NextResponse.json(response);
}
