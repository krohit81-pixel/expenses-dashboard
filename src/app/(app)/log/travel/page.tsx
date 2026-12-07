import type { Metadata } from "next";
import { Hero } from "@/components/ui/hero";
import { TravelTicketImport } from "@/features/travel/components/TravelTicketImport";

export const metadata: Metadata = { title: "Import itinerary" };

export default function TravelImportPage() {
  return (
    <div>
      <Hero title="Import itinerary" />
      <TravelTicketImport />
    </div>
  );
}
