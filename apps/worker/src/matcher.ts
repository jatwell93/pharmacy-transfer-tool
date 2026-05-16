// FILE: apps/worker/src/matcher.ts
// This file defines the TypeScript types and pure matching function for the
// dead-stock transfer algorithm. See ALGORITHM-SPEC.md for the authoritative
// algorithm reference including worked examples and Django behavior comparisons.

// --- Type Definitions ---

export interface DeadStockItem {
  sku: string;
  soh: number;
  description: string;
  cost: number;
  isRanged: boolean;   // NEW — from dead_stock.is_ranged
  department: string;  // NEW — from dead_stock.department; "" when column absent (D-02)
}

export interface RouItem {
  sku: string;
  store: string;
  rou: number;
  isRanged: boolean;
  soh?: number; // optional, defaults to 0 when absent — needed for months-cover cap (D-07)
}

export interface MatchOptions {
  originStore: string;
  monthsCoverTarget: number;
}

export interface DestinationMatch {
  store: string;
  rou: number;
  isRanged: boolean;
  sellThrough: number;   // originSOH / destROU in months
  monthsCover: number;   // the monthsCoverTarget value used
  qtyToTransfer: number; // capped transfer quantity
  destSoh: number;       // destination store's existing SOH used in cap calc
}

export interface MatchResult {
  sku: string;
  description: string;
  soh: number;              // origin store's dead stock SOH
  cost: number;             // origin store's item cost
  sourceStore: string;      // origin store name
  isRanged: boolean;        // NEW — from DeadStockItem (dead stock source item)
  department: string;       // NEW — from DeadStockItem; "" when column absent
  bestMatch: DestinationMatch;
  allMatches: DestinationMatch[];
}

export interface DataQualityWarning {
  sku: string;
  field: "rou" | "soh" | "cost";
  reason: string;
}

export interface MatchTransfersResult {
  results: MatchResult[];
  warnings: DataQualityWarning[];
  unmatched: DeadStockItem[];  // items with no valid destination match (sourceStore added by match.ts per D-03)
}

// UnmatchedItem = DeadStockItem + sourceStore (D-01, D-03)
// sourceStore is NOT added here — matchTransfers is pure and does not know the caller's store name.
// match.ts adds sourceStore during aggregation.
export type UnmatchedItem = DeadStockItem & { sourceStore: string };

// --- Internal Constants ---

// Sell-through limit: hardcoded per CONTEXT.md specifics — v2 will make configurable.
// A destination store must have ROU >= originSOH / 12 to be a valid transfer target.
const SELL_THROUGH_LIMIT_MONTHS = 12;

// All string values that mean "is ranged = true" (D-10, MATCH-06).
// Fixes Django bug: Django only accepts "checked"; FRED exports may use any of these variants.
const RANGED_TRUTHY_VALUES = new Set(["checked", "yes", "true", "1", "y"]);

// --- Exported Utilities ---

/**
 * Parses a raw FRED export "Ranged" column value into a boolean.
 *
 * Accepts (case-insensitive, after trim): "checked", "yes", "true", "1", "y"
 * All other values return false.
 *
 * Called at upload/parse time (Phase 3), not inside matchTransfers.
 * matchTransfers receives isRanged: boolean on RouItem directly.
 *
 * Fixes Django bug: `str(row['Ranged']).strip().lower() == 'checked'`
 * which only accepts "checked" and silently treats "yes", "true", "1", "y" as false.
 */
export function parseIsRanged(raw: unknown): boolean {
  return RANGED_TRUTHY_VALUES.has(String(raw).trim().toLowerCase());
}

// --- Core Matching Function ---

/**
 * Finds dead-stock transfer matches across stores.
 *
 * Pure computation — no I/O, no external dependencies.
 * Accepts already-parsed in-memory arrays.
 *
 * See ALGORITHM-SPEC.md for full specification including worked examples,
 * Django behavior comparisons, and bug documentation.
 *
 * Algorithm stages:
 * 1. Filter deadStock (skip null/NaN soh, skip soh <= 0; emit warnings)
 * 2. Filter rouData (skip originStore, skip rou <= 0; emit warnings for NaN rou)
 * 3. Index rouData by SKU for O(1) lookup
 * 4. For each dead-stock item, find destination stores with matching SKU
 * 5. Apply sell-through filter: destROU >= originSOH / 12
 * 6. Apply months-cover cap: exclude stores where maxTransferQty === 0
 * 7. Compute sellThrough = originSOH / destROU
 * 8. Sort: ranged-first, then ROU-descending
 * 9. Return { results, warnings }
 */
export function matchTransfers(
  deadStock: DeadStockItem[],
  rouData: RouItem[],
  opts: MatchOptions,
): MatchTransfersResult {
  const warnings: DataQualityWarning[] = [];
  const results: MatchResult[] = [];
  const unmatched: DeadStockItem[] = [];

  // Step 1: Validate and filter dead stock items
  const validDeadStock: DeadStockItem[] = [];
  for (const item of deadStock) {
    if (!item.sku || item.sku.trim() === "") continue;

    if (Number.isNaN(item.soh) || item.soh <= 0) {
      if (Number.isNaN(item.soh)) {
        warnings.push({ sku: item.sku, field: "soh", reason: "soh is missing or non-numeric" });
      }
      continue;
    }

    let cost = item.cost;
    if (Number.isNaN(cost)) {
      warnings.push({ sku: item.sku, field: "cost", reason: "cost is missing or non-numeric" });
      cost = 0;
    }

    validDeadStock.push({ ...item, cost });
  }

  // Step 2: Filter rouData — exclude origin store (case-insensitive) and invalid rou
  const originLower = opts.originStore.toLowerCase();
  const validRouData: RouItem[] = [];
  for (const rouItem of rouData) {
    if (rouItem.store.toLowerCase() === originLower) continue;

    if (Number.isNaN(rouItem.rou) || rouItem.rou <= 0) {
      if (Number.isNaN(rouItem.rou)) {
        warnings.push({ sku: rouItem.sku, field: "rou", reason: "rou is missing or non-numeric" });
      }
      continue;
    }

    validRouData.push(rouItem);
  }

  // Step 3: Build SKU index (case-insensitive) — O(1) lookup per dead-stock item
  const skuIndex = new Map<string, RouItem[]>();
  for (const rouItem of validRouData) {
    const key = rouItem.sku.toLowerCase();
    const existing = skuIndex.get(key);
    if (existing) {
      existing.push(rouItem);
    } else {
      skuIndex.set(key, [rouItem]);
    }
  }

  // Step 4: Match each valid dead stock item against destination stores
  for (const item of validDeadStock) {
    const potentialMatches = skuIndex.get(item.sku.toLowerCase());
    if (!potentialMatches || potentialMatches.length === 0) {
      unmatched.push(item);  // no destination store stocks this SKU — capture as unmatched (D-02)
      continue;
    }

    const minRequiredRou = item.soh / SELL_THROUGH_LIMIT_MONTHS;

    const destinationMatches: DestinationMatch[] = [];

    for (const dest of potentialMatches) {
      // Sell-through filter (Section 1): destROU >= originSOH / 12
      if (dest.rou < minRequiredRou) continue;

      // Months-cover cap (Section 2): exclude if destination already at/over cap
      const destSoh = dest.soh ?? 0;
      const maxTransferQty = Math.max(0, opts.monthsCoverTarget * dest.rou - destSoh);

      const qtyToTransfer = Math.min(item.soh, maxTransferQty);
      // NP-1: float-safe guard — JS float arithmetic (e.g. 3 * 0.3 = 0.8999...)
      // can produce near-zero maxTransferQty that passes === 0 but rounds to 0.0 on display.
      // Exclude any destination whose effective transfer qty would show as 0.0 (toFixed(1)).
      if (qtyToTransfer < 0.05) continue;
      const sellThrough = item.soh / dest.rou;

      destinationMatches.push({
        store: dest.store,
        rou: dest.rou,
        isRanged: dest.isRanged,
        sellThrough,
        monthsCover: opts.monthsCoverTarget,
        qtyToTransfer,
        destSoh,
      });
    }

    if (destinationMatches.length === 0) {
      unmatched.push(item);  // validDeadStock items only — skipped-before-loop items excluded (D-04)
      continue;
    }

    // Sort: ranged-first, then ROU descending; tiebreaker store name (Section 3)
    destinationMatches.sort((a, b) => {
      if (a.isRanged !== b.isRanged) return a.isRanged ? -1 : 1;
      if (b.rou !== a.rou) return b.rou - a.rou;
      return a.store.localeCompare(b.store);
    });

    results.push({
      sku: item.sku,
      description: item.description,
      soh: item.soh,
      cost: item.cost,
      sourceStore: opts.originStore,
      isRanged: item.isRanged,      // NEW — propagate from DeadStockItem
      department: item.department,  // NEW — propagate from DeadStockItem
      bestMatch: destinationMatches[0],
      allMatches: destinationMatches,
    });
  }

  return { results, warnings, unmatched };
}
