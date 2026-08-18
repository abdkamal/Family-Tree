import type { Metadata, Viewport } from "next";
import "./globals.css";
import "@xyflow/react/dist/style.css";
import { ToastProvider } from "@/components/ui/Toast";
import { ThemeScript } from "@/components/ThemeScript";

export const metadata: Metadata = {
  title: process.env.APP_TITLE || "شجرة العائلة",
  description: "تطبيق بسيط لإدارة وعرض شجرة العائلة",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: "#398b69",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
