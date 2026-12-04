import type { Metadata } from "next";
import { OverviewBoard } from "@/components/overview/board";

export const metadata: Metadata = { title: "Overview" };

export default function OverviewPage() {
  return <OverviewBoard />;
}
