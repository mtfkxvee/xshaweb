import { useQuery } from "@tanstack/react-query";
import { rootRouteId, useLoaderData } from "@tanstack/react-router";
import { getSiteSettings } from "@/lib/erpnext/site-settings";
import { mockSiteSettings } from "@/lib/erpnext/mock-data";
import type { SiteSettings } from "@/lib/erpnext/types";

export const SITE_SETTINGS_QUERY_KEY = ["site-settings"] as const;

// The root route loader fetches Site Settings on the server, so the first
// render (SSR included) already has the live ERPNext content. The query
// keeps it fresh on the client; mock-data.ts is only a last-resort fallback
// (e.g. local dev without ERPNext credentials). staleTime matches the
// server's own Cache-Control max-age (see site-settings.ts).
export function useSiteSettings(): SiteSettings {
  const rootData = useLoaderData({ from: rootRouteId }) as
    | { siteSettings?: SiteSettings }
    | undefined;
  const initial = rootData?.siteSettings;
  const { data } = useQuery({
    queryKey: SITE_SETTINGS_QUERY_KEY,
    queryFn: () => getSiteSettings(),
    staleTime: 60_000,
    initialData: initial,
  });
  return data ?? initial ?? mockSiteSettings;
}
