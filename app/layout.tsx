import type { Metadata, Viewport } from "next";
import "./globals.css";
import "@xyflow/react/dist/style.css";
import { ToastProvider } from "@/components/ui/Toast";
import { ThemeScript } from "@/components/ThemeScript";

const APP_TITLE = process.env.APP_TITLE || "شجرة العائلة";

export const metadata: Metadata = {
  title: APP_TITLE,
  description: "تطبيق بسيط لإدارة وعرض شجرة العائلة",
  robots: { index: false, follow: false },
  // تثبيت على الشاشة الرئيسية (PWA بلا service worker: البيانات الشخصية لا تُخزَّن دون اتصال)
  appleWebApp: { capable: true, title: APP_TITLE, statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: "#398b69",
  // لوحة المفاتيح تُصغّر المحتوى بدل تغطيته، والمحتوى يمتد خلف الحواف مع safe-area
  interactiveWidget: "resizes-content",
  viewportFit: "cover",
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
