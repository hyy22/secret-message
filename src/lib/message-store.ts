import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import type { StoredMessage } from "@/lib/message-types";

type StoreBackend = {
  get(accessTokenHash: string): Promise<StoredMessage | null>;
  set(message: StoredMessage): Promise<void>;
  delete(accessTokenHash: string): Promise<void>;
};

export class StorageNotConfiguredError extends Error {
  constructor() {
    super("Storage is not configured.");
    this.name = "StorageNotConfiguredError";
  }
}

let backend: StoreBackend | null = null;

export function getMessageStore(): StoreBackend {
  if (!backend) {
    if (hasRedisEnv()) {
      backend = createRedisStore();
    } else if (process.env.VERCEL) {
      backend = createUnavailableStore();
    } else {
      backend = createLocalFileStore();
    }
  }
  return backend;
}

function hasRedisEnv(): boolean {
  return Boolean(getRedisUrl() && getRedisToken());
}

function getRedisUrl(): string | undefined {
  return process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
}

function getRedisToken(): string | undefined {
  return process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
}

function messageKey(accessTokenHash: string): string {
  return `message:${accessTokenHash}`;
}

function createRedisStore(): StoreBackend {
  const url = getRedisUrl()!;
  const token = getRedisToken()!;

  async function command<T>(commandParts: unknown[]): Promise<T> {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(commandParts),
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error(`Upstash request failed with ${response.status}`);
    }

    const json = (await response.json()) as { result: T };
    return json.result;
  }

  return {
    async get(accessTokenHash) {
      const value = await command<string | null>(["GET", messageKey(accessTokenHash)]);
      return value ? (JSON.parse(value) as StoredMessage) : null;
    },
    async set(message) {
      const ttl = Math.max(1, Math.ceil((Date.parse(message.expiresAt) - Date.now()) / 1000));
      await command<"OK">([
        "SET",
        messageKey(message.accessTokenHash),
        JSON.stringify(message),
        "EX",
        ttl,
      ]);
    },
    async delete(accessTokenHash) {
      await command<number>(["DEL", messageKey(accessTokenHash)]);
    },
  };
}

function createUnavailableStore(): StoreBackend {
  async function unavailable(): Promise<never> {
    throw new StorageNotConfiguredError();
  }

  return {
    get: unavailable,
    set: unavailable,
    delete: unavailable,
  };
}

function createLocalFileStore(): StoreBackend {
  const dataDir = path.join(process.cwd(), ".data");
  const dataFile = path.join(dataDir, "messages.json");

  async function readAll(): Promise<Record<string, StoredMessage>> {
    try {
      const raw = await readFile(dataFile, "utf8");
      return JSON.parse(raw) as Record<string, StoredMessage>;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return {};
      }
      throw error;
    }
  }

  async function writeAll(messages: Record<string, StoredMessage>): Promise<void> {
    await mkdir(dataDir, { recursive: true });
    await writeFile(dataFile, JSON.stringify(messages, null, 2), "utf8");
  }

  async function prune(messages: Record<string, StoredMessage>): Promise<boolean> {
    const now = Date.now();
    let changed = false;

    for (const [key, message] of Object.entries(messages)) {
      if (message.destroyedAt || Date.parse(message.expiresAt) <= now) {
        delete messages[key];
        changed = true;
      }
    }

    return changed;
  }

  return {
    async get(accessTokenHash) {
      const messages = await readAll();
      return messages[accessTokenHash] ?? null;
    },
    async set(message) {
      const messages = await readAll();
      await prune(messages);
      messages[message.accessTokenHash] = message;
      await writeAll(messages);
    },
    async delete(accessTokenHash) {
      const messages = await readAll();
      delete messages[accessTokenHash];
      await writeAll(messages);
    },
  };
}
