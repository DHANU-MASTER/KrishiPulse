import { AlertTriangle, X } from 'lucide-react';
import { createTranslator } from '../data/translations.js';

export default function ConfirmModal({
  open,
  language = 'en',
  currentCrop,
  nextCrop,
  estimatedInputCost,
  estimatedProfit,
  onCancel,
  onConfirm,
}) {
  if (!open) return null;
  const t = createTranslator(language);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="w-full max-w-[390px] bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#FFF3E0] text-[#D84315] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t('common.close')}
            className="w-8 h-8 rounded-lg text-[#4B5563] hover:bg-[#F7F8F4] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <h2 id="confirm-modal-title" className="text-lg font-bold text-[#111827] mt-3">
          {t('market.modalTitle')}
        </h2>
        <p className="text-sm text-[#4B5563] mt-1.5 leading-relaxed">{t('market.modalDesc')}</p>

        <div className="mt-4 bg-[#F7F8F4] border border-[#E5E7EB] rounded-xl p-3.5 flex flex-col gap-2 text-sm">
          <div className="flex items-center justify-between">
            <span className="text-[#4B5563]">{t('market.currentPlan')}</span>
            <span className="font-semibold text-[#111827]">{currentCrop}</span>
          </div>
          <div className="h-px bg-[#E5E7EB]" />
          <div className="flex items-center justify-between">
            <span className="text-[#4B5563]">{t('market.newPlan')}</span>
            <span className="font-bold text-[#1B5E20]">{nextCrop}</span>
          </div>
          {estimatedInputCost != null && (
            <div className="flex items-center justify-between">
              <span className="text-[#4B5563]">{t('market.estInputCost')}</span>
              <span className="font-semibold text-[#111827]">
                ₹{Number(estimatedInputCost).toLocaleString('en-IN')}
              </span>
            </div>
          )}
          {estimatedProfit != null && (
            <div className="flex items-center justify-between">
              <span className="text-[#4B5563]">{t('market.estProfit')}</span>
              <span className="font-bold text-[#1B5E20]">
                ₹{Number(estimatedProfit).toLocaleString('en-IN')}
              </span>
            </div>
          )}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[46px] rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] text-[#111827] text-sm font-semibold hover:bg-[#F7F8F4] transition-colors cursor-pointer"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[46px] rounded-xl bg-[#1B5E20] text-[#FFFFFF] text-sm font-semibold hover:bg-[#154A19] transition-colors cursor-pointer"
          >
            {t('market.confirmSwitch')}
          </button>
        </div>
      </div>
    </div>
  );
}
