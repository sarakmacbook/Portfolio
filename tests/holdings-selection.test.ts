import assert from "node:assert/strict";
import { test } from "node:test";
import { holdingsInSelectionRange, parseSelectionRange } from "../src/lib/holdings-selection";

test("selection ranges are inclusive, with a blank unlimited maximum", () => {
  const rows = [{ value: 0 }, { value: 0.5 }, { value: 1 }, { value: 2 }, { value: NaN }];
  assert.deepEqual(holdingsInSelectionRange(rows, parseSelectionRange("0", "1")), rows.slice(0, 3));
  assert.deepEqual(holdingsInSelectionRange(rows, parseSelectionRange("1", "")), rows.slice(2, 4));
  assert.deepEqual(holdingsInSelectionRange(rows, parseSelectionRange("", "")), rows.slice(0, 4));
});

test("invalid or reversed bounds do not match any holdings", () => {
  for (const [min, max] of [["-1", ""], ["2", "1"], ["oops", ""], ["0", "Infinity"], ["0", "-1"]]) {
    assert.equal(parseSelectionRange(min, max), null);
    assert.deepEqual(holdingsInSelectionRange([{ value: 1 }], parseSelectionRange(min, max)), []);
  }
});

test("deleting assets reconciles staged layout without removing child folders", async () => {
  const { removeAssetsFromLayout } = await import("../src/lib/holdings-selection");
  const folder = { id: "folder-a", name: "Nested", color: "#6366f1", icon: "auto" as const, glyph: "", collapsed: false, parentAssetId: 1 };
  const before = { assetOrder: [1, 2], sections: ["$asset:1", "folder-a", "$asset:2"], folders: [folder], assignments: { 1: "folder-a", 2: "folder-a" } };
  const after = removeAssetsFromLayout(before, [1]);
  assert.deepEqual(after.assetOrder, [2]);
  assert.deepEqual(after.sections, ["folder-a", "$asset:2"]);
  assert.deepEqual(after.assignments, { 2: "folder-a" });
  assert.equal(after.folders[0].parentAssetId, undefined);
  assert.equal(before.folders[0].parentAssetId, 1);
});

test("asset selection is available only while arranging", async () => {
  const { readFileSync } = await import("node:fs");
  const table = readFileSync("src/components/HoldingsTable.tsx", "utf8");
  const layout = readFileSync("src/components/DashboardLayout.tsx", "utf8");
  assert.ok(table.includes("const selectionActive = selecting && arranging"));
  assert.ok(table.includes('{arranging && <div className="flex flex-wrap items-center gap-2 px-4 pt-3">'));
  assert.ok(table.includes("arrange?.onAssetsRemoved(ids)"));
  assert.ok(layout.includes("⇅ Arrange\n"));
});
