import { FilterSettingsScreen } from "@/screens/settings/FilterSettingsScreen";

/** Settings → Content filter (06 §3.3): four levels and two toggles, every change behind the double confirm. */
export default function ContentFilterSettings() {
  return <FilterSettingsScreen variant="filter" />;
}
