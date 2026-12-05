import { QueryClient, QueryClientContext, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useContext } from "react";
import { getRequestToken } from "@/connect";
import useCurrentUser from "@/hooks/useCurrentUser";
import {
  type DrawingsStatus,
  getDrawingsStatus,
  getTextExtractionSettings,
  getTextExtractionStatus,
  readOlderDrawings,
  saveTextExtractionChoice,
  type TextExtractionSettings,
  type TextExtractionStatus,
} from "@/lib/textExtraction";
import { User_Role } from "@/types/proto/api/user_service_pb";

export const textExtractionKeys = {
  settings: ["text-extraction", "settings"] as const,
  status: ["text-extraction", "status"] as const,
  drawings: ["text-extraction", "drawings"] as const,
};

/** Whether text extraction is on; false for a visitor who isn't signed in, without asking the server. */
const fetchStatus = async (): Promise<TextExtractionStatus> => ((await getRequestToken()) ? getTextExtractionStatus() : { enabled: false });

/** Stands in for the app's client where a viewer is rendered on its own, as in a component test; it never fetches. */
const idleClient = new QueryClient();

/**
 * Whether text extraction is on, so "Read text" shows only when it can work. The viewers that offer it are also
 * rendered outside the app's providers; there it is simply off.
 */
export const useTextExtractionEnabled = (): boolean => useTextExtractionStatus().enabled;

/** Whether text extraction is on, and whether drawings are read as they are saved. Both are off outside the app's providers. */
export const useTextExtractionStatus = (): Required<TextExtractionStatus> => {
  const client = useContext(QueryClientContext);
  const { data } = useQuery(
    { queryKey: textExtractionKeys.status, queryFn: fetchStatus, enabled: Boolean(client), staleTime: 5 * 60 * 1000, retry: false },
    client ?? idleClient,
  );
  return { enabled: Boolean(data?.enabled), readDrawings: Boolean(data?.enabled && data?.readDrawings) };
};

/**
 * How the server's reading of one's own drawings stands. While any wait, it is asked again each half minute, so the
 * count goes down as one watches.
 */
export const useDrawingsStatus = (enabled: boolean) =>
  useQuery({
    queryKey: textExtractionKeys.drawings,
    queryFn: getDrawingsStatus,
    enabled,
    retry: false,
    refetchInterval: (query) => ((query.state.data?.pending ?? 0) > 0 ? 30_000 : false),
  });

/** Asks the server to read one's drawings from before reading was on. */
export const useReadOlderDrawings = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: readOlderDrawings,
    onSuccess: (status: DrawingsStatus) => queryClient.setQueryData(textExtractionKeys.drawings, status),
  });
};

/** The instance's text extraction settings, for admins. */
export const useTextExtractionSettings = () => {
  const user = useCurrentUser();
  return useQuery({
    queryKey: textExtractionKeys.settings,
    queryFn: getTextExtractionSettings,
    enabled: user?.role === User_Role.ADMIN,
    staleTime: 5 * 60 * 1000,
  });
};

export const useUpdateTextExtraction = () => {
  const queryClient = useQueryClient();
  const onSuccess = (settings: TextExtractionSettings) => {
    queryClient.setQueryData(textExtractionKeys.settings, settings);
    queryClient.invalidateQueries({ queryKey: textExtractionKeys.status });
  };
  return {
    saveChoice: useMutation({
      mutationFn: ({ providerId, model, readDrawings }: { providerId: string; model: string; readDrawings: boolean }) =>
        saveTextExtractionChoice(providerId, model, readDrawings),
      onSuccess,
    }),
  };
};
