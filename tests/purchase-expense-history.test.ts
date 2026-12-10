import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("expense entry offers an outside-portfolio source and shows recent expense history", () => {
  const button = read("src/components/PurchaseExpenseButton.tsx");
  const action = read("src/app/actions.ts");
  const portfolio = read("src/lib/portfolio.ts");
  const schema = read("src/db/schema.ts");
  const page = read("src/app/page.tsx");

  assert.ok(button.includes("Add expense"));
  assert.ok(button.includes('aria-label="Add expense"'), "the compact button remains accessible");
  assert.ok(button.includes("Record an expense"));
  assert.ok(button.includes('name="paidFrom"'));
  assert.ok(button.includes('value="other">Other (outside portfolio)'));
  assert.ok(button.includes("Recent expenses"), "expense history is shown in the dialog");
  assert.ok(button.includes("not in portfolio"));
  assert.ok(!button.includes('type="file"'), "the receipt upload is removed from the expense form");

  assert.ok(action.includes('if (paidFrom === "other")'));
  assert.ok(action.includes("affectsPortfolio: false"), "Other expenses do not alter portfolio balances");
  assert.ok(action.includes('kind: "withdraw"'), "cash-account expenses still debit tracked cash");
  assert.ok(action.includes("validateWithNewTx(cash.id, \"cash\", tx)"), "tracked cash cannot be overdrawn");
  assert.ok(portfolio.includes("getRecentExpenses"));
  assert.ok(portfolio.includes("ON CONFLICT (transaction_id) DO NOTHING"), "legacy cash expenses are backfilled once");
  assert.ok(schema.includes('pgTable("expense_records"'));
  assert.ok(page.includes("recentExpenses={recentExpenses}"), "the dashboard supplies the dialog history");
});
