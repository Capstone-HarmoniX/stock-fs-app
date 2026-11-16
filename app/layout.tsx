import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "@/styles/globals.css";
import { Toaster } from "@/components/base/toast/toast";
import { DirectionProvider } from "@/components/foundations/direction/direction";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  axes: ["opsz"],
});

export const metadata: Metadata = {
  title: "BYN Stok",
  description: "Pencatatan stok, pesanan, pengiriman, dan bon BYN Jaya Perkasa Grosir",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// Applies the saved theme before first paint so dark mode never flashes light.
// Same storage key as BoardUI's theme toggle.
const themeScript = `try{if(localStorage.getItem("boardui:theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id" className={`${inter.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full bg-background-full text-text-primary">
        <DirectionProvider locale="id-ID">
          {children}
          <Toaster position="top-center" limit={3} closeLabel="Tutup notifikasi" />
        </DirectionProvider>
      </body>
    </html>
  );
}
