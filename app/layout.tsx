import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  "title": "배움나침반 LearnCompass",
  "description": "질문하고 내 말로 정리하는 배움",
  "icons": {
    "icon": "https://learncompass2.vercel.app/class-icon.png",
    "apple": "https://learncompass2.vercel.app/class-icon.png"
  },
  "openGraph": {
    "type": "website",
    "locale": "ko_KR",
    "title": "배움나침반",
    "description": "질문하고 내 말로 정리하는 배움",
    "siteName": "인규AI월드",
    "url": "https://learncompass2.vercel.app/",
    "images": [
      {
        "url": "https://learncompass2.vercel.app/og.jpg?v=26art",
        "width": 1200,
        "height": 630,
        "alt": "배움나침반"
      }
    ]
  },
  "twitter": {
    "card": "summary_large_image",
    "title": "배움나침반",
    "description": "질문하고 내 말로 정리하는 배움",
    "images": [
      "https://learncompass2.vercel.app/og.jpg?v=26art"
    ]
  }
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


