"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { recordPurchaseExpense, type ActionState } from "@/app/actions";
import { Modal, SubmitButton } from "./ui";

type CashAccount = { id: number; name: string; quantity: number };

function localToday() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export default function PurchaseExpenseButton({ cashAccounts }: { cashAccounts: CashAccount[] }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState<ActionState, FormData>(recordPurchaseExpense, {});
  const router = useRouter();

  useEffect(() => {
    if (state.ok) router.refresh();
  }, [state.ok, state.ts, router]);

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
      <Modal open={open} onClose={() => setOpen(false)} title="Record an expense">
        {cashAccounts.length === 0 ? (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">Add a cash account before recording a purchase expense.</p>
            <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Close</button>
          </div>
        ) : (
          <form action={action} className="space-y-4">
            <label className="block">
              <span className="label">Paid from</span>
              <select name="cashAccountId" className="input" required defaultValue={cashAccounts[0]?.id}>
                {cashAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
              </select>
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
            <label className="block">
              <span className="label">Receipt (optional)</span>
              <input name="receipt" type="file" accept="image/jpeg,image/png,image/webp" className="input" />
              <span className="mt-1 block text-xs text-slate-500">JPEG, PNG, or WebP · up to 700 KB</span>
            </label>
            {state.error && <p role="alert" className="text-sm text-rose-600">{state.error}</p>}
            {state.ok && <p role="status" className="text-sm text-emerald-700">{state.message} You can close this window.</p>}
            <p className="text-xs text-slate-500">This records a cash withdrawal, lowers your cash balance and portfolio total, and keeps the receipt with the transaction.</p>
            <div className="flex justify-end gap-2">
              {state.ok ? (
                <button type="button" className="btn-primary" onClick={() => setOpen(false)}>Done</button>
              ) : (
                <>
                  <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
                  <SubmitButton>Save expense</SubmitButton>
                </>
              )}
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
