import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "./globals.css";
import { AppShell } from "@/components/app-shell";
import { FinanceProvider } from "@/lib/finance-provider";
import { ModuleProvider } from "@/lib/module-provider";

export const metadata: Metadata = {
  title: "Fluo",
  description: "Administrá tus finanzas personales de forma privada y sencilla.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon-192.png", apple: "/icon-192.png" },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Fluo" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f8f2" },
    { media: "(prefers-color-scheme: dark)", color: "#111a15" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const instant = false;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es-AR" suppressHydrationWarning>
      <body>
        <FinanceProvider>
          <ModuleProvider><AppShell>{children}</AppShell></ModuleProvider>
        </FinanceProvider>
      </body>
    </html>
  );
}
