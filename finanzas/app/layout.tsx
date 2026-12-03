import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppShell } from "@/components/app-shell";
import { FinanceProvider } from "@/lib/finance-provider";

export const metadata: Metadata = {
  title: "Mis Finanzas",
  description: "Administrá tus finanzas personales de forma privada y sencilla.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon-192.png", apple: "/icon-192.png" },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Mis Finanzas" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f7ef" },
    { media: "(prefers-color-scheme: dark)", color: "#111914" },
  ],
  width: "device-width",
  initialScale: 1,
};

export const instant = false;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" suppressHydrationWarning>
      <body>
        <FinanceProvider>
          <AppShell>{children}</AppShell>
        </FinanceProvider>
      </body>
    </html>
  );
}
