import { useQuery } from "@tanstack/react-query";
import { listRssFeeds } from "@/lib/api";

export const rssFeedsQueryKey = () => ["rss-feeds"] as const;

export function useRssFeedsQuery() {
  return useQuery({
    queryKey: rssFeedsQueryKey(),
    queryFn: listRssFeeds,
    staleTime: 60_000,
  });
}
