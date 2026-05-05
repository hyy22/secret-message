"use client";

export type EncryptedPayload = {
  version: 1;
  alg: "AES-GCM-256";
  iv: string;
  ciphertext: string;
};

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/u, "");
}

export function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export async function sha256Base64Url(value: string | Uint8Array): Promise<string> {
  const bytes = typeof value === "string" ? textEncoder.encode(value) : value;
  const digest = await crypto.subtle.digest("SHA-256", toArrayBuffer(bytes));
  return bytesToBase64Url(new Uint8Array(digest));
}

export function createSecretKey(): string {
  const keyBytes = crypto.getRandomValues(new Uint8Array(32));
  return `k1.${bytesToBase64Url(keyBytes)}`;
}

export function createAccessToken(): string {
  const tokenBytes = crypto.getRandomValues(new Uint8Array(24));
  return bytesToBase64Url(tokenBytes);
}

function parseSecretKey(secretKey: string): Uint8Array {
  const trimmed = secretKey.trim();
  if (!trimmed.startsWith("k1.")) {
    throw new Error("解密密钥格式不正确。");
  }
  const raw = base64UrlToBytes(trimmed.slice(3));
  if (raw.byteLength !== 32) {
    throw new Error("解密密钥长度不正确。");
  }
  return raw;
}

async function importHkdfKey(secretKey: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", toArrayBuffer(parseSecretKey(secretKey)), "HKDF", false, [
    "deriveBits",
    "deriveKey",
  ]);
}

async function deriveEncryptionKey(secretKey: string): Promise<CryptoKey> {
  const hkdfKey = await importHkdfKey(secretKey);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: textEncoder.encode("private-text-share:v1"),
      info: textEncoder.encode("encryption-key"),
    },
    hkdfKey,
    {
      name: "AES-GCM",
      length: 256,
    },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function deriveDestroyToken(secretKey: string): Promise<string> {
  const hkdfKey = await importHkdfKey(secretKey);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: textEncoder.encode("private-text-share:v1"),
      info: textEncoder.encode("destroy-token"),
    },
    hkdfKey,
    256,
  );
  return bytesToBase64Url(new Uint8Array(bits));
}

export async function encryptText(plaintext: string, secretKey: string): Promise<EncryptedPayload> {
  const key = await deriveEncryptionKey(secretKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(iv),
    },
    key,
    toArrayBuffer(textEncoder.encode(plaintext)),
  );

  return {
    version: 1,
    alg: "AES-GCM-256",
    iv: bytesToBase64Url(iv),
    ciphertext: bytesToBase64Url(new Uint8Array(ciphertext)),
  };
}

export async function decryptText(payload: EncryptedPayload, secretKey: string): Promise<string> {
  const key = await deriveEncryptionKey(secretKey);
  const plaintext = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(base64UrlToBytes(payload.iv)),
    },
    key,
    toArrayBuffer(base64UrlToBytes(payload.ciphertext)),
  );
  return textDecoder.decode(plaintext);
}
