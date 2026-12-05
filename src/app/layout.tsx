import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Sky on Your Day",
  description: "Astronomical star atlas and 3D night sky viewer",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
