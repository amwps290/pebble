import { useQuery } from "@tanstack/react-query";
import { listRssItems } from "@/lib/api";

export const RSS_ITEMS_PAGE_SIZE = 100;

export const rssItemsQueryKey = (
  feedId: string | null,
  unreadOnly: boolean,
  starredOnly: boolean,
  limit: number,
  offset: number,
) => ["rss-items", feedId ?? "all", unreadOnly, starredOnly, limit, offset] as const;

export function useRssItemsQuery(
  feedId: string | null,
  unreadOnly: boolean,
  starredOnly: boolean,
  limit = RSS_ITEMS_PAGE_SIZE,
  offset = 0,
) {
  return useQuery({
    queryKey: rssItemsQueryKey(feedId, unreadOnly, starredOnly, limit, offset),
    queryFn: () => listRssItems(feedId, unreadOnly, starredOnly, limit, offset),
    staleTime: 30_000,
  });
}
