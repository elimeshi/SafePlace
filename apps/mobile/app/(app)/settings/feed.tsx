import { FilterSettingsScreen } from "@/screens/settings/FilterSettingsScreen";

/** Settings → Feed preferences (06 §3.5): the suggested-posts toggle through the same double confirm. */
export default function FeedPreferences() {
  return <FilterSettingsScreen variant="feed" />;
}
