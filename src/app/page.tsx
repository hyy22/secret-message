import { CreateMessageForm } from "@/components/CreateMessageForm";

export default function HomePage() {
  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <h1>私密文本分享</h1>
          <p>本地加密文本，服务端仅保存密文。</p>
        </div>
      </header>

      <CreateMessageForm />
    </main>
  );
}
