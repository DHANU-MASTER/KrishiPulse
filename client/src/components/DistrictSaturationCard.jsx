import { AlertTriangle, BarChart3, Loader2, RefreshCw, Square, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { getLanguageMeta } from '../data/translations.js';
import { base64ToAudioUrl, synthesizeSpeech } from '../services/api.js';
import { sanitizeAiText } from '../utils/sanitize.js';
import {
  getCachedTtsAudio,
  setCachedTtsAudio,
  speakWithBrowserFallback,
  stopBrowserSpeech,
} from '../utils/ttsPlayer.js';

export default function DistrictSaturationCard({
  districtStats,
  currentCropName = '',
  glutWarningActive = false,
  saferCropName = '',
  onSwitchSaferCrop,
}) {
  const { language, t } = useApp();
  const langMeta = getLanguageMeta(language);

  const [ttsLoading, setTtsLoading] = useState(false);
  const [ttsPlaying, setTtsPlaying] = useState(false);
  const audioRef = useRef(null);
  const audioUrlRef = useRef(null);

  function stopAudio() {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    stopBrowserSpeech();
    setTtsPlaying(false);
  }

  useEffect(() => {
    return () => stopAudio();
  }, []);

  if (!districtStats) return null;

  const crops = Array.isArray(districtStats.crops) ? districtStats.crops : [];
  const cleanCurrent = sanitizeAiText(currentCropName).toLowerCase();
  const matchedCrop = cleanCurrent
    ? crops.find((c) => sanitizeAiText(c.cropName).toLowerCase() === cleanCurrent)
    : null;

  const hasHighLocalSaturation = Boolean(
    matchedCrop && matchedCrop.farmerCount >= 2 && matchedCrop.sharePercent >= 40
  );
  const showAlert = hasHighLocalSaturation || Boolean(glutWarningActive);

  const alertHeadline = hasHighLocalSaturation
    ? t('saturation.highWarning')
    : t('saturation.glutRiskWarning');

  async function handleListenAlert() {
    if (ttsPlaying) {
      stopAudio();
      return;
    }

    const summaryText = [
      `${t('saturation.title')} ${districtStats.district || ''}.`,
      alertHeadline,
      matchedCrop
        ? `${sanitizeAiText(matchedCrop.cropName)}: ${matchedCrop.sharePercent}% (${matchedCrop.farmerCount} ${matchedCrop.farmerCount === 1 ? t('saturation.farmerSingular') : t('saturation.farmersLabel')}).`
        : '',
      saferCropName ? `${t('saturation.switchSaferBtn')}: ${sanitizeAiText(saferCropName)}.` : '',
    ]
      .filter(Boolean)
      .join(' ');

    setTtsLoading(true);
    const cacheKey = `${langMeta.code}::sat::${summaryText}`;
    try {
      let audioRes = null;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        audioRes = await getCachedTtsAudio(cacheKey);
      }
      if (!audioRes) {
        try {
          audioRes = await synthesizeSpeech({ text: summaryText, language: langMeta.code });
          await setCachedTtsAudio(cacheKey, audioRes);
        } catch (err) {
          const cached = await getCachedTtsAudio(cacheKey);
          if (!cached) throw err;
          audioRes = cached;
        }
      }

      const url = base64ToAudioUrl(audioRes.audioBase64, audioRes.mimeType || 'audio/wav');
      stopAudio();
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => stopAudio();
      audio.onerror = () => {
        stopAudio();
        setTtsPlaying(true);
        speakWithBrowserFallback(summaryText, langMeta.code, {
          onEnd: () => setTtsPlaying(false),
          onError: () => setTtsPlaying(false),
        });
      };
      await audio.play();
      setTtsPlaying(true);
    } catch {
      setTtsPlaying(true);
      speakWithBrowserFallback(summaryText, langMeta.code, {
        onEnd: () => setTtsPlaying(false),
        onError: () => setTtsPlaying(false),
      });
    } finally {
      setTtsLoading(false);
    }
  }

  return (
    <section className="kp-card p-4 flex flex-col gap-3" aria-label="District sowing saturation">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <BarChart3 className="w-4 h-4 text-[#1B5E20] shrink-0" />
            <h2 className="text-sm font-bold text-[#111827] truncate">
              {t('saturation.title')}
            </h2>
          </div>
          <p className="text-xs text-[#4B5563] mt-0.5 truncate">
            {t('saturation.subtitle')} {districtStats.district || '—'}
          </p>
        </div>

        <span className="px-2.5 py-0.5 rounded-full bg-[#E8F5E9] border border-[#C8E6C9] text-[11px] font-bold text-[#1B5E20] shrink-0">
          {districtStats.totalFarmersInDistrict}{' '}
          {districtStats.totalFarmersInDistrict === 1
            ? t('saturation.farmerSingular')
            : t('saturation.farmersLabel')}
        </span>
      </div>

      {crops.length === 0 ? (
        <p className="text-xs text-[#4B5563]">{t('saturation.empty')}</p>
      ) : (
        <div className="flex flex-col gap-2">
          {crops.slice(0, 4).map((item) => {
            const cropLabel = sanitizeAiText(item.cropName);
            const isSaturated = item.farmerCount >= 2 && item.sharePercent >= 40;
            const isMine = cleanCurrent && cropLabel.toLowerCase() === cleanCurrent;

            return (
              <div key={cropLabel} className="rounded-xl bg-[#F7F8F4] border border-[#E5E7EB] p-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-bold text-[#111827] truncate">{cropLabel}</span>
                    {isMine && (
                      <span className="px-1.5 py-0.5 rounded bg-[#E8F5E9] text-[#1B5E20] text-[10px] font-bold shrink-0">
                        {t('pool.youBadge')}
                      </span>
                    )}
                  </div>
                  <span
                    className={`font-bold shrink-0 ${
                      isSaturated ? 'text-[#D84315]' : 'text-[#1B5E20]'
                    }`}
                  >
                    {item.sharePercent}% ({item.farmerCount}{' '}
                    {item.farmerCount === 1
                      ? t('saturation.farmerSingular')
                      : t('saturation.farmersLabel')}
                    {item.totalAcres > 0 ? ` • ${item.totalAcres} ${t('common.acresShort')}` : ''})
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full rounded-full bg-[#E5E7EB] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      isSaturated ? 'bg-[#D84315]' : 'bg-[#1B5E20]'
                    }`}
                    style={{ width: `${Math.max(4, Math.min(100, item.sharePercent))}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showAlert && (
        <div className="kp-alert-card p-3 flex flex-col gap-2.5">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-[#D84315] shrink-0 mt-0.5" />
            <p className="text-xs font-semibold text-[#8E2A0B] leading-relaxed">
              {alertHeadline}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleListenAlert}
              disabled={ttsLoading}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                ttsPlaying
                  ? 'bg-[#D84315] border-[#D84315] text-[#FFFFFF]'
                  : 'bg-[#FFFFFF] border-[#F5C5A3] text-[#8E2A0B] hover:bg-[#FFF8F3]'
              }`}
            >
              {ttsLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : ttsPlaying ? (
                <Square className="w-3 h-3 fill-current" />
              ) : (
                <Volume2 className="w-3.5 h-3.5" />
              )}
              <span>{ttsPlaying ? t('common.stop') : t('common.listen')}</span>
            </button>

            {onSwitchSaferCrop && (
              <button
                type="button"
                onClick={onSwitchSaferCrop}
                className="px-3 py-1.5 rounded-lg bg-[#1B5E20] text-[#FFFFFF] hover:bg-[#154A19] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>
                  {t('saturation.switchSaferBtn')}
                  {saferCropName ? ` (${sanitizeAiText(saferCropName)})` : ''}
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
