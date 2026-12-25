import type { Config } from "tailwindcss";

// AKSPEN RUSA design tokens — light mode: white + navy only;
// dark mode: graphite gray background + bright navy accent.
// Token names (ice/navy) are inherited from the Novelovia clone
// and kept so every existing utility class recolors at once.
// No gradients: every accent surface is a solid color.
// Typography: Plus Jakarta Sans (UI/headings) + Newsreader (reader).
const config: Config = {
  darkMode: "class",
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: {
          // Desaturated ink-navy: headings read as printed ink, not
          // saturated SaaS blue. Deeper stays for dark grounds.
          // (deep/soft/mist removed 2026-12-16: zero usages.)
          DEFAULT: "#0A1F44",
          deeper: "#06142E",
        },
        ice: {
          // Navy ramp (was ice blue). DEFAULT is the mid navy
          // accent (highlights, small marks, white text on it);
          // filled primary buttons use the deeper `calm` navy.
          // `bright` is the dark-mode text navy on graphite,
          // `soft` the pale navy tint surface in light mode.
          DEFAULT: "#2563C4",
          bright: "#A9C6F2",
          deep: "#0A2A5E",
          soft: "#E4ECF8",
          calm: "#0F3A7A",
          calmHover: "#1A4C96",
          // Brighter navy in dark mode so filled pills/buttons
          // keep a visible edge on graphite.
          calmDark: "#2563C4",
        },
        // Muted gold, small coin marks only — never a surface fill.
        coin: {
          DEFAULT: "#A97B24",
          soft: "#F6EBCB",
          bright: "#D9B36A",
        },
        // Muted destructive red (outline style, see .aks-btn-danger).
        danger: {
          DEFAULT: "#B42318",
          soft: "#FEF3F2",
          bright: "#F97066",
        },
        // Semantic status tokens (2026-12-16): success/warning join
        // danger so no surface needs raw emerald/amber/red palette
        // classes. Muted, flat, paired soft (light bg) + bright
        // (dark-mode text) like danger.
        success: {
          DEFAULT: "#067647",
          soft: "#ECFDF3",
          bright: "#32D583",
        },
        warning: {
          DEFAULT: "#B54708",
          soft: "#FFFAEB",
          bright: "#FDB022",
        },
        // Dark-mode neutrals: graphite grays that pair with navy.
        // (border removed 2026-12-16: zero usages; hairlines are
        // white/10 in dark mode.)
        graphite: {
          DEFAULT: "#111113",
          surface: "#1C1C1F",
          raised: "#26262B",
          text: "#F4F4F5",
          muted: "#A1A1AA",
        },
        // Navy-tinted ink for body text on white.
        ink: { DEFAULT: "#1B2740" },
      },
      fontFamily: {
        // next/font variables set in app/layout.tsx; stacks as fallback.
        // Headings/UI: Plus Jakarta Sans. Reading column: Newsreader.
        display: ["var(--font-body)", "'Plus Jakarta Sans'", "system-ui", "-apple-system", "'Segoe UI'", "sans-serif"],
        reader: ["var(--font-reader)", "Newsreader", "Georgia", "'Times New Roman'", "serif"],
        body: ["var(--font-body)", "'Plus Jakarta Sans'", "system-ui", "-apple-system", "'Segoe UI'", "sans-serif"],
        sans: ["var(--font-body)", "'Plus Jakarta Sans'", "system-ui", "-apple-system", "'Segoe UI'", "sans-serif"],
      },
      // Two shadow levels only (2026-12-16): card (resting) and
      // lift (floating: modal/drawer/popover). The stock
      // sm/md/lg/xl/2xl names alias onto them so a stray
      // shadow-xl cannot invent a third elevation; cover keeps
      // its deeper book shadow. (accent + fade animation removed: dead.)
      boxShadow: {
        sm: "0 1px 2px rgba(16,24,40,0.04), 0 4px 16px -6px rgba(16,24,40,0.08)",
        DEFAULT: "0 1px 2px rgba(16,24,40,0.04), 0 4px 16px -6px rgba(16,24,40,0.08)",
        card: "0 1px 2px rgba(16,24,40,0.04), 0 4px 16px -6px rgba(16,24,40,0.08)",
        md: "0 2px 4px rgba(16,24,40,0.05), 0 12px 32px -12px rgba(16,24,40,0.14)",
        lg: "0 2px 4px rgba(16,24,40,0.05), 0 12px 32px -12px rgba(16,24,40,0.14)",
        xl: "0 2px 4px rgba(16,24,40,0.05), 0 12px 32px -12px rgba(16,24,40,0.14)",
        "2xl": "0 2px 4px rgba(16,24,40,0.05), 0 12px 32px -12px rgba(16,24,40,0.14)",
        lift: "0 2px 4px rgba(16,24,40,0.05), 0 12px 32px -12px rgba(16,24,40,0.14)",
        cover: "0 1px 3px rgba(16,24,40,0.18), 0 12px 28px -10px rgba(16,24,40,0.35)",
        inset: "inset 0 1px 0 rgba(255,255,255,0.14)",
      },
      // Radius scale (2026-12-16): 4 badge/kbd, 6 chip, 8 card /
      // button / input / dialog; full only for true pills,
      // avatars and progress tracks. xl-4xl alias onto 8 so the
      // old rounded-xl/2xl/3xl surfaces land on the same radius
      // without a flag-day rename; new code writes rounded-lg.
      borderRadius: {
        sm: "4px",
        DEFAULT: "6px",
        md: "6px",
        lg: "8px",
        xl: "8px",
        "2xl": "8px",
        "3xl": "8px",
        "4xl": "8px",
      },
      // Official z-scale (2026-12-16). One layer per job; new
      // code uses the named utilities (z-modal, z-popover, …),
      // never z-[61]-style one-offs. Local stacking inside a
      // component (canvas rails, cover badges) stays z-10/z-20.
      zIndex: {
        raised: "10",
        sticky: "30",
        header: "40",
        popover: "50",
        drawer: "60",
        sheet: "70",
        modal: "80",
        toast: "90",
        confirm: "100",
      },
      // Type scale (2026-12-16), six steps: caption 11, meta 13,
      // body 15, lead 17, title 22 (dialog/section-small), plus
      // .aks-section-title 24/28 and .aks-page-title 30/36 in
      // globals.css for the two display steps.
      fontSize: {
        caption: ["11px", { lineHeight: "16px" }],
        meta: ["13px", { lineHeight: "20px" }],
        body: ["15px", { lineHeight: "24px" }],
        lead: ["17px", { lineHeight: "26px" }],
        title: ["22px", { lineHeight: "28px" }],
      },
    },
  },
  plugins: [],
};

export default config;
