"use client";

import { useMemo, useState } from "react";
import {
  createAccessToken,
  createSecretKey,
  deriveDestroyToken,
  encryptText,
  sha256Base64Url,
} from "@/lib/client-crypto";
import type { DestroyMode } from "@/lib/message-types";

type CreateResponse = {
  createdAt: string;
  expiresAt: string;
};

type CreateResult = {
  shareText: string;
  accessUrl: string;
  secretKey: string;
  expiresAt: string;
  destroyMode: DestroyMode;
};

const TTL_OPTIONS = [
  { label: "10 分钟", value: 10 * 60 },
  { label: "1 小时", value: 60 * 60 },
  { label: "24 小时", value: 24 * 60 * 60 },
  { label: "7 天", value: 7 * 24 * 60 * 60 },
] as const;

const MAX_TEXT_LENGTH = 60_000;

export function CreateMessageForm() {
  const [text, setText] = useState("");
  const [destroyMode, setDestroyMode] = useState<DestroyMode>("after_decrypt");
  const [ttlSeconds, setTtlSeconds] = useState(TTL_OPTIONS[2].value);
  const [isCreating, setIsCreating] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<CreateResult | null>(null);

  const trimmedLength = text.trim().length;
  const remainingChars = MAX_TEXT_LENGTH - text.length;
  const canCreate = trimmedLength > 0 && text.length <= MAX_TEXT_LENGTH && !isCreating;

  const selectedTtlLabel = useMemo(() => {
    return TTL_OPTIONS.find((option) => option.value === ttlSeconds)?.label ?? "自定义";
  }, [ttlSeconds]);

  async function createMessage() {
    if (!canCreate) {
      return;
    }

    setIsCreating(true);
    setError("");
    setCopyStatus("");
    setResult(null);

    try {
      const accessToken = createAccessToken();
      const secretKey = createSecretKey();
      const payload = await encryptText(text, secretKey);
      const accessTokenHash = await sha256Base64Url(accessToken);
      const destroyToken =
        destroyMode === "after_decrypt" ? await deriveDestroyToken(secretKey) : null;
      const destroyTokenHash = destroyToken ? await sha256Base64Url(destroyToken) : null;

      const response = await fetch("/api/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          accessTokenHash,
          destroyTokenHash,
          destroyMode,
          ttlSeconds,
          payload,
        }),
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "创建失败。");
      }

      const body = (await response.json()) as CreateResponse;
      const accessUrl = `${window.location.origin}/s/${accessToken}`;
      const modeLabel = destroyMode === "after_decrypt" ? "解密展示后销毁" : "创建后定时销毁";
      const shareText = [
        "你收到一条私密文本：",
        "",
        "访问链接：",
        accessUrl,
        "",
        "解密密钥：",
        secretKey,
        "",
        "销毁方式：",
        modeLabel,
        "",
        "有效期：",
        `创建后 ${selectedTtlLabel}，到期时间 ${formatDateTime(body.expiresAt)}`,
      ].join("\n");

      setResult({
        shareText,
        accessUrl,
        secretKey,
        expiresAt: body.expiresAt,
        destroyMode,
      });
      setText("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "创建失败。");
    } finally {
      setIsCreating(false);
    }
  }

  async function copyShareText() {
    if (!result) {
      return;
    }

    try {
      await navigator.clipboard.writeText(result.shareText);
      setCopyStatus("已复制分享文本。");
    } catch {
      setCopyStatus("复制失败，请手动选择文本复制。");
    }
  }

  return (
    <div className="grid">
      <section className="panel compose-panel" aria-labelledby="compose-title">
        <div className="section-head">
          <div>
            <h2 id="compose-title">创建私密文本</h2>
            <p>明文只在当前浏览器处理，提交到服务端的是加密后的内容。</p>
          </div>
          <span className="badge">无账号</span>
        </div>

        <div className="field">
          <label htmlFor="secret-text">文本内容</label>
          <textarea
            id="secret-text"
            className="textarea"
            value={text}
            maxLength={MAX_TEXT_LENGTH + 1}
            placeholder="输入要分享的私密文本"
            onChange={(event) => setText(event.target.value)}
          />
          <div className={remainingChars < 0 ? "hint danger-text" : "hint"}>
            {text.length.toLocaleString()} / {MAX_TEXT_LENGTH.toLocaleString()} 字符
          </div>
        </div>

        <div className="field">
          <div className="legend">销毁方式</div>
          <div className="mode-list">
            <label className={destroyMode === "after_decrypt" ? "mode selected" : "mode"}>
              <input
                type="radio"
                name="destroy-mode"
                value="after_decrypt"
                checked={destroyMode === "after_decrypt"}
                onChange={() => setDestroyMode("after_decrypt")}
              />
              <span>
                <strong>解密展示后销毁</strong>
                <span className="hint">成功解密并显示后，自动销毁服务端密文。</span>
              </span>
            </label>

            <label className={destroyMode === "timer" ? "mode selected" : "mode"}>
              <input
                type="radio"
                name="destroy-mode"
                value="timer"
                checked={destroyMode === "timer"}
                onChange={() => setDestroyMode("timer")}
              />
              <span>
                <strong>创建后定时销毁</strong>
                <span className="hint">从创建成功开始计时，到期后自动销毁。</span>
              </span>
            </label>
          </div>
        </div>

        <div className="field">
          <label htmlFor="ttl">有效期</label>
          <select
            id="ttl"
            className="select"
            value={ttlSeconds}
            onChange={(event) => setTtlSeconds(Number(event.target.value))}
          >
            {TTL_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div className="row">
          <button className="button" type="button" disabled={!canCreate} onClick={createMessage}>
            {isCreating ? "生成中" : "生成私密分享"}
          </button>
          <span className="hint">链接不包含解密密钥。</span>
        </div>

        {error ? <div className="status error">{error}</div> : null}
      </section>

      <aside className="panel side-panel" aria-labelledby="share-title">
        <div className="section-head">
          <div>
            <h2 id="share-title">分享内容</h2>
            <p>生成后复制整段文本发给接收者。</p>
          </div>
        </div>

        {result ? (
          <div className="result">
            <dl className="facts">
              <div>
                <dt>访问链接</dt>
                <dd className="mono">{result.accessUrl}</dd>
              </div>
              <div>
                <dt>解密密钥</dt>
                <dd className="mono secret-key-preview">{result.secretKey}</dd>
              </div>
              <div>
                <dt>销毁方式</dt>
                <dd>{result.destroyMode === "after_decrypt" ? "解密展示后销毁" : "创建后定时销毁"}</dd>
              </div>
              <div>
                <dt>到期时间</dt>
                <dd>{formatDateTime(result.expiresAt)}</dd>
              </div>
            </dl>

            <textarea className="share-box" readOnly value={result.shareText} />

            <div className="row">
              <button className="button" type="button" onClick={copyShareText}>
                复制分享文本
              </button>
              <button
                className="button secondary"
                type="button"
                onClick={() => setResult(null)}
              >
                清空结果
              </button>
            </div>

            {copyStatus ? <div className="status">{copyStatus}</div> : null}
            <div className="notice warning">
              <strong>密钥只显示一次</strong>
              <span>服务端无法找回密钥；丢失后只能重新创建私密文本。</span>
            </div>
          </div>
        ) : (
          <div className="empty-stack">
            <div className="empty-state">
              <strong>尚未生成</strong>
              <span>创建成功后，这里会显示访问链接、解密密钥和可复制文本。</span>
            </div>
            <div className="notice-list">
              <div className="notice">
                <strong>服务端不保存明文</strong>
                <span>文本会在浏览器内加密后再上传。</span>
              </div>
              <div className="notice">
                <strong>密钥不进入 URL</strong>
                <span>访问链接和解密密钥会分别出现在复制文本里。</span>
              </div>
              <div className="notice warning">
                <strong>拿到链接和密钥的人可以解密</strong>
                <span>请只把完整分享文本发给目标接收者。</span>
              </div>
            </div>
          </div>
        )}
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
