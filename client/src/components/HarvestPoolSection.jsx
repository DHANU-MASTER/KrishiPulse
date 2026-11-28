import {
  Camera,
  CheckCircle2,
  ExternalLink,
  Handshake,
  IndianRupee,
  Loader2,
  MapPin,
  Share2,
  Square,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { sanitizeDecimalInput } from '../data/regions.js';
import { getLanguageMeta } from '../data/translations.js';
import {
  base64ToAudioUrl,
  fetchHarvestPools,
  fetchPoolBulkQuote,
  joinHarvestPool,
  synthesizeSpeech,
} from '../services/api.js';
import { sanitizeAiText } from '../utils/sanitize.js';
import {
  createThumbnailDataUrl,
  getCachedTtsAudio,
  setCachedTtsAudio,
  speakWithBrowserFallback,
  stopBrowserSpeech,
} from '../utils/ttsPlayer.js';
import ErrorBanner from './ErrorBanner.jsx';

const MAX_POOL_PHOTO_BYTES = 5 * 1024 * 1024;

function isSafePhotoUrl(url) {
  const clean = sanitizeAiText(url || '');
  return clean.startsWith('/api/pools/photos/') || clean.startsWith('data:image/');
}

function getDefaultHarvestDate() {
  const d = new Date();
  d.setDate(d.getDate() + 45);
  return d.toISOString().slice(0, 10);
}

export default function HarvestPoolSection({ district, preferredCrop = '' }) {
  const { farmer, language, t } = useApp();
  const langMeta = getLanguageMeta(language);

  const [pools, setPools] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Join Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [cropName, setCropName] = useState(preferredCrop || '');
  const [quantityQuintals, setQuantityQuintals] = useState(() =>
    farmer?.acres ? String(Math.max(1, Math.round(Number(farmer.acres) * 8))) : '10'
  );
  const [harvestDate, setHarvestDate] = useState(getDefaultHarvestDate);
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [joinLoading, setJoinLoading] = useState(false);
  const [joinError, setJoinError] = useState('');

  // Bulk quotes keyed by poolId
  const [quotesByPool, setQuotesByPool] = useState({});
  const [quotingPoolId, setQuotingPoolId] = useState('');
  const [quoteError, setQuoteError] = useState('');

  // TTS state keyed by poolId
  const [ttsLoadingPoolId, setTtsLoadingPoolId] = useState('');
  const [playingPoolId, setPlayingPoolId] = useState('');
  const audioRef = useRef(null);
  const audioUrlRef = useRef(null);
  const fileInputRef = useRef(null);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    stopBrowserSpeech();
    setPlayingPoolId('');
  }, []);

  useEffect(() => {
    return () => stopAudio();
  }, [stopAudio]);

  useEffect(() => {
    if (preferredCrop && !modalOpen) {
      setCropName(preferredCrop);
    }
  }, [preferredCrop, modalOpen]);

  const loadPools = useCallback(async () => {
    if (!district) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetchHarvestPools({
        district,
        crop: preferredCrop || undefined,
      });
      setPools(Array.isArray(res.pools) ? res.pools : []);
    } catch (err) {
      if (err.status !== 401) {
        setError(err.message || 'Could not load harvest pools.');
      }
    } finally {
      setLoading(false);
    }
  }, [district, preferredCrop]);

  useEffect(() => {
    loadPools();
  }, [loadPools]);

  async function handlePhotoSelected(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setJoinError('');

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setJoinError('Upload a JPEG, PNG, or WebP produce photo (max 5MB).');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_POOL_PHOTO_BYTES) {
      setJoinError('Photo exceeds 5MB limit.');
      e.target.value = '';
      return;
    }

    setPhotoFile(file);
    const thumb = await createThumbnailDataUrl(file, 360);
    setPhotoPreview(thumb);
    e.target.value = '';
  }

  async function handleJoinSubmit(e) {
    e.preventDefault();
    setJoinError('');

    const cleanCrop = cropName.trim();
    const numericQty = Number(quantityQuintals);
    if (!cleanCrop || cleanCrop.length < 2) {
      setJoinError('Enter a valid crop name.');
      return;
    }
    if (!Number.isFinite(numericQty) || numericQty <= 0) {
      setJoinError('Enter estimated quantity greater than 0 quintals.');
      return;
    }
    if (!harvestDate) {
      setJoinError('Select a target harvest date.');
      return;
    }

    setJoinLoading(true);
    try {
      await joinHarvestPool({
        cropName: cleanCrop,
        quantityQuintals: numericQty,
        harvestDate,
        district,
        photo: photoFile || undefined,
      });
      setModalOpen(false);
      setPhotoFile(null);
      setPhotoPreview('');
      await loadPools();
    } catch (err) {
      setJoinError(err.message || 'Unable to join harvest pool right now.');
    } finally {
      setJoinLoading(false);
    }
  }

  async function handleCheckBulkQuote(poolId) {
    setQuoteError('');
    setQuotingPoolId(poolId);
    try {
      const quote = await fetchPoolBulkQuote({ poolId, language: langMeta.code });
      setQuotesByPool((prev) => ({ ...prev, [poolId]: quote }));
    } catch (err) {
      setQuoteError(err.message || 'Could not fetch live bulk mandi rate.');
    } finally {
      setQuotingPoolId('');
    }
  }

  async function handleListenQuote(pool, quote) {
    if (playingPoolId === pool.id) {
      stopAudio();
      return;
    }
    stopAudio();
    setTtsLoadingPoolId(pool.id);

    const narration = [
      `${sanitizeAiText(pool.cropName)} ${t('pool.combinedLot')}: ${quote.totalQuintals} ${t('pool.quintalsUnit')}.`,
      `${t('pool.liveBulkRate')}: ₹${Number(quote.ratePerQuintalINR).toLocaleString('en-IN')} / ${t('pool.quintalsUnit')} (${sanitizeAiText(quote.mandiName)}).`,
      `${t('pool.estTotalValue')}: ₹${Number(quote.totalLotValueINR).toLocaleString('en-IN')}.`,
      sanitizeAiText(quote.lotRecommendation),
    ]
      .filter(Boolean)
      .join(' ');

    const cacheKey = `${langMeta.code}::pool::${narration}`;
    try {
      let audioRes = null;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        audioRes = await getCachedTtsAudio(cacheKey);
      }
      if (!audioRes) {
        try {
          audioRes = await synthesizeSpeech({ text: narration, language: langMeta.code });
          await setCachedTtsAudio(cacheKey, audioRes);
        } catch (err) {
          const cached = await getCachedTtsAudio(cacheKey);
          if (!cached) throw err;
          audioRes = cached;
        }
      }

      const url = base64ToAudioUrl(audioRes.audioBase64, audioRes.mimeType || 'audio/wav');
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => stopAudio();
      audio.onerror = () => {
        stopAudio();
        setPlayingPoolId(pool.id);
        speakWithBrowserFallback(narration, langMeta.code, {
          onEnd: () => setPlayingPoolId(''),
          onError: () => setPlayingPoolId(''),
        });
      };
      await audio.play();
      setPlayingPoolId(pool.id);
    } catch {
      setPlayingPoolId(pool.id);
      speakWithBrowserFallback(narration, langMeta.code, {
        onEnd: () => setPlayingPoolId(''),
        onError: () => setPlayingPoolId(''),
      });
    } finally {
      setTtsLoadingPoolId('');
    }
  }

  function buildWhatsAppShareUrl(pool, quote) {
    const lines = [
      `KrishiPulse Harvest Pool — ${sanitizeAiText(pool.district)}`,
      `Crop: ${sanitizeAiText(pool.cropName)}`,
      `Combined Lot: ${pool.totalQuintals} qtl (${pool.farmerCount} farmers)`,
      pool.villages?.length ? `Villages: ${pool.villages.map(sanitizeAiText).join(', ')}` : '',
      pool.targetHarvestWindow ? `Harvest Window: ${sanitizeAiText(pool.targetHarvestWindow)}` : '',
      quote
        ? `Live Rate (${sanitizeAiText(quote.mandiName)}): ₹${Number(quote.ratePerQuintalINR).toLocaleString('en-IN')}/qtl`
        : '',
      quote
        ? `Est. Total Lot Value: ₹${Number(quote.totalLotValueINR).toLocaleString('en-IN')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    return `https://wa.me/?text=${encodeURIComponent(lines)}`;
  }

  const alreadyJoinedAny = pools.some((p) => p.members?.some((m) => m.isMe));

  return (
    <section className="flex flex-col gap-3 pt-1" aria-label="Sell Together Harvest Pool">
      <div className="kp-card p-4 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Handshake className="w-4 h-4 text-[#1B5E20] shrink-0" />
              <h2 className="text-base font-bold text-[#111827]">{t('pool.title')}</h2>
            </div>
            <p className="text-xs text-[#4B5563] mt-0.5 leading-relaxed">
              {t('pool.subtitle')}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setJoinError('');
            if (!cropName && preferredCrop) setCropName(preferredCrop);
            setModalOpen(true);
          }}
          className="w-full min-h-[44px] rounded-xl bg-[#1B5E20] text-[#FFFFFF] hover:bg-[#154A19] text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <Users className="w-4 h-4" />
          <span>{alreadyJoinedAny ? t('pool.updateOpenBtn') : t('pool.joinOpenBtn')}</span>
        </button>

        <ErrorBanner message={error || quoteError} onRetry={loadPools} retryLabel={t('common.retry')} />

        {loading && pools.length === 0 ? (
          <div className="flex items-center gap-2 text-xs text-[#4B5563]">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1B5E20]" />
            <span>{t('common.loading')}</span>
          </div>
        ) : pools.length === 0 ? (
          <p className="text-xs text-[#4B5563] leading-relaxed">{t('pool.empty')}</p>
        ) : (
          <div className="flex flex-col gap-3">
            {pools.map((pool) => {
              const quote = quotesByPool[pool.id] || pool.lastQuote || null;
              const isQuoting = quotingPoolId === pool.id;
              const poolCrop = sanitizeAiText(pool.cropName);
              const photos = (pool.members || [])
                .map((m) => ({ url: m.photoUrl, name: m.firstName }))
                .filter((p) => isSafePhotoUrl(p.url));

              return (
                <article
                  key={pool.id}
                  className="rounded-2xl bg-[#F7F8F4] border border-[#E5E7EB] p-3.5 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[#111827]">
                        {poolCrop} • {sanitizeAiText(pool.district)}
                      </h3>
                      {pool.targetHarvestWindow && (
                        <p className="text-[11px] text-[#4B5563] mt-0.5">
                          {t('pool.harvestWindow')} {sanitizeAiText(pool.targetHarvestWindow)}
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#E8F5E9] border border-[#C8E6C9] text-xs font-bold text-[#1B5E20]">
                        {pool.totalQuintals} {t('pool.quintalsUnit')}
                      </span>
                      <p className="text-[10px] text-[#4B5563] mt-0.5">
                        {pool.farmerCount}{' '}
                        {pool.farmerCount === 1
                          ? t('saturation.farmerSingular')
                          : t('saturation.farmersLabel')}
                      </p>
                    </div>
                  </div>

                  {Array.isArray(pool.villages) && pool.villages.length > 0 && (
                    <p className="text-[11px] text-[#4B5563] flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-[#1B5E20] shrink-0" />
                      <span>
                        {t('pool.villagesLabel')}{' '}
                        {pool.villages.map((v) => sanitizeAiText(v)).join(', ')}
                      </span>
                    </p>
                  )}

                  {/* Sanitized Produce Photos */}
                  {photos.length > 0 && (
                    <div className="flex gap-2 overflow-x-auto pb-0.5">
                      {photos.map((p, idx) => (
                        <img
                          key={`${p.url}-${idx}`}
                          src={sanitizeAiText(p.url)}
                          alt={`${sanitizeAiText(p.name)} produce`}
                          className="w-16 h-16 rounded-xl object-cover border border-[#E5E7EB] shrink-0 bg-[#FFFFFF]"
                        />
                      ))}
                    </div>
                  )}

                  {/* Member Breakdown */}
                  <div className="rounded-xl bg-[#FFFFFF] border border-[#E5E7EB] p-2.5 flex flex-col gap-1.5">
                    <p className="text-[11px] font-bold text-[#4B5563]">
                      {t('pool.membersLabel')}
                    </p>
                    {(pool.members || []).map((member, idx) => (
                      <div
                        key={`${member.firstName}-${idx}`}
                        className="flex items-center justify-between text-xs"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-[#111827] truncate">
                            {sanitizeAiText(member.firstName)} ({sanitizeAiText(member.village)})
                          </span>
                          {member.isMe && (
                            <span className="px-1.5 py-0.5 rounded bg-[#E8F5E9] text-[#1B5E20] text-[10px] font-bold">
                              {t('pool.youBadge')}
                            </span>
                          )}
                        </div>
                        <span className="font-bold text-[#1B5E20] shrink-0">
                          {member.quantityQuintals} {t('pool.quintalsUnit')}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Action: Check Live Bulk Quote */}
                  <button
                    type="button"
                    onClick={() => handleCheckBulkQuote(pool.id)}
                    disabled={isQuoting}
                    className="w-full min-h-[42px] rounded-xl border border-[#1B5E20] bg-[#FFFFFF] hover:bg-[#E8F5E9] text-xs font-bold text-[#1B5E20] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {isQuoting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{t('pool.checkingBulkQuote')}</span>
                      </>
                    ) : (
                      <>
                        <IndianRupee className="w-3.5 h-3.5" />
                        <span>{t('pool.checkBulkQuoteBtn')}</span>
                      </>
                    )}
                  </button>

                  {/* Live Bulk Quote + Payout Split */}
                  {quote && (
                    <div className="rounded-xl bg-[#FFFFFF] border border-[#C8E6C9] p-3 flex flex-col gap-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-lg bg-[#F7F8F4] p-2">
                          <p className="text-[10px] font-semibold text-[#4B5563]">
                            {t('pool.liveBulkRate')}
                          </p>
                          <p className="text-sm font-bold text-[#111827] mt-0.5">
                            ₹{Number(quote.ratePerQuintalINR).toLocaleString('en-IN')}/{t('pool.quintalsUnit')}
                          </p>
                          <p className="text-[10px] text-[#4B5563] truncate">
                            {sanitizeAiText(quote.mandiName)}
                          </p>
                        </div>
                        <div className="rounded-lg bg-[#E8F5E9] p-2">
                          <p className="text-[10px] font-semibold text-[#1B5E20]">
                            {t('pool.estTotalValue')}
                          </p>
                          <p className="text-sm font-bold text-[#1B5E20] mt-0.5">
                            ₹{Number(quote.totalLotValueINR).toLocaleString('en-IN')}
                          </p>
                          <p className="text-[10px] text-[#1B5E20]">
                            {quote.totalQuintals} {t('pool.quintalsUnit')}
                          </p>
                        </div>
                      </div>

                      <p className="text-xs text-[#4B5563] leading-relaxed">
                        {sanitizeAiText(quote.lotRecommendation)}
                      </p>

                      {Array.isArray(quote.memberPayouts) && quote.memberPayouts.length > 0 && (
                        <div className="border-t border-[#E5E7EB] pt-2 flex flex-col gap-1">
                          <p className="text-[11px] font-bold text-[#111827]">
                            {t('pool.payoutSplitTitle')}
                          </p>
                          {quote.memberPayouts.map((mp, idx) => (
                            <div
                              key={`${mp.firstName}-${idx}`}
                              className="flex items-center justify-between text-xs"
                            >
                              <span className="text-[#4B5563] truncate">
                                {sanitizeAiText(mp.firstName)} ({mp.sharePercent}%)
                              </span>
                              <span className="font-bold text-[#1B5E20]">
                                ₹{Number(mp.estimatedPayoutINR).toLocaleString('en-IN')}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {Array.isArray(quote.sources) && quote.sources.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {quote.sources.slice(0, 3).map((src, idx) => (
                            <a
                              key={`${src.url}-${idx}`}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F7F8F4] border border-[#E5E7EB] text-[10px] font-medium text-[#1B5E20] max-w-full truncate"
                            >
                              <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                              <span className="truncate">{sanitizeAiText(src.title)}</span>
                            </a>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => handleListenQuote(pool, quote)}
                          disabled={ttsLoadingPoolId === pool.id}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                            playingPoolId === pool.id
                              ? 'bg-[#D84315] text-[#FFFFFF]'
                              : 'bg-[#1B5E20] text-[#FFFFFF] hover:bg-[#154A19]'
                          }`}
                        >
                          {ttsLoadingPoolId === pool.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : playingPoolId === pool.id ? (
                            <Square className="w-3 h-3 fill-current" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {playingPoolId === pool.id ? t('common.stop') : t('common.listen')}
                          </span>
                        </button>

                        <a
                          href={buildWhatsAppShareUrl(pool, quote)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg border border-[#1B5E20] bg-[#FFFFFF] hover:bg-[#E8F5E9] text-xs font-semibold text-[#1B5E20] inline-flex items-center gap-1.5"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>{t('pool.shareWhatsappBtn')}</span>
                        </a>
                      </div>
                    </div>
                  )}

                  {!quote && (
                    <a
                      href={buildWhatsAppShareUrl(pool, null)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="self-start px-3 py-1.5 rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] hover:border-[#1B5E20] text-xs font-semibold text-[#1B5E20] inline-flex items-center gap-1.5"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>{t('pool.shareWhatsappBtn')}</span>
                    </a>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Join Pool Confirmation Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="join-pool-title"
        >
          <div className="w-full max-w-[390px] max-h-[90dvh] overflow-y-auto bg-[#FFFFFF] border border-[#E5E7EB] rounded-2xl p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-[#E8F5E9] text-[#1B5E20] flex items-center justify-center shrink-0">
                  <Handshake className="w-5 h-5" />
                </div>
                <h2 id="join-pool-title" className="text-base font-bold text-[#111827]">
                  {t('pool.modalTitle')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label={t('common.close')}
                className="w-8 h-8 rounded-lg text-[#4B5563] hover:bg-[#F7F8F4] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#4B5563] mt-2 leading-relaxed">{t('pool.modalDesc')}</p>

            <form onSubmit={handleJoinSubmit} className="mt-4 flex flex-col gap-3">
              <div>
                <label
                  htmlFor="pool-crop"
                  className="block text-xs font-semibold text-[#4B5563] mb-1"
                >
                  {t('pool.cropLabel')}
                </label>
                <input
                  id="pool-crop"
                  type="text"
                  required
                  value={cropName}
                  onChange={(e) => setCropName(e.target.value)}
                  placeholder={t('pool.cropPlaceholder')}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-sm font-medium text-[#111827] outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="pool-qty"
                    className="block text-xs font-semibold text-[#4B5563] mb-1"
                  >
                    {t('pool.qtyLabel')}
                  </label>
                  <input
                    id="pool-qty"
                    type="text"
                    inputMode="decimal"
                    required
                    value={quantityQuintals}
                    onChange={(e) => setQuantityQuintals(sanitizeDecimalInput(e.target.value))}
                    placeholder={t('pool.qtyPlaceholder')}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-sm font-medium text-[#111827] outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pool-date"
                    className="block text-xs font-semibold text-[#4B5563] mb-1"
                  >
                    {t('pool.dateLabel')}
                  </label>
                  <input
                    id="pool-date"
                    type="date"
                    required
                    value={harvestDate}
                    onChange={(e) => setHarvestDate(e.target.value)}
                    className="w-full min-h-[44px] px-2.5 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-xs font-medium text-[#111827] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#4B5563] mb-1">
                  {t('pool.photoLabel')}
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/*"
                  capture="environment"
                  onChange={handlePhotoSelected}
                  className="hidden"
                />
                {photoPreview ? (
                  <div className="flex items-center gap-3 rounded-xl border border-[#E5E7EB] bg-[#F7F8F4] p-2">
                    <img
                      src={photoPreview}
                      alt="Produce preview"
                      className="w-14 h-14 rounded-lg object-cover border border-[#E5E7EB]"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-lg border border-[#1B5E20] bg-[#FFFFFF] text-xs font-semibold text-[#1B5E20] cursor-pointer"
                    >
                      {t('plot.changePhoto')}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-2.5 px-3 rounded-xl border border-dashed border-[#D1D5DB] hover:border-[#1B5E20] bg-[#F7F8F4] text-xs font-semibold text-[#4B5563] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-4 h-4 text-[#1B5E20]" />
                    <span>{t('pool.photoLabel')}</span>
                  </button>
                )}
              </div>

              <ErrorBanner message={joinError} retryLabel={t('common.retry')} />

              <div className="grid grid-cols-2 gap-2.5 mt-1">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[44px] rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] text-sm font-semibold text-[#111827] cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={joinLoading}
                  className="min-h-[44px] rounded-xl bg-[#1B5E20] text-[#FFFFFF] text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {joinLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t('pool.joiningBtn')}</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{t('pool.confirmJoinBtn')}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
