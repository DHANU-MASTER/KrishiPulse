import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import krishiAiPhoto from '../assets/krishi-ai-avatar.jpg';
import GuideContent from '../components/GuideContent.jsx';
import KrishiAIModal from '../components/KrishiAIModal.jsx';
import LanguageSwitcherPill from '../components/LanguageSwitcherPill.jsx';
import LeafPulseLogo from '../components/LeafPulseLogo.jsx';
import MobileShell from '../components/MobileShell.jsx';
import { useApp } from '../context/AppContext.jsx';

export default function GuidePage() {
  const navigate = useNavigate();
  const { t, markGuideSeen } = useApp();
  const [krishiAiOpen, setKrishiAiOpen] = useState(false);

  function handleContinue() {
    markGuideSeen();
    navigate('/app/home', { replace: true });
  }

  return (
    <MobileShell wide className="px-5 md:px-7 py-6">
      {/* Top bar: KrishiPulse logo + Language Pill + Krishi AI + Step 3 of 3 */}
      <header className="flex items-center justify-between gap-2 mb-5">
        <div className="flex items-center gap-2 min-w-0">
          <LeafPulseLogo size={34} />
          <span className="text-sm font-bold text-[#1B5E20] truncate">KrishiPulse</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <LanguageSwitcherPill compact />
          <button
            type="button"
            onClick={() => setKrishiAiOpen(true)}
            aria-label={t('krishiAi.title')}
            className="px-2 py-1 rounded-full bg-[#FFFFFF] border border-[#1B5E20] hover:bg-[#E8F5E9] flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <img
              src={krishiAiPhoto}
              alt={t('krishiAi.title')}
              className="h-5 w-auto object-contain"
            />
          </button>

          <span className="px-2 py-1 rounded-full bg-[#E8F5E9] border border-[#C8E6C9] text-[11px] font-semibold text-[#1B5E20]">
            {t('guide.stepPill')}
          </span>
        </div>
      </header>

      <GuideContent showContinueButton onContinue={handleContinue} />

      <KrishiAIModal open={krishiAiOpen} onClose={() => setKrishiAiOpen(false)} />
    </MobileShell>
  );
}
