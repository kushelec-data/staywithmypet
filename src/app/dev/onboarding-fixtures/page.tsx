import { notFound } from "next/navigation";
import { OnboardingFixturePreview } from "@/components/onboarding/OnboardingFixturePreview";

export const metadata = {
  title: "Onboarding fixtures",
  robots: { index: false, follow: false },
};

/** Local visual fixtures only. Production requests 404. No database access. */
export default function OnboardingFixturesPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <OnboardingFixturePreview />;
}
