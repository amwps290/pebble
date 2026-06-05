import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  addRssFeed,
  deleteRssFeed,
  exportRssOpml,
  importRssOpml,
  markAllRssItemsRead,
  markRssItemRead,
  markRssItemStarred,
  refreshAllRssFeeds,
  refreshRssFeed,
} from "@/lib/api";
import { rssFeedsQueryKey } from "@/hooks/queries/useRssFeedsQuery";
import { rssItemQueryKey } from "@/hooks/queries/useRssItemQuery";

function invalidateRssLists(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: rssFeedsQueryKey() });
  queryClient.invalidateQueries({ queryKey: ["rss-items"] });
}

export function useAddRssFeedMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (url: string) => addRssFeed(url),
    onSuccess: () => invalidateRssLists(queryClient),
  });
}

export function useExportRssOpmlMutation() {
  return useMutation({
    mutationFn: exportRssOpml,
  });
}

export function useImportRssOpmlMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: string) => importRssOpml(data),
    onSuccess: () => invalidateRssLists(queryClient),
  });
}

export function useDeleteRssFeedMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (feedId: string) => deleteRssFeed(feedId),
    onSuccess: () => {
      invalidateRssLists(queryClient);
      queryClient.invalidateQueries({ queryKey: ["rss-item"] });
    },
  });
}

export function useRefreshRssFeedMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (feedId: string) => refreshRssFeed(feedId),
    onSettled: () => invalidateRssLists(queryClient),
  });
}

export function useRefreshAllRssFeedsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: refreshAllRssFeeds,
    onSettled: () => invalidateRssLists(queryClient),
  });
}

export function useMarkRssItemReadMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ itemId, isRead }: { itemId: string; isRead: boolean }) =>
      markRssItemRead(itemId, isRead),
    onSettled: (_data, _error, variables) => {
      invalidateRssLists(queryClient);
      queryClient.invalidateQueries({ queryKey: rssItemQueryKey(variables.itemId) });
    },
  });
}

export function useMarkRssItemStarredMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ itemId, isStarred }: { itemId: string; isStarred: boolean }) =>
      markRssItemStarred(itemId, isStarred),
    onSettled: (_data, _error, variables) => {
      queryClient.invalidateQueries({ queryKey: ["rss-items"] });
      queryClient.invalidateQueries({ queryKey: rssItemQueryKey(variables.itemId) });
    },
  });
}

export function useMarkAllRssItemsReadMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (feedId: string | null) => markAllRssItemsRead(feedId),
    onSettled: () => invalidateRssLists(queryClient),
  });
}
