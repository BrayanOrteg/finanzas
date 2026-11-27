import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Special_Elite } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";
import { Sidebar } from "@/components/layout/sidebar";
import { AutoPost } from "@/components/layout/auto-post";
import { Topbar } from "@/components/layout/topbar";
import { getAccounts, getCategories, getFamilyMemberRefs, getSettings } from "@/lib/queries";

export const dynamic = "force-dynamic";

const display = Special_Elite({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-display-loaded",
  display: "swap",
});

const body = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-body-loaded",
  display: "swap",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono-loaded",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Finanzas · Control personal",
    template: "%s · Finanzas",
  },
  description:
    "App local para controlar ingresos, gastos, deudas, capacidad de endeudamiento y proyección.",
  applicationName: "Finanzas",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Finanzas",
    statusBarStyle: "black-translucent",
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0a0a0a",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const accounts = getAccounts();
  const categories = getCategories();
  const familyMembers = getFamilyMemberRefs();
  const settings = getSettings();

  return (
    <html
      lang="es"
      className={`${display.variable} ${body.variable} ${mono.variable}`}
    >
      <body>
        <AutoPost />
        <Sidebar profileName={settings.profile_name ?? ""} />
        <div className="lg:pl-60">
          <Topbar
            accounts={accounts}
            categories={categories}
            familyMembers={familyMembers}
          />
          <main className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
            {children}
          </main>
        </div>
        <Toaster
          position="bottom-right"
          theme="dark"
          richColors
          closeButton
          toastOptions={{
            style: {
              background: "#12130f",
              border: "1px solid #a51e24",
              color: "#d8d3c5",
            },
          }}
        />
      </body>
    </html>
  );
}
