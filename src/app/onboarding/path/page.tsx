import { OnboardingPathContent } from "@/components/onboarding/OnboardingPathContent";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Choose how to start",
};

export default function OnboardingPathPage() {
  return <OnboardingPathContent />;
}
