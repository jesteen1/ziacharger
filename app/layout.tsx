import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "EV Charger Station — Live GPS Map & Zia Agent",
  description:
    "Find nearby, currently working EV charging stations with live GPS, browser geolocation and Zia Agent rerouting.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-slate-950 text-slate-100 font-sans">
        {children}
      </body>
    </html>
  );
}
