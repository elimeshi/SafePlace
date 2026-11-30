import { MeScreen } from "@/screens/profile/MeScreen";
import { useProfileNav } from "@/screens/profile/nav";

/** The Profile tab: the personal area (05 §3). */
export default function ProfileTab() {
  return <MeScreen nav={useProfileNav()} />;
}
