import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Inter } from "next/font/google";
import { KeepSignedIn } from "@/components/KeepSignedIn";
import { ServiceWorker } from "@/components/ServiceWorker";
import "./globals.css";

const title = Cormorant_Garamond({
  variable: "--font-title",
  subsets: ["latin"],
  weight: ["500", "600"],
});

const body = Inter({
  variable: "--font-body",
  subsets: ["latin"],
});

// iOS shows a start-up image only if its size matches the device exactly.
// Keep in step with DEVICES in scripts/make-icons.mjs.
const DEVICES: [number, number][] = [
  [393, 852],
  [430, 932],
  [402, 874],
  [440, 956],
  [420, 912],
  [390, 844],
  [428, 926],
];

export const metadata: Metadata = {
  title: "Traumfänger",
  description: "Dein privates Traumtagebuch.",
  robots: { index: false, follow: false },
  appleWebApp: {
    capable: true,
    title: "Traumfänger",
    statusBarStyle: "black-translucent",
    startupImage: DEVICES.map(([width, height]) => ({
      url: `/splash/${width}x${height}.png`,
      media: `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)`,
    })),
  },
  icons: { apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#0B0E1F",
  viewportFit: "cover",
  colorScheme: "dark",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="de" className={`${title.variable} ${body.variable}`}>
      <body>
        {children}
        <ServiceWorker />
        <KeepSignedIn />
      </body>
    </html>
  );
}
