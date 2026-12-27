import type { Metadata } from "next";
export const metadata: Metadata = { title: { absolute: "Platform — Monitor" } };
export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) { return children; }
