/** @type {import('next').NextConfig} */
const nextConfig = {
  // ينتج خادماً مستقلاً يمكن تضمينه في الحزمة المحلية لويندوز، من دون
  // الاعتماد على Node.js المثبت في جهاز المستخدم.
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  // Telemetry is disabled via NEXT_TELEMETRY_DISABLED=1 in the Docker image.
  experimental: {
    // Keep server actions body limit reasonable for photo uploads.
    serverActions: {
      bodySizeLimit: "8mb",
    },
  },
  async headers() {
    const isProd = process.env.NODE_ENV === "production";
    // React/Next needs 'unsafe-inline' for styles; scripts use nonces in prod
    // but Next's inline bootstrap requires 'unsafe-inline' fallback. We avoid
    // 'unsafe-eval' in production (only dev/react-refresh needs it).
    const csp = [
      "default-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "style-src 'self' 'unsafe-inline'",
      `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`,
      "connect-src 'self'",
    ].join("; ");

    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
