import type { Metadata, Viewport } from "next"
import { Jost } from "next/font/google"
import "./globals.css"
import { robotsFor } from "@/lib/seo/metadata"
import { site } from "@/lib/site"

const brand = Jost({ subsets: ["latin"], variable: "--font-brand", display: "swap" })

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: { default: site.title, template: `%s | ${site.name}` },
  description: site.description,
  applicationName: site.name,
  robots: robotsFor(),
}

export const viewport: Viewport = { themeColor: "#ffffff" }

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang={site.locale} className={brand.variable}>
      <body className="bg-bg font-sans text-fg antialiased">{children}</body>
    </html>
  )
}
