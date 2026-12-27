import type { Metadata } from "next";
import { Manrope } from "next/font/google";
import type { ReactNode } from "react";
import { ConfirmDialogProvider } from "@/components/confirm-dialog-provider";
import { ShellSessionProvider } from "@/components/shell-session-provider";
import "./globals.css";
import "./workspaces.css";
import "./console.css";
import "./investigation.css";
import "./incident-overview.css";

const displayFont = Manrope({
  subsets: ["latin"],
  variable: "--font-display",
});

export const metadata: Metadata = {
  title: { default: "Operações — Monitor", template: "%s — Monitor" },
  description: "Monitoramento centralizado de aplicações e infraestrutura",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="pt-BR" className={displayFont.variable} data-scroll-behavior="smooth">
      <body><ShellSessionProvider><ConfirmDialogProvider>{children}</ConfirmDialogProvider></ShellSessionProvider></body>
    </html>
  );
}
