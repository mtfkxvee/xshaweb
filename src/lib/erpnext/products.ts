import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { erpRequest, erpToday, jsonFields, jsonFilters } from "./client";
import { getErpnextConfig, isErpnextConfigured } from "./config";
import { mockItemGroups, mockProducts } from "./mock-data";
import type { ItemGroup, Product } from "./types";

// Shared cache durations for this file's read endpoints — short because
// price/stock can change anytime, but long enough to absorb the burst of
// re-renders a single page interaction (filter change, pagination) causes.
const CACHE_SHORT = "public, max-age=30, stale-while-revalidate=30"; // price/stock-sensitive
const CACHE_MEDIUM = "public, max-age=120, stale-while-revalidate=60"; // banners, category tree

const PLACEHOLDER_IMAGE = "/product-placeholder.svg";

type ErpItem = {
  name: string;
  item_name: string;
  item_group: string;
  standard_rate: number;
  image: string | null;
  description: string | null;
};

// "Tersisa N" is shown only at or below this many units.
export const LOW_STOCK_THRESHOLD = 5;

export function lowStockOf(quantity: number | null | undefined): number | undefined {
  if (quantity == null) return undefined;
  const whole = Math.floor(quantity);
  return whole >= 1 && whole <= LOW_STOCK_THRESHOLD ? whole : undefined;
}

function mapItemToProduct(item: ErpItem, erpBaseUrl: string, discount?: ErpPricingRule): Product {
  const oldPrice = item.standard_rate ?? 0;
  const priceFields = discount ? discountFor(discount, oldPrice) : null;
  return {
    id: item.name,
    name: item.item_name || item.name,
    category: item.item_group,
    price: priceFields ? priceFields.price : oldPrice,
    image: item.image ? `${erpBaseUrl}${item.image}` : PLACEHOLDER_IMAGE,
    alt: item.item_name || item.name,
    ...(priceFields ? { oldPrice, discountPercent: priceFields.discountPercent } : {}),
  };
}

const SALEABLE_ITEM_FILTERS = [
  ["disabled", "=", 0],
  ["is_sales_item", "=", 1],
];

export type ProductQuery = {
  search?: string;
  itemGroup?: string;
  // Whether `itemGroup` is a branch (Department/Category — matched via
  // "descendants of") or a leaf Sub Category (matched via exact equality).
  itemGroupIsGroup?: boolean;
  // Outlet warehouse (Outlet.warehouse_consumer_apps — a leaf, or a group
  // whose descendants count too) to restrict results to items that have
  // stock there (Bin.actual_qty > 0). The quantity itself is never
  // exposed to the client — it's only used as a filter.
  warehouse?: string;
  // Optional top-level Item Groups to stay within (each with everything
  // under it) — the mobile app is FMCG-only and sends FOOD, NONFOOD, FRESH.
  // Left out, nothing changes (the website never sends it).
  scope?: string[];
  page?: number;
  pageSize?: number;
  sort?: "relevance" | "price_asc" | "price_desc";
};

export type ProductPage = {
  products: Product[];
  total: number;
};

// Frappe doesn't allow filtering on dotted/joined fields (only selecting
// them), so a branch item_group ("descendants of") can't be pushed into the
// Bin query directly. Resolve it to the concrete set of matching Item Group
// names up front via a plain query against Item Group itself (a real tree
// doctype, where "descendants of" works natively).
async function resolveItemGroupNames(itemGroup: string, isGroup: boolean): Promise<Set<string>> {
  if (!isGroup) return new Set([itemGroup]);
  const res = await erpRequest<{ data: { name: string }[] }>("/api/resource/Item Group", {
    params: {
      fields: jsonFields(["name"]),
      filters: jsonFilters([["name", "descendants of", itemGroup]]),
      limit_page_length: "0",
    },
  });
  return new Set(res.data.map((g) => g.name));
}

// ---- Category scope ------------------------------------------------------

const MAX_SCOPE_ROOTS = 20;

// "FOOD,NONFOOD,FRESH" → ["FOOD", "NONFOOD", "FRESH"]; nothing usable → undefined.
export function parseScope(raw: string | null | undefined): string[] | undefined {
  if (!raw) return undefined;
  const roots = [
    ...new Set(
      raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].slice(0, MAX_SCOPE_ROOTS);
  return roots.length > 0 ? roots : undefined;
}

// The Item Group tree changes rarely; resolving a scope costs one request
// per root, so keep the answer for a while.
const SCOPE_TTL_MS = 10 * 60_000;
const scopeCache = new Map<string, { names: Set<string>; at: number }>();

// Every Item Group name inside the given roots, the roots included.
export async function resolveScopeGroupNames(roots: string[]): Promise<Set<string>> {
  const key = [...roots].sort().join("|");
  const hit = scopeCache.get(key);
  if (hit && Date.now() - hit.at < SCOPE_TTL_MS) return hit.names;
  const results = await Promise.all(
    roots.map((root) =>
      erpRequest<{ data: { name: string }[] }>("/api/resource/Item Group", {
        params: {
          fields: jsonFields(["name"]),
          filters: jsonFilters([["name", "descendants of (inclusive)", root]]),
          limit_page_length: "0",
        },
      }),
    ),
  );
  const names = new Set(results.flatMap((r) => r.data.map((g) => g.name)));
  scopeCache.set(key, { names, at: Date.now() });
  return names;
}

// No scope means everything is in scope.
export function inScope(itemGroup: string | null | undefined, names: Set<string> | null): boolean {
  return !names || (!!itemGroup && names.has(itemGroup));
}

async function scopeNamesFor(scope: string[] | undefined): Promise<Set<string> | null> {
  return scope && scope.length > 0 ? resolveScopeGroupNames(scope) : null;
}

type ErpBinRow = {
  item_code: string;
  // Summed over every rack when the outlet's warehouse is a group.
  actual_qty: number;
  item_name: string;
  item_group: string;
  standard_rate: number;
  image: string | null;
  disabled: number;
  is_sales_item: number;
};

// Items in stock at one outlet's warehouse. Bin doesn't support server-side
// filtering on its joined Item fields (disabled, is_sales_item, item_group),
// so those, plus search/sort/pagination, are applied in memory over the
// warehouse's full stocked-item set — bounded by that warehouse's own stock
// count (thousands at most), not the whole catalog.
type ErpPricingRuleItemCodeRow = { item_code: string; parent: string };

type ErpPricingRuleRow = {
  name: string;
  disable: number;
  selling: number;
  valid_from: string;
  valid_upto: string;
  rate_or_discount: "Rate" | "Discount Percentage" | "Discount Amount";
  discount_percentage: number;
  discount_amount: number;
};

// Same "active selling Pricing Rule" concept getPromoProducts uses, but
// resolved for a specific known set of item codes (one page of catalog/
// search results) instead of scanning rules first. Two queries rather than
// one joined query — the child table's own "parent" field carries no Link
// options metadata (it can point at more than one parent doctype in
// principle), so Frappe can't resolve a "parent.xxx as xxx" dotted select
// on it the way it can for a real Link field like Bin's "item_code.xxx".
async function getActiveDiscounts(itemCodes: string[]): Promise<Map<string, ErpPricingRule>> {
  if (itemCodes.length === 0) return new Map();

  const linkRes = await erpRequest<{ data: ErpPricingRuleItemCodeRow[] }>(
    "/api/resource/Pricing Rule Item Code",
    {
      params: {
        fields: jsonFields(["item_code", "parent"]),
        filters: jsonFilters([
          ["item_code", "in", itemCodes],
          ["parenttype", "=", "Pricing Rule"],
        ]),
        parent: "Pricing Rule",
        limit_page_length: "0",
      },
    },
  );
  if (linkRes.data.length === 0) return new Map();

  const today = erpToday();
  const ruleNames = [...new Set(linkRes.data.map((r) => r.parent))];
  const rulesRes = await erpRequest<{ data: ErpPricingRuleRow[] }>("/api/resource/Pricing Rule", {
    params: {
      fields: jsonFields([
        "name",
        "disable",
        "selling",
        "valid_from",
        "valid_upto",
        "rate_or_discount",
        "discount_percentage",
        "discount_amount",
      ]),
      filters: jsonFilters([
        ["name", "in", ruleNames],
        ["disable", "=", 0],
        ["selling", "=", 1],
        ["valid_from", "<=", today],
        ["valid_upto", ">=", today],
      ]),
      limit_page_length: "0",
    },
  });
  const activeRules = new Map(rulesRes.data.map((r) => [r.name, r]));

  const map = new Map<string, ErpPricingRule>();
  for (const row of linkRes.data) {
    if (map.has(row.item_code)) continue;
    const rule = activeRules.get(row.parent);
    if (!rule) continue;
    map.set(row.item_code, {
      name: rule.name,
      title: rule.name,
      apply_on: "Item Code",
      rate_or_discount: rule.rate_or_discount,
      discount_percentage: rule.discount_percentage,
      discount_amount: rule.discount_amount,
    });
  }
  return map;
}

// ---- Warehouse scoping -----------------------------------------------------
// Stock (Bin) only ever exists on LEAF warehouses. An outlet whose
// `warehouse_consumer_apps` points at a group warehouse (e.g. XSM's
// "AREA XSM - X", with ~670 rack warehouses under it) therefore has no Bin
// rows of its own — matching it exactly returns nothing. A group is matched
// as "itself and everything under it" instead; a leaf keeps the cheaper
// exact match.
const WAREHOUSE_META_TTL_MS = 10 * 60_000;
const warehouseGroupCache = new Map<string, { isGroup: boolean; at: number }>();

async function warehouseFilter(warehouse: string): Promise<[string, string, string]> {
  const cached = warehouseGroupCache.get(warehouse);
  let isGroup = false;
  if (cached && Date.now() - cached.at < WAREHOUSE_META_TTL_MS) {
    isGroup = cached.isGroup;
  } else {
    try {
      const res = await erpRequest<{ data: { is_group: number } }>(
        `/api/resource/Warehouse/${encodeURIComponent(warehouse)}`,
      );
      isGroup = Boolean(res.data.is_group);
      warehouseGroupCache.set(warehouse, { isGroup, at: Date.now() });
    } catch {
      // Unknown warehouse / ERPNext hiccup: fall back to the exact match
      // (the previous behavior) rather than failing the whole request.
    }
  }
  return isGroup
    ? ["warehouse", "descendants of (inclusive)", warehouse]
    : ["warehouse", "=", warehouse];
}

// The in-stock item list of one outlet is the same for every catalog page,
// search and sort — and for a group warehouse it is thousands of rows — so
// the finished list is kept for a short while instead of being re-read from
// ERPNext on each request. Only RESOLVED data is cached (never a pending
// promise): a Worker must not await I/O started by another request.
const STOCK_CACHE_TTL_MS = 45_000;
const STOCK_CACHE_MAX_WAREHOUSES = 40;
const stockRowsCache = new Map<string, { at: number; rows: ErpBinRow[] }>();

async function loadStockRows(warehouse: string): Promise<ErpBinRow[]> {
  const hit = stockRowsCache.get(warehouse);
  if (hit && Date.now() - hit.at < STOCK_CACHE_TTL_MS) return hit.rows;

  const res = await erpRequest<{ data: ErpBinRow[] }>("/api/resource/Bin", {
    params: {
      fields: jsonFields([
        "item_code",
        "actual_qty",
        "item_code.item_name as item_name",
        "item_code.item_group as item_group",
        "item_code.standard_rate as standard_rate",
        "item_code.image as image",
        "item_code.disabled as disabled",
        "item_code.is_sales_item as is_sales_item",
      ]),
      filters: jsonFilters([await warehouseFilter(warehouse), ["actual_qty", ">", 0]]),
      limit_page_length: "0",
    },
  });

  // A group warehouse holds the same item on many racks: one row per item,
  // with the quantity summed across them.
  const byItem = new Map<string, ErpBinRow>();
  for (const row of res.data) {
    const existing = byItem.get(row.item_code);
    if (existing) existing.actual_qty += row.actual_qty ?? 0;
    else byItem.set(row.item_code, { ...row, actual_qty: row.actual_qty ?? 0 });
  }
  const rows = [...byItem.values()];

  stockRowsCache.set(warehouse, { at: Date.now(), rows });
  if (stockRowsCache.size > STOCK_CACHE_MAX_WAREHOUSES) {
    const oldest = stockRowsCache.keys().next().value;
    if (oldest !== undefined) stockRowsCache.delete(oldest);
  }
  return rows;
}

async function getProductsInStock(
  data: ProductQuery,
  page: number,
  pageSize: number,
  erpBaseUrl: string,
): Promise<ProductPage> {
  const [stockRows, groupNames, scopeNames] = await Promise.all([
    loadStockRows(data.warehouse as string),
    data.itemGroup ? resolveItemGroupNames(data.itemGroup, Boolean(data.itemGroupIsGroup)) : null,
    scopeNamesFor(data.scope),
  ]);

  const search = data.search?.toLowerCase();
  let rows = stockRows.filter(
    (r) =>
      r.disabled === 0 &&
      r.is_sales_item === 1 &&
      (!groupNames || groupNames.has(r.item_group)) &&
      inScope(r.item_group, scopeNames) &&
      (!search ||
        r.item_name.toLowerCase().includes(search) ||
        r.item_group.toLowerCase().includes(search)),
  );

  if (data.sort === "price_asc") {
    rows = [...rows].sort((a, b) => a.standard_rate - b.standard_rate);
  } else if (data.sort === "price_desc") {
    rows = [...rows].sort((a, b) => b.standard_rate - a.standard_rate);
  }

  const total = rows.length;
  const pageRows = rows.slice((page - 1) * pageSize, (page - 1) * pageSize + pageSize);
  const discounts = await getActiveDiscounts(pageRows.map((r) => r.item_code));

  return {
    products: pageRows.map((r) =>
      mapItemToProduct(
        {
          name: r.item_code,
          item_name: r.item_name,
          item_group: r.item_group,
          standard_rate: r.standard_rate,
          image: r.image,
          description: null,
        },
        erpBaseUrl,
        discounts.get(r.item_code),
      ),
    ),
    total,
  };
}

export const getProducts = createServerFn({ method: "GET" })
  .validator((input: ProductQuery) => input)
  .handler(async ({ data }): Promise<ProductPage> => {
    setResponseHeader("Cache-Control", CACHE_SHORT);

    if (!isErpnextConfigured()) {
      return { products: mockProducts, total: mockProducts.length };
    }

    const page = data.page ?? 1;
    const pageSize = data.pageSize ?? 12;
    const config = getErpnextConfig()!;

    if (data.warehouse) {
      return getProductsInStock(data, page, pageSize, config.url);
    }

    const filters: unknown[] = [...SALEABLE_ITEM_FILTERS];
    if (data.itemGroup) {
      // A leaf Sub Category has no descendants, so "descendants of" would
      // wrongly return nothing for it — only branches use that operator.
      filters.push(["item_group", data.itemGroupIsGroup ? "descendants of" : "=", data.itemGroup]);
    }
    const scopeNames = await scopeNamesFor(data.scope);
    if (scopeNames) {
      if (scopeNames.size === 0) return { products: [], total: 0 };
      filters.push(["item_group", "in", [...scopeNames]]);
    }

    const orderBy =
      data.sort === "price_asc"
        ? "standard_rate asc"
        : data.sort === "price_desc"
          ? "standard_rate desc"
          : "modified desc";

    const params: Record<string, string> = {
      fields: jsonFields([
        "name",
        "item_name",
        "item_group",
        "standard_rate",
        "image",
        "description",
      ]),
      filters: jsonFilters(filters),
      limit_start: String((page - 1) * pageSize),
      limit_page_length: String(pageSize),
      order_by: orderBy,
    };
    if (data.search) {
      params.or_filters = jsonFilters([
        ["item_name", "like", `%${data.search}%`],
        ["item_group", "like", `%${data.search}%`],
      ]);
    }

    const countParams: Record<string, string> = {
      doctype: "Item",
      filters: jsonFilters(filters),
      ...(params.or_filters ? { or_filters: params.or_filters } : {}),
    };

    // A scope expands to hundreds of Item Group names (FOOD alone is ~170),
    // which overflows ERPNext's URL limit as a GET query string. Scoped
    // requests send the same arguments as a POST body instead.
    const [listRes, countRes] = scopeNames
      ? await Promise.all([
          erpRequest<{ message: ErpItem[] }>("/api/method/frappe.client.get_list", {
            method: "POST",
            body: { doctype: "Item", ...params },
          }).then((res) => ({ data: res.message })),
          erpRequest<{ message: number }>("/api/method/frappe.client.get_count", {
            method: "POST",
            body: countParams,
          }),
        ])
      : await Promise.all([
          erpRequest<{ data: ErpItem[] }>("/api/resource/Item", { params }),
          erpRequest<{ message: number }>("/api/method/frappe.client.get_count", {
            params: countParams,
          }),
        ]);

    const discounts = await getActiveDiscounts(listRes.data.map((item) => item.name));

    return {
      products: listRes.data.map((item) => mapItemToProduct(item, config.url, discounts.get(item.name))),
      total: countRes.message,
    };
  });

export const getProductById = createServerFn({ method: "GET" })
  .validator((input: { id: string; warehouse?: string }) => input)
  .handler(async ({ data }): Promise<Product | null> => {
    setResponseHeader("Cache-Control", CACHE_SHORT);

    if (!isErpnextConfigured()) {
      return mockProducts.find((p) => p.id === data.id) ?? null;
    }
    const config = getErpnextConfig()!;
    try {
      const res = await erpRequest<{ data: ErpItem }>(
        `/api/resource/Item/${encodeURIComponent(data.id)}`,
        {
          params: {
            fields: jsonFields([
              "name",
              "item_name",
              "item_group",
              "standard_rate",
              "image",
              "description",
            ]),
          },
        },
      );
      const discounts = await getActiveDiscounts([res.data.name]);
      const product = mapItemToProduct(res.data, config.url, discounts.get(res.data.name));

      // With an outlet selected, flag a nearly-sold-out item. Best-effort:
      // a failed lookup just means no label, never a failed product page.
      if (data.warehouse) {
        const available = await getAvailableQuantities([res.data.name], data.warehouse).catch(() => null);
        const low = lowStockOf(available?.get(res.data.name));
        if (low !== undefined) return { ...product, lowStock: low };
      }
      return product;
    } catch {
      return null;
    }
  });

// Restricts an already-resolved product list to items that have stock
// (Bin.actual_qty > 0) at one outlet's warehouse. Used to make the promo
// listings respect the same global outlet filter as the catalog.
async function filterInStock<T extends { id: string }>(
  items: T[],
  warehouse: string | undefined,
): Promise<T[]> {
  if (!warehouse || items.length === 0) return items;
  const res = await erpRequest<{ data: { item_code: string }[] }>("/api/resource/Bin", {
    params: {
      fields: jsonFields(["item_code"]),
      filters: jsonFilters([
        ["item_code", "in", items.map((i) => i.id)],
        await warehouseFilter(warehouse),
        ["actual_qty", ">", 0],
      ]),
      limit_page_length: "0",
    },
  });
  const inStock = new Set(res.data.map((r) => r.item_code));
  return items.filter((i) => inStock.has(i.id));
}

// Batch version of checkItemStock, for the mobile app's own cart→checkout
// flow — checking one Bin query for the whole cart instead of one round
// trip per line item. Returns which of the given item codes have stock
// (actual_qty > 0) at that warehouse; anything not in the returned set is
// out of stock there.
export async function checkItemsInStock(itemCodes: string[], warehouse: string): Promise<Set<string>> {
  if (itemCodes.length === 0) return new Set();
  const res = await erpRequest<{ data: { item_code: string }[] }>("/api/resource/Bin", {
    params: {
      fields: jsonFields(["item_code"]),
      filters: jsonFilters([
        ["item_code", "in", itemCodes],
        await warehouseFilter(warehouse),
        ["actual_qty", ">", 0],
      ]),
      limit_page_length: "0",
    },
  });
  return new Set(res.data.map((r) => r.item_code));
}

// Total on-hand quantity per item at one outlet (a group warehouse counts
// every rack under it). Items with nothing in stock are simply absent.
export async function getAvailableQuantities(
  itemCodes: string[],
  warehouse: string,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (itemCodes.length === 0) return out;
  const res = await erpRequest<{ data: { item_code: string; actual_qty: number }[] }>("/api/resource/Bin", {
    params: {
      fields: jsonFields(["item_code", "actual_qty"]),
      filters: jsonFilters([
        ["item_code", "in", itemCodes],
        await warehouseFilter(warehouse),
        ["actual_qty", ">", 0],
      ]),
      limit_page_length: "0",
    },
  });
  for (const row of res.data) {
    out.set(row.item_code, (out.get(row.item_code) ?? 0) + row.actual_qty);
  }
  return out;
}

// Used by the cart when adding an item while an outlet is selected, to warn
// the shopper up front instead of them finding out only after checkout.
export const checkItemStock = createServerFn({ method: "GET" })
  .validator((input: { itemCode: string; warehouse: string }) => input)
  .handler(async ({ data }): Promise<boolean> => {
    // A real-time availability check used right before adding to cart —
    // must never be cached.
    setResponseHeader("Cache-Control", "no-store");

    if (!isErpnextConfigured()) return true;
    const res = await erpRequest<{ data: { name: string }[] }>("/api/resource/Bin", {
      params: {
        fields: jsonFields(["name"]),
        filters: jsonFilters([
          ["item_code", "=", data.itemCode],
          await warehouseFilter(data.warehouse),
          ["actual_qty", ">", 0],
        ]),
        limit_page_length: "1",
      },
    });
    return res.data.length > 0;
  });

export type PromoProduct = Product & { discountPercent: number; oldPrice: number };

type ErpPricingRule = {
  name: string;
  title: string;
  apply_on: "Item Code" | "Item Group" | "Transaction";
  rate_or_discount: "Rate" | "Discount Percentage" | "Discount Amount";
  discount_percentage: number;
  discount_amount: number;
  items?: { item_code: string }[];
  item_groups?: { item_group: string }[];
};

function discountFor(rule: ErpPricingRule, oldPrice: number) {
  const discountPercent =
    rule.rate_or_discount === "Discount Percentage"
      ? rule.discount_percentage
      : oldPrice > 0
        ? Math.round((rule.discount_amount / oldPrice) * 100)
        : 0;
  const price =
    rule.rate_or_discount === "Discount Amount"
      ? Math.max(0, oldPrice - rule.discount_amount)
      : Math.round((oldPrice * (100 - discountPercent)) / 100);
  return { discountPercent, price };
}

// ERPNext's Item doctype has no "on promo" flag here — active promos are
// modeled as Pricing Rule records (selling=1, disable=0, within date range).
// Only Item Code-scoped rules are expanded for now; Item Group-scoped rules
// would require paging through every item in the group, which isn't worth
// the request volume until confirmed there are real ones in use.
export const getPromoProducts = createServerFn({ method: "GET" })
  .validator((input: { warehouse?: string; scope?: string[] } | undefined) => input)
  .handler(async ({ data }): Promise<PromoProduct[]> => {
    setResponseHeader("Cache-Control", CACHE_SHORT);

    if (!isErpnextConfigured()) {
      return mockProducts.slice(0, 4).map((p, i) => {
        const discountPercent = [25, 20, 15, 30][i];
        return {
          ...p,
          discountPercent,
          oldPrice: p.price,
          price: Math.round((p.price * (100 - discountPercent)) / 100),
        };
      });
    }

    const config = getErpnextConfig()!;
    const today = erpToday();
    const warehouse = data?.warehouse;
    const scopeNames = await scopeNamesFor(data?.scope);
    const TARGET = 8;

    // Without a warehouse filter, the first 10 active rules are plenty (any
    // 8 items make an equally valid "deals" sample). With one, a fixed small
    // sample very often has zero overlap with one outlet's inventory — so
    // instead search progressively (in small batches, checking stock as we
    // go) and stop as soon as enough in-stock candidates are found.
    const rulesRes = await erpRequest<{ data: { name: string }[] }>("/api/resource/Pricing Rule", {
      params: {
        fields: jsonFields(["name"]),
        filters: jsonFilters([
          ["disable", "=", 0],
          ["selling", "=", 1],
          ["apply_on", "=", "Item Code"],
          ["valid_from", "<=", today],
          ["valid_upto", ">=", today],
        ]),
        // Filtering (by stock or scope) throws candidates away, so look further.
        limit_page_length: warehouse || scopeNames ? "80" : String(TARGET + 2),
      },
    });

    const BATCH = 15;
    const promoItemCodes = new Map<string, ErpPricingRule>();
    for (let i = 0; i < rulesRes.data.length && promoItemCodes.size < TARGET; i += BATCH) {
      const batchRules = await Promise.all(
        rulesRes.data
          .slice(i, i + BATCH)
          .map((r) =>
            erpRequest<{ data: ErpPricingRule }>(
              `/api/resource/Pricing Rule/${encodeURIComponent(r.name)}`,
              {},
            ),
          ),
      );

      const batchCodes: string[] = [];
      for (const { data: rule } of batchRules) {
        for (const line of rule.items ?? []) {
          if (!promoItemCodes.has(line.item_code)) {
            promoItemCodes.set(line.item_code, rule);
            batchCodes.push(line.item_code);
          }
        }
      }

      if (warehouse && batchCodes.length > 0) {
        const stockRes = await erpRequest<{ data: { item_code: string }[] }>("/api/resource/Bin", {
          params: {
            fields: jsonFields(["item_code"]),
            filters: jsonFilters([
              ["item_code", "in", batchCodes],
              await warehouseFilter(warehouse),
              ["actual_qty", ">", 0],
            ]),
            limit_page_length: "0",
          },
        });
        const inStock = new Set(stockRes.data.map((r) => r.item_code));
        for (const code of batchCodes) {
          if (!inStock.has(code)) promoItemCodes.delete(code);
        }
      }

      const remaining = batchCodes.filter((code) => promoItemCodes.has(code));
      if (scopeNames && remaining.length > 0) {
        const groupsRes = await erpRequest<{ data: { name: string; item_group: string }[] }>(
          "/api/resource/Item",
          {
            params: {
              fields: jsonFields(["name", "item_group"]),
              filters: jsonFilters([["name", "in", remaining]]),
              limit_page_length: "0",
            },
          },
        );
        const allowed = new Set(
          groupsRes.data.filter((i) => inScope(i.item_group, scopeNames)).map((i) => i.name),
        );
        for (const code of remaining) {
          if (!allowed.has(code)) promoItemCodes.delete(code);
        }
      }
    }

    const itemCodes = [...promoItemCodes.keys()].slice(0, TARGET);
    if (itemCodes.length === 0) return [];

    const itemsRes = await erpRequest<{ data: ErpItem[] }>("/api/resource/Item", {
      params: {
        fields: jsonFields([
          "name",
          "item_name",
          "item_group",
          "standard_rate",
          "image",
          "description",
        ]),
        filters: jsonFilters([["name", "in", itemCodes]]),
        limit_page_length: "0",
      },
    });

    return itemsRes.data.map((item) => {
      const rule = promoItemCodes.get(item.name)!;
      const oldPrice = item.standard_rate ?? 0;
      const { discountPercent, price } = discountFor(rule, oldPrice);
      return { ...mapItemToProduct(item, config.url), oldPrice, price, discountPercent };
    });
  });

export type PromoRuleProducts = {
  rule: { id: string; title: string };
  products: PromoProduct[];
};

// Resolves the exact items covered by one specific Pricing Rule (the one
// behind a clicked promo banner), instead of the aggregated top-N deals used
// on the homepage/promo grid.
export const getPromoRuleProducts = createServerFn({ method: "GET" })
  .validator((input: { ruleId: string; warehouse?: string; scope?: string[] }) => input)
  .handler(async ({ data }): Promise<PromoRuleProducts | null> => {
    setResponseHeader("Cache-Control", CACHE_SHORT);

    if (!isErpnextConfigured()) return null;

    const config = getErpnextConfig()!;
    let rule: ErpPricingRule;
    try {
      const ruleRes = await erpRequest<{ data: ErpPricingRule }>(
        `/api/resource/Pricing Rule/${encodeURIComponent(data.ruleId)}`,
        {},
      );
      rule = ruleRes.data;
    } catch {
      return null;
    }

    let itemCodes: string[] = [];
    if (rule.apply_on === "Item Code") {
      itemCodes = (rule.items ?? []).map((i) => i.item_code);
    } else if (rule.apply_on === "Item Group") {
      const groups = (rule.item_groups ?? []).map((g) => g.item_group);
      if (groups.length > 0) {
        const groupItemsRes = await erpRequest<{ data: { name: string }[] }>("/api/resource/Item", {
          params: {
            fields: jsonFields(["name"]),
            filters: jsonFilters([
              ["item_group", "in", groups],
              ["disabled", "=", 0],
              ["is_sales_item", "=", 1],
            ]),
            limit_page_length: "50",
          },
        });
        itemCodes = groupItemsRes.data.map((i) => i.name);
      }
    }

    if (itemCodes.length === 0) {
      return { rule: { id: rule.name, title: rule.title }, products: [] };
    }

    const itemsRes = await erpRequest<{ data: ErpItem[] }>("/api/resource/Item", {
      params: {
        fields: jsonFields([
          "name",
          "item_name",
          "item_group",
          "standard_rate",
          "image",
          "description",
        ]),
        filters: jsonFilters([["name", "in", itemCodes]]),
        limit_page_length: "0",
      },
    });

    const products = itemsRes.data.map((item) => {
      const oldPrice = item.standard_rate ?? 0;
      const { discountPercent, price } = discountFor(rule, oldPrice);
      return { ...mapItemToProduct(item, config.url), oldPrice, price, discountPercent };
    });

    const scopeNames = await scopeNamesFor(data.scope);
    return {
      rule: { id: rule.name, title: rule.title },
      products: await filterInStock(
        products.filter((p) => inScope(p.category, scopeNames)),
        data.warehouse,
      ),
    };
  });

export type PromoBanner = {
  id: string;
  title: string;
  image: string;
};

// A banner is a Pricing Rule with an image attached via its
// "custom_banner_promo" field. Rules without that field set are not
// fabricated into a banner — the whole section is omitted when none qualify.
const BANNERS_SHOWN = 6;

// With a scope, a banner is kept only if its promo covers something inside
// it: an item (Item Code rules) or a group (Item Group rules) in scope.
// Transaction-wide rules apply to everything, so they always stay.
async function bannersInScope<T extends { id: string }>(
  banners: T[],
  scopeNames: Set<string>,
): Promise<T[]> {
  const rules = await Promise.all(
    banners.map((b) =>
      erpRequest<{ data: ErpPricingRule }>(`/api/resource/Pricing Rule/${encodeURIComponent(b.id)}`, {})
        .then((r) => r.data)
        .catch(() => null),
    ),
  );
  const codes = [...new Set(rules.flatMap((r) => (r?.apply_on === "Item Code" ? (r.items ?? []) : [])).map((i) => i.item_code))];
  const groupOf = new Map<string, string>();
  if (codes.length > 0) {
    const res = await erpRequest<{ data: { name: string; item_group: string }[] }>("/api/resource/Item", {
      params: {
        fields: jsonFields(["name", "item_group"]),
        filters: jsonFilters([["name", "in", codes]]),
        limit_page_length: "0",
      },
    });
    for (const i of res.data) groupOf.set(i.name, i.item_group);
  }
  return banners.filter((_, idx) => {
    const rule = rules[idx];
    if (!rule) return false;
    if (rule.apply_on === "Transaction") return true;
    if (rule.apply_on === "Item Group") {
      return (rule.item_groups ?? []).some((g) => scopeNames.has(g.item_group));
    }
    return (rule.items ?? []).some((i) => inScope(groupOf.get(i.item_code), scopeNames));
  });
}

export const getPromoBanners = createServerFn({ method: "GET" })
  .validator((input: { scope?: string[] } | undefined) => input)
  .handler(async ({ data }): Promise<PromoBanner[]> => {
    setResponseHeader("Cache-Control", CACHE_MEDIUM);

    if (!isErpnextConfigured()) return [];

    const scopeNames = await scopeNamesFor(data?.scope);

    const config = getErpnextConfig()!;
    const today = erpToday();
    const res = await erpRequest<{
      data: { name: string; title: string; custom_banner_promo: string }[];
    }>("/api/resource/Pricing Rule", {
      params: {
        fields: jsonFields(["name", "title", "custom_banner_promo"]),
        filters: jsonFilters([
          ["disable", "=", 0],
          ["selling", "=", 1],
          ["valid_from", "<=", today],
          ["valid_upto", ">=", today],
          ["custom_banner_promo", "is", "set"],
        ]),
        // Scoping drops some, so fetch a few more to still fill the slots.
        limit_page_length: scopeNames ? "20" : String(BANNERS_SHOWN),
      },
    });

    const banners = res.data.map((r) => ({
      id: r.name,
      title: r.title,
      image: `${config.url}${r.custom_banner_promo}`,
    }));
    if (!scopeNames) return banners;
    return (await bannersInScope(banners, scopeNames)).slice(0, BANNERS_SHOWN);
  });

const ROOT_ITEM_GROUP = "All Item Groups";

// One function for all three cascading levels: called with no `parent` (or
// the root) it returns Departments, called with a Department name it returns
// Categories, called with a Category name it returns Sub Categories.
export const getItemGroupChildren = createServerFn({ method: "GET" })
  .validator((input: { parent?: string } | undefined) => input)
  .handler(async ({ data }): Promise<ItemGroup[]> => {
    setResponseHeader("Cache-Control", CACHE_MEDIUM);

    if (!isErpnextConfigured()) {
      return data?.parent ? [] : mockItemGroups;
    }

    const parent = data?.parent || ROOT_ITEM_GROUP;
    const res = await erpRequest<{
      data: {
        name: string;
        item_group_name: string;
        parent_item_group: string | null;
        is_group: number;
      }[];
    }>("/api/resource/Item Group", {
      params: {
        fields: jsonFields(["name", "item_group_name", "parent_item_group", "is_group"]),
        filters: jsonFilters([["parent_item_group", "=", parent]]),
        limit_page_length: "0",
        order_by: "item_group_name asc",
      },
    });

    return res.data.map((g) => ({
      name: g.name,
      label: g.item_group_name || g.name,
      parent: g.parent_item_group,
      isGroup: Boolean(g.is_group),
    }));
  });
