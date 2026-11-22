import { Redirect } from "expo-router";
import { useClub } from "../../data/club-provider";
import { LoadingScreen } from "../../components/ui";
export default function Callback() {
  const { onboardingComplete, loading } = useClub();
  if (loading) return <LoadingScreen />;
  return <Redirect href={onboardingComplete ? "/" : "/welcome"} />;
}
