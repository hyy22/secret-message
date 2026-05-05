export type DestroyMode = "after_decrypt" | "timer";

export type StoredEncryptedPayload = {
  version: 1;
  alg: "AES-GCM-256";
  iv: string;
  ciphertext: string;
};

export type StoredMessage = {
  accessTokenHash: string;
  destroyTokenHash: string | null;
  payload: StoredEncryptedPayload;
  destroyMode: DestroyMode;
  ttlSeconds: number;
  createdAt: string;
  expiresAt: string;
  destroyedAt: string | null;
};

export type PublicMessage = {
  payload: StoredEncryptedPayload;
  destroyMode: DestroyMode;
  ttlSeconds: number;
  createdAt: string;
  expiresAt: string;
};
