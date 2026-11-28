import { useApp } from '../context/AppContext.jsx';
import { LANGUAGE_CHIPS, normalizeLanguageCode } from '../data/translations.js';

export default function LanguageSwitcherPill({ compact = false }) {
  const { language, setLanguage } = useApp();
  const activeCode = normalizeLanguageCode(language);

  return (
    <div
      className="inline-flex items-center rounded-full bg-[#F7F8F4] border border-[#E5E7EB] p-0.5 shrink-0"
      role="group"
      aria-label="Global language selector"
    >
      {LANGUAGE_CHIPS.map((chip) => {
        const active = activeCode === chip.id;
        return (
          <button
            key={chip.id}
            type="button"
            onClick={() => setLanguage(chip.id)}
            aria-pressed={active}
            className={`${
              compact ? 'px-1.5 py-1 text-[10px]' : 'px-2 py-1 text-[11px]'
            } rounded-full font-semibold transition-colors cursor-pointer ${
              active
                ? 'bg-[#1B5E20] text-[#FFFFFF]'
                : 'text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            {chip.shortLabel}
          </button>
        );
      })}
    </div>
  );
}
