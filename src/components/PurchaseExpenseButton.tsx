"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { recordPurchaseExpense, type ActionState } from "@/app/actions";
import { fmtDate, money } from "@/lib/format";
import { Modal, SubmitButton } from "./ui";

type CashAccount = { id: number; name: string; quantity: number };
type ExpenseHistoryItem = {
  id: number;
  amount: number;
  description: string;
  date: string;
  paidFrom: string;
  affectsPortfolio: boolean;
};

function localToday() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export default function PurchaseExpenseButton({
  cashAccounts,
  recentExpenses,
}: {
  cashAccounts: CashAccount[];
  recentExpenses: ExpenseHistoryItem[];
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="btn-ghost min-h-11 whitespace-nowrap px-3"
        onClick={() => setOpen(true)}
        aria-label="Add expense"
      >
        <span
          aria-hidden="true"
          className="grid h-6 w-6 place-items-center rounded-lg bg-rose-50 text-base font-bold leading-none text-rose-600"
        >
          −
        </span>
        <span>Add expense</span>
      </button>
      {open && (
        <ExpenseDialog
          cashAccounts={cashAccounts}
          recentExpenses={recentExpenses}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function ExpenseDialog({
  cashAccounts,
  recentExpenses,
  onClose,
}: {
  cashAccounts: CashAccount[];
  recentExpenses: ExpenseHistoryItem[];
  onClose: () => void;
}) {
  const [state, action] = useActionState<ActionState, FormData>(recordPurchaseExpense, {});
  const router = useRouter();

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [state.ok, state.ts, router]);

  return (
    <Modal open onClose={onClose} title="Record an expense">
      <div className="space-y-5">
        <form action={action} className="space-y-4">
          <label className="block">
            <span className="label">Paid from</span>
            <select name="paidFrom" className="input" required defaultValue="other">
              <option value="other">Other (outside portfolio)</option>
              {cashAccounts.map((account) => (
                <option key={account.id} value={account.id}>{account.name}</option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-slate-500">
              Other records the expense without changing your portfolio balance.
            </span>
          </label>
          <label className="block">
            <span className="label">Amount</span>
            <input name="amount" type="number" min="0.01" step="0.01" className="input" placeholder="0.00" required />
          </label>
          <label className="block">
            <span className="label">What was the expense for?</span>
            <input name="note" className="input" maxLength={200} placeholder="Description" required />
          </label>
          <label className="block">
            <span className="label">Date</span>
            <input name="date" type="date" className="input" defaultValue={localToday()} required />
          </label>
          {state.error && <p role="alert" className="text-sm text-rose-600">{state.error}</p>}
          {state.ok && <p role="status" className="text-sm text-emerald-700">{state.message} You can close this window.</p>}
          <div className="flex justify-end gap-2">
            {state.ok ? (
              <button type="button" className="btn-primary" onClick={onClose}>Done</button>
            ) : (
              <>
                <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
                <SubmitButton>Save expense</SubmitButton>
              </>
            )}
          </div>
        </form>

        <section aria-labelledby="expense-history-title" className="border-t border-slate-100 pt-4">
          <h3 id="expense-history-title" className="text-sm font-semibold text-slate-900">Recent expenses</h3>
          {recentExpenses.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">Your expense history will appear here.</p>
          ) : (
            <ul className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto">
              {recentExpenses.map((expense) => (
                <li key={expense.id} className="flex items-start justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-800">{expense.description}</span>
                    <span className="mt-0.5 block text-xs text-slate-500">
                      {fmtDate(expense.date)} · Paid from {expense.paidFrom}
                      {!expense.affectsPortfolio && " · not in portfolio"}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{money(expense.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Modal>
  );
}
