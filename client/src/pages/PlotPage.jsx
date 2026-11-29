import {
  CalendarDays,
  Camera,
  CheckCircle2,
  Droplets,
  Image as ImageIcon,
  Layers,
  Loader2,
  Map,
  Minus,
  Plus,
  Printer,
  ShieldCheck,
  Sparkles,
  Sprout,
  Square,
  Volume2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AudioPlayerBar from '../components/AudioPlayerBar.jsx';
import ConfirmModal from '../components/ConfirmModal.jsx';
import DistrictSaturationCard from '../components/DistrictSaturationCard.jsx';
import ErrorBanner from '../components/ErrorBanner.jsx';
import LandSizeField from '../components/LandSizeField.jsx';
import PlotSvgBlueprint from '../components/PlotSvgBlueprint.jsx';
import { OFFLINE_MULTI_CROP_KEY, useApp } from '../context/AppContext.jsx';
import { convertLandToAcres } from '../data/regions.js';
import { getLanguageMeta } from '../data/translations.js';
import {
  base64ToAudioUrl,
  fetchDistrictSowingStats,
  generateMultiCropPlan,
  generatePlotPlan,
  saveSelectedCropPlan,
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

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

export default function PlotPage() {
  const navigate = useNavigate();
  const {
    farmer,
    language,
    t,
    lastSoilScan,
    selectedCropPlan,
    setSelectedCropPlan,
    multiCropPlan,
    setMultiCropPlan,
    marketAdvisory,
    updateFarmerLand,
    updateFarmerAcres,
  } = useApp();

  const langMeta = getLanguageMeta(language);

  const initialLandSize =
    farmer?.landSize != null
      ? String(farmer.landSize)
      : farmer?.acres != null
      ? String(farmer.acres)
      : '1';
  const initialLandUnit = farmer?.landUnit || 'acres';

  const [landSizeInput, setLandSizeInput] = useState(initialLandSize);
  const [landUnitInput, setLandUnitInput] = useState(initialLandUnit);
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [planError, setPlanError] = useState('');
  const [visualTab, setVisualTab] = useState(multiCropPlan?.planImage ? 'image' : 'svg');
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const [optimizing, setOptimizing] = useState(false);
  const [optimizeError, setOptimizeError] = useState('');
  const [liveDistrictStats, setLiveDistrictStats] = useState(null);
  const [pendingSaferCrop, setPendingSaferCrop] = useState(null);

  // Multi-crop TTS Listen state
  const [ttsLoading, setTtsLoading] = useState(false);
  const [ttsPlaying, setTtsPlaying] = useState(false);
  const audioRef = useRef(null);
  const audioUrlRef = useRef(null);
  const fileInputRef = useRef(null);

  const acres = Number(farmer?.acres) > 0 ? Number(farmer.acres) : null;
  const budget = farmer?.budget != null ? Number(farmer.budget) : null;
  const district = farmer?.district || '';
  const stateName = farmer?.state || '';
  const village = farmer?.village || '';
  const soil = lastSoilScan?.soilType || farmer?.soilType || '';

  useEffect(() => {
    if (farmer?.landSize != null) {
      setLandSizeInput(String(farmer.landSize));
    } else if (farmer?.acres != null) {
      setLandSizeInput(String(farmer.acres));
    }
    if (farmer?.landUnit) {
      setLandUnitInput(farmer.landUnit);
    }
  }, [farmer?.landSize, farmer?.acres, farmer?.landUnit]);

  const layers = selectedCropPlan?.layers || null;
  const mainCrop = selectedCropPlan?.mainCrop || selectedCropPlan?.crop || '';
  const timelineSteps = Array.isArray(selectedCropPlan?.timeline)
    ? selectedCropPlan.timeline
    : [];

  function stopPlanAudio() {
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
    return () => stopPlanAudio();
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Ensure last saved multi-crop plan + SVG blueprint loads from localStorage when offline
  useEffect(() => {
    if (multiCropPlan) return;
    try {
      const cached = localStorage.getItem(OFFLINE_MULTI_CROP_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.layers) {
          setMultiCropPlan(parsed);
        }
      }
    } catch {
      // Ignore parse/storage error
    }
  }, [multiCropPlan, setMultiCropPlan]);

  useEffect(() => {
    if (!district) return;
    fetchDistrictSowingStats({ district })
      .then((res) => {
        if (res?.districtStats) setLiveDistrictStats(res.districtStats);
      })
      .catch(() => {
        // Optional when offline or unauthenticated
      });
  }, [district]);

  useEffect(() => {
    if (multiCropPlan?.planImage) {
      setVisualTab('image');
    } else if (multiCropPlan?.layers) {
      setVisualTab('svg');
    }
  }, [multiCropPlan]);

  function handleLandSizeChange(nextSize) {
    setLandSizeInput(nextSize);
    const computed = convertLandToAcres(nextSize, landUnitInput);
    if (computed) {
      updateFarmerLand({ landSize: Number(nextSize), landUnit: landUnitInput, acres: computed });
    }
  }

  function handleLandUnitChange(nextUnit) {
    setLandUnitInput(nextUnit);
    const computed = convertLandToAcres(landSizeInput, nextUnit);
    if (computed) {
      updateFarmerLand({ landSize: Number(landSizeInput), landUnit: nextUnit, acres: computed });
    }
  }

  async function handlePhotoSelected(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    setPhotoError('');
    setPlanError('');

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setPhotoError('Please select a JPEG, PNG, or WebP photo of your land or soil.');
      e.target.value = '';
      return;
    }

    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError('Photo exceeds 5MB limit. Please choose a smaller photo.');
      e.target.value = '';
      return;
    }

    setPhotoFile(file);
    const thumb = await createThumbnailDataUrl(file, 480);
    setPhotoPreviewUrl(thumb);
    e.target.value = '';
  }

  async function handleGenerateMultiCropPlan() {
    setPlanError('');
    setPhotoError('');

    const numericSize = Number(landSizeInput);
    const computedAcres = convertLandToAcres(numericSize, landUnitInput);
    if (!Number.isFinite(numericSize) || numericSize <= 0 || !computedAcres) {
      setPlanError(t('onboarding.invalidLandErr'));
      return;
    }
    if (!photoFile) {
      setPhotoError('Please upload a land or soil photo first.');
      return;
    }

    updateFarmerLand({ landSize: numericSize, landUnit: landUnitInput, acres: computedAcres });
    setGeneratingPlan(true);
    try {
      let fallbackLat = typeof farmer?.lat === 'number' ? farmer.lat : undefined;
      let fallbackLon = typeof farmer?.lon === 'number' ? farmer.lon : undefined;

      if (!district && (fallbackLat == null || fallbackLon == null) && navigator.geolocation) {
        const gpsCoords = await new Promise((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) =>
              resolve({
                lat: Number(pos.coords.latitude.toFixed(5)),
                lon: Number(pos.coords.longitude.toFixed(5)),
              }),
            () => resolve(null),
            { enableHighAccuracy: false, timeout: 4500 }
          );
        });
        if (gpsCoords) {
          fallbackLat = gpsCoords.lat;
          fallbackLon = gpsCoords.lon;
        }
      }

      const result = await generateMultiCropPlan({
        photo: photoFile,
        landSize: numericSize,
        landUnit: landUnitInput,
        district: district || undefined,
        state: stateName || undefined,
        village: village || undefined,
        lat: fallbackLat,
        lon: fallbackLon,
        budget: budget ?? undefined,
        language: langMeta.code,
      });
      setMultiCropPlan(result);
      setVisualTab(result?.planImage ? 'image' : 'svg');
    } catch (err) {
      setPlanError(err.message || 'Unable to generate multi-crop plan right now.');
    } finally {
      setGeneratingPlan(false);
    }
  }

  async function handleOptimizeSpacing() {
    if (!mainCrop || !district || !acres) {
      setOptimizeError('Complete your farm profile and select a crop plan first.');
      return;
    }

    setOptimizing(true);
    setOptimizeError('');
    try {
      const result = await generatePlotPlan({
        mainCrop,
        soil: soil || undefined,
        district,
        acres,
        budget: budget ?? undefined,
        language: langMeta.code,
      });

      const updatedPlan = {
        ...selectedCropPlan,
        mainCrop,
        crop: mainCrop,
        intercrop: sanitizeAiText(result.layers.middleLayer.crop),
        borderCrop: sanitizeAiText(result.layers.groundLayer.crop),
        intercropBenefit: sanitizeAiText(result.layers.middleLayer.benefit),
        estimatedInputCostINR: result.estimatedInputCostINR,
        layers: {
          topLayer: {
            crop: sanitizeAiText(result.layers.topLayer.crop),
            rowSpacing: sanitizeAiText(result.layers.topLayer.rowSpacing),
            plantSpacing: sanitizeAiText(result.layers.topLayer.plantSpacing),
            benefit: sanitizeAiText(result.layers.topLayer.benefit),
          },
          middleLayer: {
            crop: sanitizeAiText(result.layers.middleLayer.crop),
            rowSpacing: sanitizeAiText(result.layers.middleLayer.rowSpacing),
            plantSpacing: sanitizeAiText(result.layers.middleLayer.plantSpacing),
            benefit: sanitizeAiText(result.layers.middleLayer.benefit),
          },
          groundLayer: {
            crop: sanitizeAiText(result.layers.groundLayer.crop),
            rowSpacing: sanitizeAiText(result.layers.groundLayer.rowSpacing),
            plantSpacing: sanitizeAiText(result.layers.groundLayer.plantSpacing),
            benefit: sanitizeAiText(result.layers.groundLayer.benefit),
          },
        },
        timeline: result.timeline.map((step) => ({
          day: sanitizeAiText(step.day),
          title: sanitizeAiText(step.title),
          detail: sanitizeAiText(step.detail),
        })),
      };

      setSelectedCropPlan(updatedPlan);
      try {
        await saveSelectedCropPlan(updatedPlan);
      } catch {
        // Persist locally even if unauthenticated
      }
    } catch (err) {
      setOptimizeError(err.message || 'Unable to optimize 3-layer spacing right now.');
    } finally {
      setOptimizing(false);
    }
  }

  const multiCropScript = useMemo(() => {
    if (!multiCropPlan?.layers) return '';
    const l = multiCropPlan.layers;
    const steps = Array.isArray(multiCropPlan.sowingSteps) ? multiCropPlan.sowingSteps : [];
    return [
      sanitizeAiText(multiCropPlan.soilSummary?.soilType || ''),
      sanitizeAiText(multiCropPlan.soilSummary?.suitability || ''),
      `${sanitizeAiText(l.topLayer?.cropName || '')}: ${sanitizeAiText(l.topLayer?.rowSpacing || '')}, ${sanitizeAiText(l.topLayer?.seedQuantityForPlot || '')}.`,
      `${sanitizeAiText(l.middleLayer?.cropName || '')}: ${sanitizeAiText(l.middleLayer?.rowSpacing || '')}, ${sanitizeAiText(l.middleLayer?.seedQuantityForPlot || '')}.`,
      `${sanitizeAiText(l.groundLayer?.cropName || '')}: ${sanitizeAiText(l.groundLayer?.rowSpacing || '')}, ${sanitizeAiText(l.groundLayer?.seedQuantityForPlot || '')}.`,
      ...steps.map((s) => sanitizeAiText(s)),
    ]
      .filter(Boolean)
      .join(' ');
  }, [multiCropPlan]);

  async function handleListenMultiCropPlan() {
    if (!multiCropScript) return;
    if (ttsPlaying) {
      stopPlanAudio();
      return;
    }

    setTtsLoading(true);
    const cacheKey = `${langMeta.code}::${multiCropScript}`;
    try {
      let audioRes = null;
      if (!isOnline) {
        audioRes = await getCachedTtsAudio(cacheKey);
      }
      if (!audioRes) {
        try {
          audioRes = await synthesizeSpeech({
            text: multiCropScript,
            language: langMeta.code,
          });
          await setCachedTtsAudio(cacheKey, audioRes);
        } catch (apiErr) {
          const cached = await getCachedTtsAudio(cacheKey);
          if (!cached) throw apiErr;
          audioRes = cached;
        }
      }
      const url = base64ToAudioUrl(audioRes.audioBase64, audioRes.mimeType || 'audio/wav');
      stopPlanAudio();
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => stopPlanAudio();
      audio.onerror = () => {
        stopPlanAudio();
        setTtsPlaying(true);
        speakWithBrowserFallback(multiCropScript, langMeta.code, {
          onEnd: () => setTtsPlaying(false),
          onError: () => setTtsPlaying(false),
        });
      };
      await audio.play();
      setTtsPlaying(true);
    } catch {
      setTtsPlaying(true);
      speakWithBrowserFallback(multiCropScript, langMeta.code, {
        onEnd: () => setTtsPlaying(false),
        onError: () => setTtsPlaying(false),
      });
    } finally {
      setTtsLoading(false);
    }
  }

  const audioScript = useMemo(() => {
    if (layers?.topLayer && layers?.middleLayer && layers?.groundLayer) {
      return [
        `KrishiPulse ${acres ? `${acres} acre ` : ''}3-layer blueprint${district ? ` for ${district}` : ''}.`,
        `Top layer: ${layers.topLayer.crop} at ${layers.topLayer.rowSpacing} row spacing and ${layers.topLayer.plantSpacing} plant spacing.`,
        `Middle layer: ${layers.middleLayer.crop} at ${layers.middleLayer.rowSpacing} spacing.`,
        `Ground layer: ${layers.groundLayer.crop} at ${layers.groundLayer.rowSpacing} along bed edges.`,
        ...timelineSteps.map((s) => `${s.day}: ${s.title}. ${s.detail}`),
      ].join(' ');
    }
    return multiCropScript;
  }, [acres, district, layers, timelineSteps, multiCropScript]);

  const multiCropLayerCards = multiCropPlan?.layers
    ? [
        {
          key: 'top',
          badge: t('plot.mainCropLabel'),
          bg: '#E8F5E9',
          border: '#C8E6C9',
          text: '#1B5E20',
          data: multiCropPlan.layers.topLayer,
        },
        {
          key: 'middle',
          badge: t('plot.intercropLabel'),
          bg: '#F1F8E9',
          border: '#DCEDC8',
          text: '#33691E',
          data: multiCropPlan.layers.middleLayer,
        },
        {
          key: 'ground',
          badge: t('plot.borderLabel'),
          bg: '#FFF3E0',
          border: '#F5D5B5',
          text: '#D84315',
          data: multiCropPlan.layers.groundLayer,
        },
      ]
    : [];

  const activeCropForStats =
    mainCrop || sanitizeAiText(multiCropPlan?.layers?.topLayer?.cropName || '');
  const districtStats = liveDistrictStats || marketAdvisory?.districtStats || null;
  const marketTopCrops = Array.isArray(marketAdvisory?.topCrops) ? marketAdvisory.topCrops : [];
  const saferCropItem =
    marketTopCrops.find(
      (c) =>
        sanitizeAiText(c.crop).toLowerCase() !== activeCropForStats.toLowerCase() &&
        c.glutRisk === 'Low'
    ) ||
    marketTopCrops.find(
      (c) => sanitizeAiText(c.crop).toLowerCase() !== activeCropForStats.toLowerCase()
    ) ||
    null;

  function handleTriggerSaferSwitch() {
    if (saferCropItem) {
      setPendingSaferCrop(saferCropItem);
    } else {
      navigate('/app/market');
    }
  }

  async function handleConfirmSaferSwitch() {
    if (!pendingSaferCrop) return;
    const layersData = pendingSaferCrop.layers;
    const planPayload = {
      mainCrop: sanitizeAiText(pendingSaferCrop.crop),
      crop: sanitizeAiText(pendingSaferCrop.crop),
      intercrop: sanitizeAiText(layersData?.middleLayer?.crop || ''),
      borderCrop: sanitizeAiText(layersData?.groundLayer?.crop || ''),
      intercropBenefit: sanitizeAiText(layersData?.middleLayer?.benefit || ''),
      layers: layersData,
      timeline: Array.isArray(pendingSaferCrop.timeline) ? pendingSaferCrop.timeline : [],
      estimatedProfitPerAcreINR: pendingSaferCrop.estimatedProfitPerAcreINR,
      estimatedInputCostINR: pendingSaferCrop.estimatedInputCostINR,
      glutRisk: pendingSaferCrop.glutRisk,
      reason: sanitizeAiText(pendingSaferCrop.reason),
    };
    try {
      await saveSelectedCropPlan(planPayload);
    } catch {
      // Persist locally even if offline
    }
    setSelectedCropPlan(planPayload);
    setPendingSaferCrop(null);
  }

  return (
    <div className="px-4 md:px-6 pt-5 pb-24 md:pb-8 flex flex-col gap-5">
      {/* Crisp print-only summary header when printing Plot Map */}
      <div className="hidden print:block border-b border-[#E3E6DE] pb-3 mb-2">
        <p className="text-xs font-bold uppercase tracking-wider text-[#1B5E20]">KrishiPulse</p>
        <h1 className="text-xl font-bold text-[#111827] mt-0.5">{t('plot.plannerTitle')}</h1>
        {landSizeInput && (
          <p className="text-xs text-[#4B5563] mt-0.5 kp-tabular">
            {landSizeInput} {landUnitInput}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5 flex flex-col gap-4">
          <DistrictSaturationCard
            districtStats={districtStats}
            currentCropName={activeCropForStats}
            glutWarningActive={Boolean(marketAdvisory?.glutWarning?.active)}
            saferCropName={saferCropItem ? sanitizeAiText(saferCropItem.crop) : ''}
            onSwitchSaferCrop={handleTriggerSaferSwitch}
          />

          {/* 1. Plan My Land (Photo + Size) Upload & Generator Card */}
      <section className="kp-card p-4 md:p-5 flex flex-col gap-3.5 no-print" aria-label="Plan my land">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold tracking-tight text-[#111827] leading-snug">
              {t('plot.plannerTitle')}
            </h1>
            <p className="text-xs text-[#4B5563] mt-0.5 leading-relaxed">
              {t('plot.plannerSubtitle')}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-2.5 py-1.5 rounded-lg border border-[#E3E6DE] bg-[#FFFFFF] hover:border-[#1B5E20] hover:bg-[#FAFBF8] text-[11px] font-semibold text-[#1B5E20] flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t('printBtn')}</span>
            </button>
            <div className="w-9 h-9 rounded-xl bg-[#E8F5E9] border border-[#C8E6C9] text-[#1B5E20] flex items-center justify-center">
              <Sprout className="w-5 h-5" />
            </div>
          </div>
        </div>

        <LandSizeField
          id="plot-land-size"
          sizeLabel={t('onboarding.landSizeLabel')}
          unitLabel={t('onboarding.landUnitLabel')}
          landSize={landSizeInput}
          landUnit={landUnitInput}
          onSizeChange={handleLandSizeChange}
          onUnitChange={handleLandUnitChange}
          unitLabels={{
            acres: t('common.unitAcres'),
            guntas: t('common.unitGuntas'),
            hectares: t('common.unitHectares'),
          }}
        />

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/*"
          capture="environment"
          onChange={handlePhotoSelected}
          className="hidden"
        />

        {photoPreviewUrl ? (
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F7F8F4] p-2.5 flex items-center gap-3">
            <img
              src={photoPreviewUrl}
              alt="Uploaded field preview"
              className="w-20 h-20 rounded-xl object-cover border border-[#E5E7EB] shrink-0"
            />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-[#111827] truncate">
                {photoFile?.name || t('plot.uploadLandPhoto')}
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-2 px-3 py-1.5 rounded-lg border border-[#1B5E20] bg-[#FFFFFF] text-xs font-semibold text-[#1B5E20] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#E8F5E9]"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{t('plot.changePhoto')}</span>
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-4 px-3 rounded-xl border border-dashed border-[#1B5E20] bg-[#F7F8F4] hover:bg-[#E8F5E9] text-[#1B5E20] flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Camera className="w-5 h-5" />
            <span className="text-xs font-bold">{t('plot.uploadLandPhoto')}</span>
          </button>
        )}

        <ErrorBanner message={photoError || planError} retryLabel={t('common.retry')} />

        <button
          type="button"
          onClick={handleGenerateMultiCropPlan}
          disabled={generatingPlan || !photoFile || !convertLandToAcres(landSizeInput, landUnitInput)}
          className="w-full min-h-[48px] rounded-xl bg-[#1B5E20] text-[#FFFFFF] hover:bg-[#154A19] text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {generatingPlan ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{t('plot.generatingPlan')}</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              <span>{t('plot.generatePlanBtn')}</span>
            </>
          )}
        </button>
      </section>
        </div>

        <div className="lg:col-span-7 flex flex-col gap-4">
          {/* 2. Generated Photo + Size Multi-Crop Plan (Visual Diagram/SVG + Structured Cards) */}
      {multiCropPlan && (
        <section className="flex flex-col gap-3.5" aria-label="Generated multi-crop plan">
          <div className="kp-card p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#1B5E20]">
                    {multiCropPlan.plot?.landSize} {multiCropPlan.plot?.landUnit} (
                    {multiCropPlan.plot?.acres} {t('common.acresShort')})
                  </p>
                  <span className="px-2 py-0.5 rounded-full bg-[#E8F5E9] border border-[#C8E6C9] text-[10px] font-bold text-[#1B5E20]">
                    {isOnline ? t('plot.offlineReady') : t('home.offlineCachedBadge')}
                  </span>
                </div>
                {multiCropPlan.location?.district && (
                  <p className="text-xs text-[#4B5563] truncate">
                    {[multiCropPlan.location.district, multiCropPlan.location.state]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={handleListenMultiCropPlan}
                disabled={ttsLoading}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
                  ttsPlaying
                    ? 'bg-[#D84315] text-[#FFFFFF]'
                    : 'bg-[#1B5E20] text-[#FFFFFF] hover:bg-[#154A19]'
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
            </div>

            {/* Toggle: AI Diagram vs 2D SVG Blueprint */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F7F8F4] border border-[#E5E7EB]">
              <button
                type="button"
                disabled={!multiCropPlan.planImage}
                onClick={() => setVisualTab('image')}
                className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 ${
                  visualTab === 'image' && multiCropPlan.planImage
                    ? 'bg-[#1B5E20] text-[#FFFFFF]'
                    : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>{t('plot.visualPlanTab')}</span>
              </button>
              <button
                type="button"
                onClick={() => setVisualTab('svg')}
                className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  visualTab === 'svg' || !multiCropPlan.planImage
                    ? 'bg-[#1B5E20] text-[#FFFFFF]'
                    : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>{t('plot.svgBlueprintTab')}</span>
              </button>
            </div>

            {visualTab === 'image' && multiCropPlan.planImage ? (
              <img
                src={multiCropPlan.planImage}
                alt="AI generated multi-crop plot diagram"
                className="w-full h-auto rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] object-contain"
              />
            ) : (
              <PlotSvgBlueprint
                layers={multiCropPlan.layers}
                acres={multiCropPlan.plot?.acres || acres}
                budget={budget}
                soil={sanitizeAiText(multiCropPlan.soilSummary?.soilType || '')}
                district={multiCropPlan.location?.district || district}
                language={langMeta.code}
              />
            )}
          </div>

          {/* Soil & Land Summary */}
          {multiCropPlan.soilSummary && (
            <div className="kp-card p-4 flex flex-col gap-2">
              <h2 className="text-sm font-bold text-[#111827]">
                {t('plot.soilSummaryTitle')}
              </h2>
              <div className="rounded-xl bg-[#F7F8F4] border border-[#E5E7EB] p-3 flex flex-col gap-1.5 text-xs">
                <p className="font-bold text-[#1B5E20]">
                  {sanitizeAiText(multiCropPlan.soilSummary.soilType)}
                </p>
                <p className="text-[#4B5563] leading-relaxed">
                  {sanitizeAiText(multiCropPlan.soilSummary.moistureAndDrainage)}
                </p>
                <p className="text-[#111827] leading-relaxed">
                  {sanitizeAiText(multiCropPlan.soilSummary.suitability)}
                </p>
              </div>
            </div>
          )}

          {/* 3 Crop Layers with Seed Quantity */}
          {multiCropLayerCards.length > 0 && (
            <div className="kp-card p-4 flex flex-col gap-2.5">
              <h2 className="text-sm font-bold text-[#111827]">
                {t('plot.cropLayersTitle')}
              </h2>
              {multiCropLayerCards.map((item) => {
                if (!item.data) return null;
                return (
                  <div
                    key={item.key}
                    className="rounded-xl border p-3 flex flex-col gap-1.5"
                    style={{ backgroundColor: item.bg, borderColor: item.border }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[11px] font-bold uppercase tracking-wider"
                        style={{ color: item.text }}
                      >
                        {item.badge}
                      </span>
                      {item.data.areaPercent != null && (
                        <span className="px-2 py-0.5 rounded-full bg-[#FFFFFF] border border-[#E5E7EB] text-[10px] font-bold text-[#111827]">
                          {item.data.areaPercent}%
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-bold text-[#111827]">
                      {sanitizeAiText(item.data.cropName || item.data.crop || '')}
                    </p>
                    <div className="flex flex-wrap gap-2 text-[11px] text-[#4B5563]">
                      <span>
                        {t('plot.rowSpacing')}:{' '}
                        <strong className="text-[#111827]">
                          {sanitizeAiText(item.data.rowSpacing)}
                        </strong>
                      </span>
                      <span>•</span>
                      <span>
                        {t('plot.plantSpacing')}:{' '}
                        <strong className="text-[#111827]">
                          {sanitizeAiText(item.data.plantSpacing)}
                        </strong>
                      </span>
                    </div>
                    {item.data.seedQuantityForPlot && (
                      <p className="text-xs font-semibold text-[#1B5E20]">
                        {t('plot.seedQtyLabel')} {sanitizeAiText(item.data.seedQuantityForPlot)}
                      </p>
                    )}
                    {item.data.reason && (
                      <p className="text-xs text-[#4B5563] leading-relaxed">
                        {sanitizeAiText(item.data.reason)}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Sowing Steps */}
          {Array.isArray(multiCropPlan.sowingSteps) && multiCropPlan.sowingSteps.length > 0 && (
            <div className="kp-card p-4 flex flex-col gap-2">
              <h2 className="text-sm font-bold text-[#111827]">
                {t('plot.sowingStepsTitle')}
              </h2>
              <ol className="space-y-2 text-xs text-[#111827] list-decimal pl-4">
                {multiCropPlan.sowingSteps.map((stepText, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {sanitizeAiText(stepText)}
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* Expected Outcome */}
          {multiCropPlan.expectedOutcome && (
            <div className="kp-card p-4 flex flex-col gap-2">
              <h2 className="text-sm font-bold text-[#111827]">
                {t('plot.expectedOutcomeTitle')}
              </h2>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-[#F7F8F4] border border-[#E5E7EB] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#1976D2]">
                    <Droplets className="w-3.5 h-3.5" />
                    <span>{t('plot.waterSavingsLabel')}</span>
                  </div>
                  <p className="text-xs text-[#111827] mt-1 leading-relaxed">
                    {sanitizeAiText(multiCropPlan.expectedOutcome.waterSavings)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F7F8F4] border border-[#E5E7EB] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#1B5E20]">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{t('plot.riskReductionLabel')}</span>
                  </div>
                  <p className="text-xs text-[#111827] mt-1 leading-relaxed">
                    {sanitizeAiText(multiCropPlan.expectedOutcome.riskReduction)}
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* 3. Market-Selected Crop Plan Blueprint (if user selected a crop on /app/market) */}
      {selectedCropPlan && layers?.topLayer ? (
        <>
          <header className="flex items-start justify-between gap-2 pt-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-[#111827] leading-tight">
                  {acres ? `${acres} ${t('plot.planTitleSuffix')}` : t('plot.planTitleSuffix')}
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-[#E8F5E9] border border-[#C8E6C9] text-[11px] font-bold text-[#1B5E20]">
                  {t('plot.offlineReady')}
                </span>
              </div>
              <p className="text-xs text-[#4B5563] mt-0.5">
                {layers.topLayer.crop} + {layers.middleLayer.crop} + {layers.groundLayer.crop}
              </p>
            </div>

            {acres != null && (
              <div className="flex items-center gap-1 rounded-xl bg-[#FFFFFF] border border-[#E5E7EB] p-1 shrink-0">
                <button
                  type="button"
                  onClick={() => updateFarmerAcres(acres - 0.5)}
                  aria-label="Decrease 0.5 acre"
                  className="w-7 h-7 rounded-lg bg-[#F7F8F4] hover:bg-[#E8F5E9] text-[#111827] flex items-center justify-center cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="px-1.5 text-xs font-bold text-[#1B5E20] tabular-nums">
                  {acres} {t('common.acresShort')}
                </span>
                <button
                  type="button"
                  onClick={() => updateFarmerAcres(acres + 0.5)}
                  aria-label="Increase 0.5 acre"
                  className="w-7 h-7 rounded-lg bg-[#F7F8F4] hover:bg-[#E8F5E9] text-[#111827] flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </header>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#4B5563]">
              {soil && (
                <>
                  {t('home.soilType')}: <strong className="text-[#111827]">{soil}</strong>
                </>
              )}
              {budget != null && (
                <>
                  {' '}
                  • ₹<strong className="text-[#111827]">{budget.toLocaleString('en-IN')}</strong>
                </>
              )}
            </span>
            <button
              type="button"
              onClick={handleOptimizeSpacing}
              disabled={optimizing}
              className="px-3 py-1.5 rounded-full border border-[#1B5E20] bg-[#FFFFFF] hover:bg-[#E8F5E9] text-xs font-semibold text-[#1B5E20] flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
            >
              {optimizing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>
                {optimizing ? t('plot.optimizingSpacing') : t('plot.optimizeSpacingBtn')}
              </span>
            </button>
          </div>

          <ErrorBanner
            message={optimizeError}
            onRetry={handleOptimizeSpacing}
            retryLabel={t('common.retry')}
          />

          <PlotSvgBlueprint
            layers={layers}
            acres={acres}
            budget={budget}
            soil={soil}
            district={district}
            language={langMeta.code}
          />

          {timelineSteps.length > 0 && (
            <section className="flex flex-col gap-2.5">
              <div className="flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-[#1B5E20]" />
                <h2 className="text-sm font-bold text-[#111827]">{t('plot.timelineTitle')}</h2>
              </div>

              <div className="flex gap-2.5 overflow-x-auto pb-1 snap-x">
                {timelineSteps.map((item, idx) => (
                  <article
                    key={`${item.day}-${idx}`}
                    className="kp-card p-3.5 min-w-[215px] max-w-[230px] shrink-0 snap-start flex flex-col justify-between"
                  >
                    <div>
                      <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#E8F5E9] text-[#1B5E20] text-[11px] font-bold">
                        {item.day}
                      </span>
                      <h3 className="text-sm font-bold text-[#111827] mt-2 leading-snug">
                        {item.title}
                      </h3>
                      <p className="text-xs text-[#4B5563] mt-1 leading-relaxed">
                        {item.detail}
                      </p>
                    </div>
                  </article>
                ))}
              </div>

              {selectedCropPlan?.intercropBenefit && (
                <div className="kp-card p-3 flex items-start gap-2 text-xs text-[#1B5E20]">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{selectedCropPlan.intercropBenefit}</span>
                </div>
              )}
            </section>
          )}
        </>
      ) : (
        !multiCropPlan && (
          <div className="kp-card p-5 text-center flex flex-col items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-[#E8F5E9] text-[#1B5E20] flex items-center justify-center">
              <Map className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-[#111827]">
              {t('plot.noCropSelectedTitle')}
            </h2>
            <p className="text-xs text-[#4B5563] leading-relaxed">
              {t('plot.noCropSelectedDesc')}
            </p>
            <button
              type="button"
              onClick={() => navigate('/app/market')}
              className="min-h-[44px] px-5 rounded-xl bg-[#1B5E20] text-[#FFFFFF] text-sm font-semibold cursor-pointer"
            >
              {t('plot.openMarketBtn')}
            </button>
          </div>
        )
      )}

      {/* Sticky Bottom #1B5E20 Audio Player Bar */}
      {audioScript && (
        <div className="sticky bottom-20 md:bottom-4 z-20 pt-1 no-print">
          <AudioPlayerBar
            text={audioScript}
            language={langMeta.code}
            title={
              layers?.topLayer?.crop
                ? `${layers.topLayer.crop} • ${t('plot.audioTitle')}`
                : t('plot.audioTitle')
            }
          />
        </div>
      )}
        </div>
      </div>

      <ConfirmModal
        open={Boolean(pendingSaferCrop)}
        language={langMeta.code}
        currentCrop={activeCropForStats || 'None selected'}
        nextCrop={pendingSaferCrop ? sanitizeAiText(pendingSaferCrop.crop) : ''}
        estimatedInputCost={pendingSaferCrop?.estimatedInputCostINR}
        estimatedProfit={pendingSaferCrop?.estimatedProfitPerAcreINR}
        onCancel={() => setPendingSaferCrop(null)}
        onConfirm={handleConfirmSaferSwitch}
      />
    </div>
  );
}
