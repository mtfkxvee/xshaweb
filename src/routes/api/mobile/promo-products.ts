import { createFileRoute } from "@tanstack/react-router";
import { getPromoProducts, parseScope } from "@/lib/erpnext/products";
import { corsPreflight, json, proxyPrivateImage } from "@/lib/erpnext/mobile-request";

export const Route = createFileRoute("/api/mobile/promo-products")({
  server: {
    handlers: {
      OPTIONS: () => corsPreflight(),
      GET: async ({ request }) => {
        const params = new URL(request.url).searchParams;
        const warehouse = params.get("warehouse") ?? undefined;
        const scope = parseScope(params.get("scope"));
        const products = await getPromoProducts({ data: { warehouse, scope } });
        return json(
          products.map((p) => ({ ...p, image: proxyPrivateImage(p.image, request.url) })),
        );
      },
    },
  },
});
