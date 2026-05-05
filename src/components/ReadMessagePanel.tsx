"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { decryptText, deriveDestroyToken } from "@/lib/client-crypto";
import type { PublicMessage } from "@/lib/message-types";

type LoadState = "loading" | "ready" | "gone" | "error";
type GoneReason = "expired" | "destroyed_or_missing";

type Props = {
  token: string;
};

export function ReadMessagePanel({ token }: Props) {
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [goneReason, setGoneReason] = useState<GoneReason>("destroyed_or_missing");
  const [message, setMessage] = useState<PublicMessage | null>(null);
  const [secretKey, setSecretKey] = useState("");
  const [plaintext, setPlaintext] = useState("");
  const [error, setError] = useState("");
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [destroyStatus, setDestroyStatus] = useState("");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;

    async function loadMessage() {
      setLoadState("loading");
      setError("");

      try {
        const response = await fetch(`/api/messages/${encodeURIComponent(token)}`, {
          cache: "no-store",
        });

        if (response.status === 410) {
          const body = (await response.json().catch(() => null)) as { reason?: string } | null;
          setGoneReason(body?.reason === "expired" ? "expired" : "destroyed_or_missing");
          setLoadState("gone");
          return;
        }

        if (!response.ok) {
          throw new Error("读取密文失败。");
        }

        const body = (await response.json()) as PublicMessage;
        if (!cancelled) {
          setMessage(body);
          setLoadState("ready");
        }
      } catch (caught) {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : "读取密文失败。");
          setLoadState("error");
        }
      }
    }

    void loadMessage();

    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const remainingLabel = useMemo(() => {
    if (!message) {
      return "";
    }
    const remainingMs = Date.parse(message.expiresAt) - now;
    if (remainingMs <= 0) {
      return "已到期";
    }
    return formatDuration(Math.ceil(remainingMs / 1000));
  }, [message, now]);

  async function decryptMessage() {
    if (!message || isDecrypting) {
      return;
    }

    setIsDecrypting(true);
    setError("");
    setDestroyStatus("");

    try {
      const decrypted = await decryptText(message.payload, secretKey);
      setPlaintext(decrypted);

      if (message.destroyMode === "after_decrypt") {
        const destroyToken = await deriveDestroyToken(secretKey);
        const response = await fetch(`/api/messages/${encodeURIComponent(token)}/destroy`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ destroyToken }),
        });

        if (response.ok) {
          setDestroyStatus("服务端密文已销毁。");
        } else {
          setDestroyStatus("明文已展示，但服务端销毁请求失败。");
        }
      }
    } catch {
      setPlaintext("");
      setError("解密失败，请检查密钥是否完整。");
    } finally {
      setIsDecrypting(false);
    }
  }

  if (loadState === "loading") {
    return (
      <section className="panel read-panel">
        <div className="empty-state">
          <strong>正在读取密文</strong>
          <span>请稍候。</span>
        </div>
      </section>
    );
  }

  if (loadState === "gone") {
    return (
      <section className="panel state-panel">
        <div className="state-mark error-mark" aria-hidden="true" />
        <h2>{goneReason === "expired" ? "这条私密文本已过期" : "这条私密文本已销毁"}</h2>
        <p>
          {goneReason === "expired"
            ? "创建后的有效期已结束，服务端密文已自动销毁。"
            : "服务端密文已删除，无法再次读取。"}
        </p>
        <div className="state-actions">
          <Link className="button" href="/">
            创建新文本
          </Link>
        </div>
      </section>
    );
  }

  if (loadState === "error") {
    return (
      <section className="panel read-panel">
        <div className="status error">{error}</div>
      </section>
    );
  }

  return (
    <div className="grid read-grid">
      <section className="panel read-panel" aria-labelledby="read-title">
        <div className="section-head">
          <div>
            <h2 id="read-title">读取私密文本</h2>
            <p>输入分享文本中的解密密钥，在当前浏览器本地解密。</p>
          </div>
          <span className="badge">{message?.destroyMode === "after_decrypt" ? "阅后即焚" : "定时销毁"}</span>
        </div>

        <div className="field">
          <label htmlFor="secret-key">解密密钥</label>
          <input
            id="secret-key"
            className="input mono"
            value={secretKey}
            placeholder="k1.xxxxx"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setSecretKey(event.target.value)}
          />
        </div>

        <div className="row">
          <button
            className="button"
            type="button"
            disabled={!secretKey.trim() || isDecrypting || Boolean(plaintext)}
            onClick={decryptMessage}
          >
            {isDecrypting ? "解密中" : "解密展示"}
          </button>
          <span className="hint">错误密钥不会触发销毁。</span>
        </div>

        {error ? <div className="status error">{error}</div> : null}
        {destroyStatus ? <div className="status">{destroyStatus}</div> : null}

        {plaintext ? (
          <div className="field reveal-field">
            <label>文本内容</label>
            <div className="secret-text">{plaintext}</div>
          </div>
        ) : (
          <div className="locked-box">
            <div className="lock-mark" aria-hidden="true" />
            <strong>输入解密密钥后显示内容</strong>
            <span>密钥不会发送给服务端。</span>
          </div>
        )}
      </section>

      <aside className="panel side-panel">
        <h2>消息状态</h2>
        {message ? (
          <dl className="facts">
            <div>
              <dt>销毁方式</dt>
              <dd>{message.destroyMode === "after_decrypt" ? "解密展示后销毁" : "创建后定时销毁"}</dd>
            </div>
            {plaintext && message.destroyMode === "after_decrypt" ? (
              <div>
                <dt>当前状态</dt>
                <dd>已销毁</dd>
              </div>
            ) : null}
            <div>
              <dt>剩余时间</dt>
              <dd>{remainingLabel}</dd>
            </div>
            <div>
              <dt>创建时间</dt>
              <dd>{formatDateTime(message.createdAt)}</dd>
            </div>
            <div>
              <dt>到期时间</dt>
              <dd>{formatDateTime(message.expiresAt)}</dd>
            </div>
          </dl>
        ) : null}
        {message?.destroyMode === "after_decrypt" && !plaintext ? (
          <div className="notice warning">
            <strong>成功解密展示后销毁</strong>
            <span>服务端密文会在展示后立即删除。</span>
          </div>
        ) : null}
        {message?.destroyMode === "timer" ? (
          <div className="notice warning">
            <strong>创建后定时销毁</strong>
            <span>到期后即使已解密，服务端密文也会自动销毁。</span>
          </div>
        ) : null}
      </aside>
    </div>
  );
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function formatDuration(totalSeconds: number): string {
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) {
    return `${days} 天 ${hours} 小时`;
  }
  if (hours > 0) {
    return `${hours} 小时 ${minutes} 分钟`;
  }
  if (minutes > 0) {
    return `${minutes} 分钟 ${seconds} 秒`;
  }
  return `${seconds} 秒`;
}
