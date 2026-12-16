import { createFileRoute } from "@tanstack/react-router";
import { getPromoBanners, parseScope } from "@/lib/erpnext/products";
import { corsPreflight, json, proxyPrivateImage } from "@/lib/erpnext/mobile-request";

export const Route = createFileRoute("/api/mobile/promo-banners")({
  server: {
    handlers: {
      OPTIONS: () => corsPreflight(),
      GET: async ({ request }) => {
        const scope = parseScope(new URL(request.url).searchParams.get("scope"));
        const banners = await getPromoBanners({ data: { scope } });
        return json(
          banners.map((b) => ({ ...b, image: proxyPrivateImage(b.image, request.url) })),
        );
      },
    },
  },
});
