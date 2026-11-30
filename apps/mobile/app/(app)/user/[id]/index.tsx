import { useLocalSearchParams } from "expo-router";
import { ProfileScreen } from "@/screens/profile/ProfileScreen";
import { useProfileNav } from "@/screens/profile/nav";

/** A public profile (05 §2): another user's, or how others see mine. */
export default function UserRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ProfileScreen key={String(id)} targetId={String(id)} nav={useProfileNav()} />;
}
