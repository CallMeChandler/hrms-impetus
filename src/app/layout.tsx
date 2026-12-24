import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Impetus HR", template: "%s | Impetus HR" },
  description: "Impetus Research internal HR portal",
  robots: { index: false, follow: false },
  icons: { icon: "/brand/icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#002060",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full" suppressHydrationWarning>
        {children}
        <Toaster
          position="bottom-right"
          toastOptions={{
            classNames: {
              toast: "!rounded-[12px] !border-ink-200 !shadow-[var(--shadow-pop)] !font-sans !text-[13px]",
              title: "!font-medium !text-ink-900",
              description: "!text-ink-600",
            },
          }}
        />
      </body>
    </html>
  );
}
