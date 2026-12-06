import { QuickSetupContent } from "@/components/onboarding/QuickSetupContent";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Quick Setup",
};

export default function QuickSetupPage() {
  return <QuickSetupContent />;
}
