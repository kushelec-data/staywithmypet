import { ImplicitSessionContinue } from "@/components/auth/ImplicitSessionContinue";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Confirming",
};

export default function AuthSessionPage() {
  return <ImplicitSessionContinue />;
}
