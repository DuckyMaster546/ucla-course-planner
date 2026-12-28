import type { Metadata, Viewport } from "next";
import "./globals.css";
import ServiceWorkerRegistration from "@/components/ServiceWorkerRegistration";

export const metadata: Metadata = {
  title: "UCLA Course Planner — Samueli Engineering",
  description:
    "Free, open-source, interactive degree planner for UCLA Samueli School of Engineering students. Unofficial — always verify with DARS and your adviser.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icons/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/icons/icon.svg", type: "image/svg+xml" }],
  },
  metadataBase: new URL("https://ucla-course-planner.vercel.app"),
  openGraph: {
    title: "UCLA Course Planner — Samueli Engineering",
    description:
      "Free, open-source, interactive degree planner for UCLA Samueli School of Engineering students. Unofficial — always verify with DARS and your adviser.",
    url: "/",
    siteName: "UCLA Course Planner",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "UCLA Course Planner — Samueli Engineering",
    description:
      "Free, open-source, interactive degree planner for UCLA Samueli School of Engineering students. Unofficial — always verify with DARS and your adviser.",
  },
  appleWebApp: {
    capable: true,
    title: "UCLA Planner",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  themeColor: "#003b5c",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
