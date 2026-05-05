import Link from "next/link";
import { ReadMessagePanel } from "@/components/ReadMessagePanel";

type PageProps = {
  params: Promise<{
    token: string;
  }>;
};

export default async function ReadPage({ params }: PageProps) {
  const { token } = await params;

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">
          <h1>私密文本读取</h1>
          <p>密钥不会提交给服务端，解密在浏览器内完成。</p>
        </div>
        <Link className="nav-link" href="/">
          创建新文本
        </Link>
      </header>

      <ReadMessagePanel token={token} />
    </main>
  );
}
