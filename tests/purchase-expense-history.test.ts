import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("purchase expense history uses clear expense wording and exposes saved receipts", () => {
  const button = read("src/components/PurchaseExpenseButton.tsx");
  const action = read("src/app/actions.ts");
  const history = read("src/app/activity/page.tsx");

  assert.ok(button.includes("Add expense"));
  assert.ok(button.includes('aria-label="Add expense"'), "the compact button remains accessible");
  assert.ok(button.includes("Record an expense"), "the modal title remains clear about the action");
  assert.ok(action.includes("note: `Expense: ${note}`"));
  assert.ok(history.includes("Every transaction across all your accounts and assets."));
  assert.equal((history.match(/View receipt/g) ?? []).length, 2, "receipts are reachable on desktop and mobile history");
  assert.ok(history.includes("{tx.note}"), "the expense description appears in activity history");
});
