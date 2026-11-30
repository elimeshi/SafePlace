import { useLocalSearchParams } from "expo-router";
import { AboutScreen } from "@/screens/profile/AboutScreen";
import { useProfileNav } from "@/screens/profile/nav";

/** A profile's About page (05 §2.4). */
export default function UserAboutRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AboutScreen key={String(id)} targetId={String(id)} onBack={useProfileNav().back} />;
}
