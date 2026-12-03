import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { LazyMotion, MotionConfig, domAnimation } from "framer-motion";
import { ThemeProvider } from "next-themes";
import { router } from "./router";
import "./styles.css";

const container = document.getElementById("root");
if (!container) throw new Error("Missing #root element");

const convexUrl =
  import.meta.env.VITE_CONVEX_URL ?? import.meta.env.CONVEX_URL;

if (!convexUrl) {
  container.innerHTML = `
    <div style="font-family:ui-sans-serif,system-ui;max-width:640px;margin:10vh auto;padding:32px;color:#e6edf3;background:#0b0f14;border:1px solid #23303c;border-radius:16px;line-height:1.6">
      <h1 style="margin-top:0">Convex belum terhubung</h1>
      <p>Jalankan <code style="background:#161d26;padding:2px 6px;border-radius:6px">npx convex dev</code> sekali di root repo untuk membuat deployment dev. CLI akan menulis <code style="background:#161d26;padding:2px 6px;border-radius:6px">VITE_CONVEX_URL</code> ke <code>.env.local</code>.</p>
      <p>Lalu restart <code>pnpm dev:web</code>.</p>
    </div>`;
} else {
  const client = new ConvexReactClient(convexUrl);
  createRoot(container).render(
    <StrictMode>
      <ThemeProvider
        attribute={["class", "data-theme"]}
        defaultTheme="system"
        enableSystem
        enableColorScheme
        storageKey="fharqa-theme"
        disableTransitionOnChange
      >
        <ConvexProvider client={client}>
          <MotionConfig reducedMotion="user">
            <LazyMotion features={domAnimation}>
              <RouterProvider router={router} />
            </LazyMotion>
          </MotionConfig>
        </ConvexProvider>
      </ThemeProvider>
    </StrictMode>,
  );
}
