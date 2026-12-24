import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "배움나침반 LearnCompass",
  description: "안전하고 즐거운 AI 학습을 시작해보세요!",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className="h-full">
      <body className="h-full bg-gray-50">{children}<footer className="classroom-footer"><span>© 2026 Ingyu&apos;s AI World. All rights reserved.</span><nav aria-label="서비스 안내"><a href="/terms.html" target="_blank" rel="noopener">이용약관</a><a href="/privacy.html" target="_blank" rel="noopener">개인정보처리방침</a><a href="/terms.html#school" target="_blank" rel="noopener">학운위 자료</a></nav></footer></body>
    </html>
  );
}


