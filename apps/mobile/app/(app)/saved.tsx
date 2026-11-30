import { SavedScreen } from "@/screens/profile/SavedScreen";
import { useProfileNav } from "@/screens/profile/nav";

/** Saved posts (05 §3.1.4). */
export default function SavedRoute() {
  const nav = useProfileNav();
  return <SavedScreen onBack={nav.back} nav={nav} />;
}
