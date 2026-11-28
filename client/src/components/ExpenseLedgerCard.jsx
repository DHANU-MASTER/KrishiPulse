import { Loader2, Mic, MicOff, Plus, Trash2, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { sanitizeDecimalInput } from '../data/regions.js';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder.js';
import {
  addFarmerExpense,
  deleteFarmerExpense,
  fetchFarmerExpenses,
  parseFarmerExpenseVoice,
} from '../services/api.js';
import ErrorBanner from './ErrorBanner.jsx';

const CATEGORIES = [
  'Seeds',
  'Fertilizer',
  'Pesticide',
  'Labor',
  'Irrigation',
  'Transport',
  'Other',
];

export default function ExpenseLedgerCard() {
  const { farmer, language, t, expenses, setExpenses } = useApp();

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Fertilizer');
  const [amountINR, setAmountINR] = useState('');
  const [saving, setSaving] = useState(false);
  const [parsingVoice, setParsingVoice] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchFarmerExpenses()
      .then((res) => {
        if (Array.isArray(res?.expenses)) {
          setExpenses(res.expenses);
        }
      })
      .catch(() => {
        // Optional when offline or unauthenticated
      });
  }, [setExpenses]);

  const { isListening, isTranscribing, voiceError, toggleListening } = useVoiceRecorder({
    language,
    onTranscript: async (spoken) => {
      setParsingVoice(true);
      setError('');
      try {
        const res = await parseFarmerExpenseVoice({ transcript: spoken, language });
        if (res?.expense) {
          setTitle(res.expense.title || '');
          setCategory(res.expense.category || 'Other');
          setAmountINR(res.expense.amountINR != null ? String(res.expense.amountINR) : '');
        }
      } catch (err) {
        setError(err.message || 'Could not parse spoken expense.');
      } finally {
        setParsingVoice(false);
      }
    },
  });

  async function handleAdd(e) {
    e.preventDefault();
    setError('');
    const num = Number(amountINR);
    if (!title.trim() || !Number.isFinite(num) || num <= 0) {
      setError('Enter item description and valid amount.');
      return;
    }

    setSaving(true);
    try {
      const res = await addFarmerExpense({
        title: title.trim(),
        category,
        amountINR: num,
      });
      if (Array.isArray(res?.expenses)) {
        setExpenses(res.expenses);
      }
      setTitle('');
      setAmountINR('');
    } catch (err) {
      setError(err.message || 'Could not save expense.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id) {
    setError('');
    try {
      const res = await deleteFarmerExpense(id);
      if (Array.isArray(res?.expenses)) {
        setExpenses(res.expenses);
      }
    } catch (err) {
      setError(err.message || 'Could not remove expense.');
    }
  }

  const budget = typeof farmer?.budget === 'number' ? farmer.budget : null;
  const totalSpent = Number(
    (expenses || []).reduce((sum, item) => sum + (Number(item.amountINR) || 0), 0).toFixed(2)
  );
  const remaining = budget != null ? Number((budget - totalSpent).toFixed(2)) : null;
  const pctUsed =
    budget != null && budget > 0 ? Math.min(100, Math.round((totalSpent / budget) * 100)) : 0;

  return (
    <section className="kp-card p-4 flex flex-col gap-3" aria-label="Expense and budget ledger">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Wallet className="w-4 h-4 text-[#1B5E20] shrink-0" />
          <h2 className="text-sm font-bold text-[#111827] truncate">{t('ledger.title')}</h2>
        </div>
        <button
          type="button"
          onClick={toggleListening}
          disabled={isTranscribing || parsingVoice}
          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-60 ${
            isListening
              ? 'bg-[#D84315] text-[#FFFFFF]'
              : 'bg-[#E8F5E9] text-[#1B5E20] hover:bg-[#D7EED9]'
          }`}
        >
          {isTranscribing || parsingVoice ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : isListening ? (
            <MicOff className="w-3 h-3" />
          ) : (
            <Mic className="w-3 h-3" />
          )}
          <span>{isListening ? t('common.stop') : t('ledger.speakExpenseBtn')}</span>
        </button>
      </div>

      {/* Budget vs Spent Summary */}
      <div className="rounded-xl bg-[#F7F8F4] border border-[#E5E7EB] p-3 flex flex-col gap-2">
        <div className="grid grid-cols-3 gap-2 text-xs">
          <div>
            <p className="text-[10px] font-semibold text-[#4B5563]">{t('ledger.budgetLabel')}</p>
            <p className="font-bold text-[#111827]">
              {budget != null ? `₹${budget.toLocaleString('en-IN')}` : '—'}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold text-[#4B5563]">{t('ledger.spentLabel')}</p>
            <p className="font-bold text-[#D84315]">₹{totalSpent.toLocaleString('en-IN')}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold text-[#4B5563]">{t('ledger.remainingLabel')}</p>
            <p
              className={`font-bold ${
                remaining != null && remaining < 0 ? 'text-[#D84315]' : 'text-[#1B5E20]'
              }`}
            >
              {remaining != null ? `₹${remaining.toLocaleString('en-IN')}` : '—'}
            </p>
          </div>
        </div>
        {budget != null && budget > 0 && (
          <div className="h-1.5 w-full rounded-full bg-[#E5E7EB] overflow-hidden">
            <div
              className={`h-full rounded-full ${
                pctUsed > 90 ? 'bg-[#D84315]' : 'bg-[#1B5E20]'
              }`}
              style={{ width: `${pctUsed}%` }}
            />
          </div>
        )}
      </div>

      <form onSubmit={handleAdd} className="grid grid-cols-12 gap-2">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t('ledger.itemPlaceholder')}
          className="col-span-5 min-h-[40px] px-2.5 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-xs text-[#111827] outline-none"
        />
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="col-span-3 min-h-[40px] px-1.5 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-[11px] text-[#111827] outline-none cursor-pointer"
        >
          {CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
        <input
          type="text"
          inputMode="decimal"
          value={amountINR}
          onChange={(e) => setAmountINR(sanitizeDecimalInput(e.target.value))}
          placeholder={t('ledger.amountPlaceholder')}
          className="col-span-2 min-h-[40px] px-2 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-xs text-[#111827] outline-none"
        />
        <button
          type="submit"
          disabled={saving}
          aria-label={t('ledger.addBtn')}
          className="col-span-2 min-h-[40px] rounded-xl bg-[#1B5E20] text-[#FFFFFF] hover:bg-[#154A19] text-xs font-semibold flex items-center justify-center cursor-pointer disabled:opacity-60"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-4 h-4" />}
        </button>
      </form>

      <ErrorBanner message={error || voiceError} retryLabel={t('common.retry')} />

      {!expenses || expenses.length === 0 ? (
        <p className="text-xs text-[#4B5563]">{t('ledger.empty')}</p>
      ) : (
        <div className="flex flex-col gap-1.5 max-h-44 overflow-y-auto">
          {expenses.slice(0, 6).map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-xl bg-[#F7F8F4] border border-[#E5E7EB] px-2.5 py-1.5 text-xs"
            >
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-[#111827] truncate">{item.title}</p>
                <p className="text-[10px] text-[#4B5563]">
                  {item.category} • {item.date}
                </p>
              </div>
              <span className="font-bold text-[#111827] shrink-0">
                ₹{Number(item.amountINR).toLocaleString('en-IN')}
              </span>
              <button
                type="button"
                onClick={() => handleDelete(item.id)}
                aria-label="Delete expense"
                className="text-[#9CA3AF] hover:text-[#D84315] p-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
