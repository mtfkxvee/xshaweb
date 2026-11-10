import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { getSiteSettings } from "../lib/erpnext/site-settings";
import { mockSiteSettings } from "../lib/erpnext/mock-data";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { CartProvider } from "../components/cart-context";
import { CartDrawer } from "../components/cart-drawer";
import { OutletProvider } from "../components/outlet-context";
import { Toaster } from "../components/ui/sonner";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-primary">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Halaman tidak ditemukan</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Halaman yang Anda cari tidak tersedia atau telah dipindahkan.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-on-primary transition-colors hover:bg-primary/90"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Halaman ini gagal dimuat
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Terjadi kesalahan. Silakan coba lagi atau kembali ke beranda.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-on-primary transition-colors hover:bg-primary/90"
          >
            Coba lagi
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Beranda
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  // Site Settings are fetched here so the server-rendered HTML of every page
  // (header, footer, Tentang, ...) already contains the ERPNext content.
  // Before this, useSiteSettings() only fetched on the client, so the SSR
  // HTML (what crawlers and slow connections see) showed mock-data.ts.
  loader: async () => {
    try {
      return { siteSettings: await getSiteSettings() };
    } catch {
      return { siteSettings: mockSiteSettings };
    }
  },
  staleTime: 60_000,
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "google-site-verification", content: "FmYW0jg7j47V8mqryG7ctV37bp88db4xRkf3I_UdBt4" },
      { title: "X-SHA | X-Tra Ordinary Shopping Ambience" },
      {
        name: "description",
        content:
          "X-SHA, toko ritel Tasikmalaya sejak 2006: fashion, kebutuhan harian, kasur & karpet, hingga elektronik di 16+ outlet Priangan Timur.",
      },
      { name: "author", content: "X-SHA" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      // Bricolage Grotesque, Plus Jakarta Sans, and Material Symbols are
      // self-hosted (bundled via styles.css @import from node_modules) so
      // the page never depends on a fonts.googleapis.com round trip.
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico", sizes: "48x48" },
      { rel: "icon", href: "/favicon-96x96.png", type: "image/png", sizes: "96x96" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/site.webmanifest" },
    ] as Array<Record<string, string>>,
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

// Applies a previously-chosen dark theme before first paint, so a returning
// visitor who picked dark doesn't see a light-mode flash. Runs synchronously
// as the first thing in <head>, before the stylesheet even resolves. Default
// (nothing stored, or storage unavailable) is light — this script only ever
// adds the dark attribute, never removes it, so it can't override that.
const THEME_INIT_SCRIPT = `
(function () {
  try {
    if (localStorage.getItem('xsha-theme') === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    }
  } catch (e) {}
})();
`;

function RootShell({ children }: { children: ReactNode }) {
  // Canonical always points at the apex (non-www) https origin, path only
  // (query strings like ?q= are intentionally dropped).
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <html lang="id">
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <link
          rel="canonical"
          href={`https://x-sha.id${pathname === "/" ? "/" : pathname.replace(/\/+$/, "")}`}
        />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <OutletProvider>
        <CartProvider>
          {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
          <Outlet />
          <CartDrawer />
          <Toaster />
        </CartProvider>
      </OutletProvider>
    </QueryClientProvider>
  );
}
