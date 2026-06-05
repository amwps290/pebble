import { useQuery } from "@tanstack/react-query";
import { getRssItem } from "@/lib/api";

export const rssItemQueryKey = (itemId: string) => ["rss-item", itemId] as const;

export function useRssItemQuery(itemId: string | null) {
  return useQuery({
    queryKey: rssItemQueryKey(itemId ?? ""),
    queryFn: () => getRssItem(itemId!),
    enabled: !!itemId,
    staleTime: 30_000,
  });
}
