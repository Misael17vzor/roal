import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import NavbarROAL from "@/components/Navbar";
import AuthGuard from "@/components/AuthGuard";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ROAL — Inventario, Pedidos y Operaciones",
  description:
    "Sistema de gestión de inventario, pedidos, recepciones, entregas con firma digital y reportes ROAL.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <a
          href="#contenido-principal"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-[#714B67] focus:text-white focus:px-3 focus:py-1.5 focus:rounded-xs focus:text-xs focus:font-semibold"
        >
          Saltar al contenido principal
        </a>
        <AuthGuard>
          <NavbarROAL />
          <main id="contenido-principal" className="flex-1 flex flex-col">
            {children}
          </main>
        </AuthGuard>
      </body>
    </html>
  );
}
