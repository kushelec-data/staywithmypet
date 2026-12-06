import { MandatoryPhotosContent } from "@/components/onboarding/MandatoryPhotosContent";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Add photos",
};

export default function MandatoryPhotosPage() {
  return <MandatoryPhotosContent />;
}
