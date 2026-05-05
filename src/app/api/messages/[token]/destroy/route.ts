import { NextResponse } from "next/server";
import { getMessageStore, StorageNotConfiguredError } from "@/lib/message-store";
import { safeEqual, sha256Base64Url } from "@/lib/server-crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    token: string;
  }>;
};

type DestroyBody = {
  destroyToken?: unknown;
};

export async function POST(request: Request, context: RouteContext) {
  const { token } = await context.params;
  const accessTokenHash = sha256Base64Url(token);

  let body: DestroyBody;
  try {
    body = (await request.json()) as DestroyBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  if (typeof body.destroyToken !== "string" || body.destroyToken.length < 32) {
    return NextResponse.json({ error: "Invalid destroy token." }, { status: 400 });
  }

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
    return NextResponse.json({ destroyed: true }, { status: 200 });
  }

  if (message.destroyMode !== "after_decrypt" || !message.destroyTokenHash) {
    return NextResponse.json({ error: "Message is not destroyable by decrypt event." }, { status: 409 });
  }

  const candidateHash = sha256Base64Url(body.destroyToken);
  if (!safeEqual(candidateHash, message.destroyTokenHash)) {
    return NextResponse.json({ error: "Destroy token mismatch." }, { status: 403 });
  }

  try {
    await store.delete(accessTokenHash);
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    throw error;
  }

  return NextResponse.json({ destroyed: true });
}
