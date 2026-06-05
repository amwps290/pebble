import { useQuery } from "@tanstack/react-query";
import { listRssItems } from "@/lib/api";

export const RSS_ITEMS_PAGE_SIZE = 100;

export const rssItemsQueryKey = (
  feedId: string | null,
  unreadOnly: boolean,
  starredOnly: boolean,
  query: string,
  limit: number,
  offset: number,
) => ["rss-items", feedId ?? "all", unreadOnly, starredOnly, query.trim(), limit, offset] as const;

export function useRssItemsQuery(
  feedId: string | null,
  unreadOnly: boolean,
  starredOnly: boolean,
  query: string,
  limit = RSS_ITEMS_PAGE_SIZE,
  offset = 0,
) {
  return useQuery({
    queryKey: rssItemsQueryKey(feedId, unreadOnly, starredOnly, query, limit, offset),
    queryFn: () => listRssItems(feedId, unreadOnly, starredOnly, query, limit, offset),
    staleTime: 30_000,
  });
}
