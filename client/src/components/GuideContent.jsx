import { Camera, Loader2, Map, Mic, Square, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { getLanguageMeta, LANGUAGE_CHIPS } from '../data/translations.js';
import { base64ToAudioUrl, synthesizeSpeech } from '../services/api.js';
import { speakWithBrowserFallback, stopBrowserSpeech } from '../utils/ttsPlayer.js';

const ICON_MAP = {
  mic: Mic,
  scan: Camera,
  plot: Map,
};

export default function GuideContent({ showContinueButton = false, onContinue }) {
  const { language, t, setLanguage } = useApp();
  const [audioLoading, setAudioLoading] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioNote, setAudioNote] = useState('');

  const audioRef = useRef(null);
  const objectUrlRef = useRef(null);

  const langMeta = getLanguageMeta(language);
  const cards = Array.isArray(t('guide.cards')) ? t('guide.cards') : [];

  function stopAudio() {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    stopBrowserSpeech();
    setIsPlaying(false);
  }

  useEffect(() => {
    return () => stopAudio();
  }, []);

  function handleLanguageSelect(langId) {
    stopAudio();
    setAudioNote('');
    setLanguage(langId);
  }

  async function handleListen() {
    if (isPlaying) {
      stopAudio();
      return;
    }

    setAudioNote('');
    setAudioLoading(true);

    const narrationText = [
      t('guide.heading'),
      ...cards.map((card) => `${card.title}. ${card.description}`),
    ].join(' ');

    try {
      const result = await synthesizeSpeech({
        text: narrationText,
        language: langMeta.code,
      });

      const audioUrl = base64ToAudioUrl(result.audioBase64, result.mimeType || 'audio/wav');
      objectUrlRef.current = audioUrl;

      const audio = new Audio(audioUrl);
      audioRef.current = audio;

      audio.onended = () => stopAudio();
      audio.onerror = () => {
        stopAudio();
        setIsPlaying(true);
        setAudioNote(t('common.offlineFallback'));
        speakWithBrowserFallback(narrationText, langMeta.code, {
          onEnd: () => setIsPlaying(false),
          onError: () => setIsPlaying(false),
        });
      };

      await audio.play();
      setIsPlaying(true);
    } catch {
      // Fallback to Web Speech API speechSynthesis when offline or API unconfigured
      setIsPlaying(true);
      setAudioNote(t('common.offlineFallback'));
      speakWithBrowserFallback(narrationText, langMeta.code, {
        onEnd: () => setIsPlaying(false),
        onError: (msg) => {
          setIsPlaying(false);
          setAudioNote(msg);
        },
      });
    } finally {
      setAudioLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Heading + Listen Pill Button */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-[#111827] leading-snug">
            {t('guide.heading')}
          </h1>
          <p className="text-xs text-[#4B5563] mt-1 leading-relaxed">
            {t('guide.subtext')}
          </p>
        </div>

        <button
          type="button"
          onClick={handleListen}
          disabled={audioLoading}
          className={`px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
            isPlaying
              ? 'bg-[#D84315] text-[#FFFFFF]'
              : 'bg-[#1B5E20] text-[#FFFFFF] hover:bg-[#154A19]'
          }`}
        >
          {audioLoading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{t('guide.loadingAudio')}</span>
            </>
          ) : isPlaying ? (
            <>
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>{t('guide.stopBtn')}</span>
            </>
          ) : (
            <>
              <Volume2 className="w-3.5 h-3.5" />
              <span>{t('guide.listenBtn')}</span>
            </>
          )}
        </button>
      </div>

      {audioNote && (
        <div className="rounded-xl bg-[#E8F5E9] border border-[#C8E6C9] px-3.5 py-2 text-xs font-medium text-[#1B5E20]">
          {audioNote}
        </div>
      )}

      {/* 4 Interactive Language Chips */}
      <div className="grid grid-cols-4 gap-2" role="group" aria-label="Select language">
        {LANGUAGE_CHIPS.map((chip) => {
          const selected = langMeta.code === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => handleLanguageSelect(chip.id)}
              aria-pressed={selected}
              className={`min-h-[42px] px-2 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                selected
                  ? 'bg-[#1B5E20] text-[#FFFFFF] border-[#1B5E20]'
                  : 'bg-[#FFFFFF] text-[#111827] border-[#E5E7EB] hover:border-[#1B5E20]'
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      {/* 3 Instruction Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {cards.map((card) => {
          const IconComponent = ICON_MAP[card.icon] || Mic;
          return (
            <article key={card.step} className="kp-card p-4 flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-[#E8F5E9] text-[#1B5E20] flex items-center justify-center shrink-0 mt-0.5">
                <IconComponent className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h2 className="text-base font-bold text-[#111827] leading-snug">
                  {card.title}
                </h2>
                <p className="text-sm text-[#4B5563] mt-1 leading-relaxed">
                  {card.description}
                </p>
              </div>
            </article>
          );
        })}
      </div>

      {showContinueButton && (
        <button
          type="button"
          onClick={() => {
            stopAudio();
            onContinue?.();
          }}
          className="w-full min-h-[50px] mt-1 rounded-2xl bg-[#1B5E20] text-[#FFFFFF] text-base font-semibold hover:bg-[#154A19] transition-colors cursor-pointer"
        >
          {t('guide.ctaBtn')}
        </button>
      )}
    </div>
  );
}
