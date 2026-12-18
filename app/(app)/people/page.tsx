import type { Metadata } from "next";
import { PeopleBoard } from "@/components/people/people-board";

export const metadata: Metadata = { title: "People" };

export default function PeoplePage() {
  return <PeopleBoard />;
}
