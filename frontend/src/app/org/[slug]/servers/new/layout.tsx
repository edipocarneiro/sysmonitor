import type { Metadata } from "next";
export const metadata: Metadata = { title: { absolute: "Novo servidor — Monitor" } };
export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) { return children; }
