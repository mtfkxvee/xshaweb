import { beforeEach, describe, expect, it, vi } from "vitest";

// products.ts registers server functions at import time; these stand-ins
// let the module load in plain Node without any real framework or network.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const chain: Record<string, unknown> = {};
    chain.validator = () => chain;
    chain.handler = () => () => undefined;
    return chain;
  },
}));
vi.mock("@tanstack/react-start/server", () => ({
  getCookie: () => undefined,
  setResponseHeader: () => undefined,
}));

// vi.mock factories are hoisted above everything else, so the fake they
// hand out has to be created with vi.hoisted too.
const { erpRequest } = vi.hoisted(() => {
  // A tiny Item Group tree: FOOD > (SNACK, BEVERAGE), FASHION > (SHIRT).
  const TREE: Record<string, string[]> = {
    FOOD: ["FOOD", "SNACK", "BEVERAGE"],
    NONFOOD: ["NONFOOD", "DETERGENT"],
    FASHION: ["FASHION", "SHIRT"],
  };
  return {
    erpRequest: vi.fn(async (_path: string, opts?: { params?: Record<string, string> }) => {
      const filters = JSON.parse(opts?.params?.filters ?? "[]") as [string, string, string][];
      const root = filters[0]?.[2];
      return { data: (TREE[root] ?? []).map((name) => ({ name })) };
    }),
  };
});
vi.mock("../src/lib/erpnext/client", () => ({
  ErpnextError: class extends Error {},
  erpRequest,
  erpToday: () => "2026-12-16",
  jsonFields: (f: string[]) => JSON.stringify(f),
  jsonFilters: (f: unknown[]) => JSON.stringify(f),
}));
vi.mock("../src/lib/erpnext/config", () => ({
  isErpnextConfigured: () => true,
  getErpnextConfig: () => ({ url: "https://erp.test", apiKey: "k", apiSecret: "s" }),
}));

import { inScope, parseScope, resolveScopeGroupNames } from "../src/lib/erpnext/products";

describe("parseScope", () => {
  it("splits, trims and de-duplicates", () => {
    expect(parseScope("FOOD, NONFOOD,FRESH,FOOD")).toEqual(["FOOD", "NONFOOD", "FRESH"]);
  });

  it("treats a missing or empty value as no scope", () => {
    expect(parseScope(null)).toBeUndefined();
    expect(parseScope(undefined)).toBeUndefined();
    expect(parseScope("")).toBeUndefined();
    expect(parseScope(" , ,")).toBeUndefined();
  });

  it("caps the number of roots", () => {
    const many = Array.from({ length: 50 }, (_, i) => `G${i}`).join(",");
    expect(parseScope(many)).toHaveLength(20);
  });
});

describe("resolveScopeGroupNames", () => {
  beforeEach(() => erpRequest.mockClear());

  it("includes each root and everything under it", async () => {
    const names = await resolveScopeGroupNames(["FOOD", "NONFOOD"]);
    expect([...names].sort()).toEqual(["BEVERAGE", "DETERGENT", "FOOD", "NONFOOD", "SNACK"]);
    expect(names.has("SHIRT")).toBe(false);
  });

  it("asks ERPNext for the tree inclusively, once per root, then caches", async () => {
    await resolveScopeGroupNames(["FASHION"]);
    await resolveScopeGroupNames(["FASHION"]);
    expect(erpRequest).toHaveBeenCalledTimes(1);
    const filters = JSON.parse(erpRequest.mock.calls[0][1]!.params!.filters);
    expect(filters).toEqual([["name", "descendants of (inclusive)", "FASHION"]]);
  });
});

describe("inScope", () => {
  const names = new Set(["FOOD", "SNACK"]);

  it("keeps groups inside the scope and drops the rest", () => {
    expect(inScope("SNACK", names)).toBe(true);
    expect(inScope("SHIRT", names)).toBe(false);
  });

  it("drops items with no group when scoped", () => {
    expect(inScope(undefined, names)).toBe(false);
    expect(inScope("", names)).toBe(false);
  });

  it("keeps everything when there is no scope", () => {
    expect(inScope("SHIRT", null)).toBe(true);
    expect(inScope(undefined, null)).toBe(true);
  });
});
