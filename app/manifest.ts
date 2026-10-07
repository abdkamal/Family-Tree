import type { MetadataRoute } from "next";

// PWA قابلة للتثبيت (بلا service worker): البيانات شخصية خلف تسجيل الدخول فلا نخزّنها دون اتصال.
export default function manifest(): MetadataRoute.Manifest {
  const name = process.env.APP_TITLE || "شجرة العائلة";
  return {
    name,
    short_name: name.length > 14 ? "شجرة العائلة" : name,
    description: "تطبيق بسيط لإدارة وعرض شجرة العائلة",
    lang: "ar",
    dir: "rtl",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f5f7f6",
    theme_color: "#398b69",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
