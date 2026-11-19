import { usePageRefresh } from "../data/use-page-refresh";
import { HikeHistory } from "../components/hike-history";
import { useHikeHistory } from "../data/hike-history";
export default function YourHikes() {
  const { hikes, refresh } = useHikeHistory();
  const page = usePageRefresh([() => refresh()]);
  return (
    <HikeHistory
      hikes={hikes}
      refreshing={page.refreshing}
      onRefresh={() => void page.refresh()}
    />
  );
}
