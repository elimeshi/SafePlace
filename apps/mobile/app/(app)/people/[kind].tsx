import { useLocalSearchParams } from "expo-router";
import { PeopleScreen } from "@/screens/profile/PeopleScreen";
import { useProfileNav } from "@/screens/profile/nav";

/** My following / my followers (05 §3.1.6). Any other kind falls back to following. */
export default function PeopleRoute() {
  const { kind } = useLocalSearchParams<{ kind: string }>();
  const nav = useProfileNav();
  const k = kind === "followers" ? "followers" : "following";
  return <PeopleScreen key={k} kind={k} onBack={nav.back} openUser={nav.openUser} />;
}
