import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { S } from '../strings';
import type { BudgetAccount } from '../lib/budget';
import { deleteAccount, saveAccount } from '../lib/budgetStore';
import { balanceAfter } from '../lib/household';
import { parsePesoInput } from '../lib/money';
import { formatPeso } from '../lib/money';

const T = S.budget;

export const peso = (c: number) => formatPeso(c).replace(/\.00$/, '');
export const pesoInput = (c: number) => formatPeso(c).replace('₱', '');

/** "How did you pay?" Undefined: not chosen yet. Null: deduct nothing. */
export function PayFrom({ accounts, value, onChange, amount, was }: { accounts: BudgetAccount[]; value: number | null | undefined; onChange: (v: number | null) => void; amount: number | null; was?: { id: number; centavos: number } }) {
  const [adding, setAdding] = useState(false);
  // When editing, the old amount counts as back in its account before the new one is taken.
  const usable = accounts.map((a) => (was && was.id === a.id ? { ...a, balanceCentavos: balanceAfter(a, -was.centavos) } : a));
  const chosen = usable.find((a) => a.id === value);
  const after = chosen && amount ? balanceAfter(chosen, amount) : null;
  return (
    <>
      <p className="label">{T.plan.how}</p>
      <div className="payfrom" role="radiogroup" aria-label={T.plan.how}>
        {usable.map((a) => (
          <button key={a.id} role="radio" aria-checked={value === a.id} className={value === a.id ? 'on' : ''} onClick={() => onChange(a.id!)}>
            <span>{a.name}</span>
            <span>{a.kind === 'card' ? T.plan.owed(peso(a.balanceCentavos)) : peso(a.balanceCentavos)}</span>
          </button>
        ))}
        <button role="radio" aria-checked={value === null} className={value === null ? 'on' : ''} onClick={() => onChange(null)}>
          <span>{T.plan.noDeduct}</span>
        </button>
      </div>
      {chosen && after != null && (
        <p className={`payfrom-preview ${after < 0 ? 'short' : ''}`} role="status">
          {after < 0 ? T.plan.notEnough(chosen.name, peso(chosen.balanceCentavos)) : chosen.kind === 'card' ? T.plan.cardAfter(chosen.name, peso(chosen.balanceCentavos), peso(after)) : T.plan.after(chosen.name, peso(chosen.balanceCentavos), peso(after))}
        </p>
      )}
      <button className="link" onClick={() => setAdding(true)}>{T.plan.addAccount}</button>
      {adding && createPortal(<AccountSheet onClose={() => setAdding(false)} />, document.body)}
    </>
  );
}

/** Chosen, and with enough in it. */
export function canPay(accounts: BudgetAccount[], from: number | null | undefined, amount: number | null, was?: { id: number; centavos: number }) {
  if (from === undefined) return !accounts.length;
  const a = accounts.find((x) => x.id === from);
  if (!a || a.kind === 'card' || !amount) return true;
  return balanceAfter(a, amount - (was && was.id === a.id ? was.centavos : 0)) >= 0;
}

export function AccountSheet({ account, onClose }: { account?: BudgetAccount; onClose: () => void }) {
  const [kind, setKind] = useState<BudgetAccount['kind']>(account?.kind ?? 'bank');
  const [name, setName] = useState(account?.name ?? '');
  const [amount, setAmount] = useState(account ? pesoInput(account.balanceCentavos) : '');
  const [accountName, setAccountName] = useState(account?.accountName ?? '');
  const [accountNo, setAccountNo] = useState(account?.accountNo ?? '');
  const [notes, setNotes] = useState(account?.notes ?? '');
  const centavos = parsePesoInput(amount);
  // A card keeps only its last 4 digits.
  const number = kind === 'card' ? accountNo.replace(/\D/g, '').slice(-4) : accountNo.trim();
  return (
    <SheetFrame
      title={account ? T.plan.editAccount : T.plan.newAccount}
      onClose={onClose}
      canSave={!!name.trim() && centavos != null}
      onSave={() => saveAccount({ kind, name, balanceCentavos: centavos!, accountName: accountName.trim(), accountNo: kind === 'cash' ? '' : number, notes: notes.trim() }, account?.id)}
      onDelete={account ? () => deleteAccount(account.id!) : undefined}
    >
      <div className="chips" role="radiogroup" aria-label={T.plan.type}>
        {(['cash', 'bank', 'ewallet', 'card'] as const).map((k) => (
          <button key={k} role="radio" aria-checked={kind === k} className={`chip ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>
            {T.plan.kinds[k]}
          </button>
        ))}
      </div>
      <div className="chips plan-names">
        {T.plan.names[kind].map((n) => (
          <button key={n} className={`chip ${name === n ? 'on' : ''}`} onClick={() => setName(n)}>{n}</button>
        ))}
      </div>
      <TextField label={T.sheet.name} value={name} onChange={setName} />
      <MoneyField label={kind === 'card' ? T.plan.cardBalance : T.plan.balance} value={amount} onChange={setAmount} />
      {kind !== 'cash' && (
        <>
          <TextField label={S.book.accountName} value={accountName} onChange={setAccountName} />
          <TextField label={kind === 'card' ? S.book.last4 : S.book.accountNo} value={accountNo} onChange={(v) => setAccountNo(kind === 'card' ? v.replace(/\D/g, '').slice(0, 4) : v)} />
        </>
      )}
      <TextField label={T.plan.notes} value={notes} onChange={setNotes} />
      <p className="hint small">{S.book.warn}</p>
      <p className="hint small">{S.book.notBackedUp}</p>
    </SheetFrame>
  );
}

export function SheetFrame({ title, onClose, onSave, canSave, onDelete, deleteLabel = T.sheet.delete, children }: {
  title: string;
  onClose: () => void;
  onSave: () => Promise<unknown>;
  canSave: boolean;
  onDelete?: () => Promise<unknown>;
  deleteLabel?: string;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="budget-overlay" role="dialog" aria-modal="true" aria-label={title}>
      <div className="sheet">
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="link" onClick={onClose}>{T.sheet.close}</button>
        </div>
        {children}
        {error && <p className="warn">{error}</p>}
        {onDelete && (
          <button className="btn danger-link" disabled={busy} onClick={() => (sure ? void run(onDelete) : setSure(true))}>
            {sure ? T.sheet.deleteSure : deleteLabel}
          </button>
        )}
      </div>
      <div className="sheet-foot">
        <button className="btn primary" disabled={busy || !canSave} onClick={() => void run(onSave)}>
          {T.sheet.save}
        </button>
      </div>
    </div>
  );
}

export function MoneyField({ label, value, onChange, autoFocus }: { label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      <input inputMode="decimal" autoFocus={autoFocus} value={value} onChange={(e) => onChange(e.target.value)} placeholder="0.00" />
    </label>
  );
}

export function TextField({ label, value, onChange, placeholder, autoFocus }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; autoFocus?: boolean }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} maxLength={80} />
    </label>
  );
}

export function RateFields({ rate, per, setRate, setPer }: { rate: string; per: 'month' | 'year'; setRate: (v: string) => void; setPer: (v: 'month' | 'year') => void }) {
  return (
    <>
      <label className="field">
        <span className="label">{T.plan.rate.label}</span>
        <input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ''))} placeholder="0" maxLength={6} />
      </label>
      <div className="chips" role="radiogroup" aria-label={T.plan.rate.period}>
        {(['month', 'year'] as const).map((p) => (
          <button key={p} type="button" role="radio" aria-checked={per === p} className={`chip ${per === p ? 'on' : ''}`} onClick={() => setPer(p)}>{T.plan.rate[p]}</button>
        ))}
      </div>
    </>
  );
}
