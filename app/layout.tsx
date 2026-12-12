import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "写真间 · AI 写真工作室",
  description: "上传一张自拍，选一个风格，几分钟拿到一组能直接发出去的写真。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
