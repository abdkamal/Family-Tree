import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-arabic)", "system-ui", "sans-serif"],
      },
      colors: {
        brand: {
          50: "#f0f7f4",
          100: "#dcefe6",
          200: "#bbdfce",
          300: "#8dc7ad",
          400: "#5aa886",
          500: "#398b69",
          600: "#2a6f53",
          700: "#235844",
          800: "#1f4739",
          900: "#1b3b30",
        },
      },
      borderRadius: {
        xl: "0.9rem",
        "2xl": "1.1rem",
      },
      boxShadow: {
        card: "0 1px 2px rgba(16,24,40,0.06), 0 1px 3px rgba(16,24,40,0.1)",
        soft: "0 4px 16px rgba(16,24,40,0.08)",
      },
    },
  },
  plugins: [],
};

export default config;
