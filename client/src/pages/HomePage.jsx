import {
  AlertTriangle,
  Camera,
  CloudRain,
  CloudSun,
  Droplets,
  Keyboard,
  Leaf,
  LocateFixed,
  Loader2,
  Map,
  MapPin,
  Mic,
  MicOff,
  Send,
  Square,
  TrendingUp,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ErrorBanner from '../components/ErrorBanner.jsx';
import ExpenseLedgerCard from '../components/ExpenseLedgerCard.jsx';
import WeatherActionCalendar from '../components/WeatherActionCalendar.jsx';
import { useApp } from '../context/AppContext.jsx';
import { getLanguageMeta } from '../data/translations.js';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder.js';
import {
  askAdvisor,
  base64ToAudioUrl,
  fetchDashboard,
  scanLeafPhoto,
  scanSoilPhoto,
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

const MAX_SOIL_FILE_BYTES = 5 * 1024 * 1024;

export default function HomePage() {
  const navigate = useNavigate();
  const {
    farmer,
    language,
    t,
    lastSoilScan,
    setLastSoilScan,
    lastLeafScan,
    setLastLeafScan,
    selectedCropPlan,
    updateFarmerLocation,
  } = useApp();

  const langMeta = getLanguageMeta(language);

  const stateName = farmer?.state || '';
  const district = farmer?.district || '';
  const farmerName = farmer?.name || '';
  const village = farmer?.village || '';
  const landSize = farmer?.landSize ?? null;
  const landUnit = farmer?.landUnit || 'acres';
  const acres = farmer?.acres ?? null;
  const lat = typeof farmer?.lat === 'number' ? farmer.lat : undefined;
  const lon = typeof farmer?.lon === 'number' ? farmer.lon : undefined;

  // Dashboard telemetry state
  const [dashboard, setDashboard] = useState(null);
  const [dashLoading, setDashLoading] = useState(false);
  const [dashError, setDashError] = useState('');
  const [gpsLoading, setGpsLoading] = useState(false);

  // Voice & Ask Advisor state
  const [query, setQuery] = useState('');
  const [showTextInput, setShowTextInput] = useState(false);
  const [askLoading, setAskLoading] = useState(false);
  const [askError, setAskError] = useState('');
  const [answer, setAnswer] = useState('');
  const [interactionId, setInteractionId] = useState(null);

  // Answer TTS playback state
  const [ttsLoading, setTtsLoading] = useState(false);
  const [ttsPlaying, setTtsPlaying] = useState(false);
  const audioRef = useRef(null);
  const audioUrlRef = useRef(null);

  // Soil scan state
  const fileInputRef = useRef(null);
  const [soilLoading, setSoilLoading] = useState(false);
  const [soilError, setSoilError] = useState('');

  // Leaf / pest scan state
  const leafInputRef = useRef(null);
  const [leafLoading, setLeafLoading] = useState(false);
  const [leafError, setLeafError] = useState('');
  const [leafTtsLoading, setLeafTtsLoading] = useState(false);
  const [leafTtsPlaying, setLeafTtsPlaying] = useState(false);

  const loadDashboard = useCallback(
    async (overrideCoords) => {
      const targetLat = overrideCoords?.lat ?? lat;
      const targetLon = overrideCoords?.lon ?? lon;
      const hasLocation =
        Boolean(district) ||
        Boolean(village) ||
        (typeof targetLat === 'number' && typeof targetLon === 'number');

      if (!hasLocation) {
        setDashboard(null);
        setDashLoading(false);
        return;
      }

      setDashLoading(true);
      setDashError('');
      try {
        const data = await fetchDashboard({
          state: stateName || undefined,
          district: district || undefined,
          village: village || undefined,
          lat: targetLat,
          lon: targetLon,
        });
        setDashboard(data);
      } catch (err) {
        setDashboard(null);
        setDashError(err.message || 'Unable to load live Open-Meteo telemetry.');
      } finally {
        setDashLoading(false);
      }
    },
    [stateName, district, village, lat, lon]
  );

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  function handleUseGps() {
    if (!navigator.geolocation) {
      setDashError('GPS geolocation is unavailable in this browser.');
      return;
    }
    setGpsLoading(true);
    setDashError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(5));
        const nextLon = Number(pos.coords.longitude.toFixed(5));
        updateFarmerLocation({ lat: nextLat, lon: nextLon });
        setGpsLoading(false);
        loadDashboard({ lat: nextLat, lon: nextLon });
      },
      (geoErr) => {
        setGpsLoading(false);
        setDashError(geoErr.message || 'Could not read GPS location.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  function stopAnswerAudio() {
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

  const {
    isListening,
    isTranscribing,
    interimText: interimTranscript,
    voiceError: speechError,
    toggleListening: handleVoiceToggle,
    stopListening,
  } = useVoiceRecorder({
    language: langMeta.code,
    onInterim: (spoken) => {
      if (spoken) setQuery(spoken);
    },
    onTranscript: (spoken) => {
      setQuery(spoken);
      submitQuestion(spoken);
    },
  });

  useEffect(() => {
    return () => {
      stopAnswerAudio();
      stopListening();
    };
  }, [stopListening]);

  async function submitQuestion(rawText) {
    const trimmed = (rawText || '').trim();
    if (!trimmed) return;

    stopAnswerAudio();
    setAskError('');
    setAskLoading(true);

    try {
      const result = await askAdvisor({
        query: trimmed,
        language: langMeta.code,
        district,
        soilType: lastSoilScan?.soilType,
        previousInteractionId: interactionId || undefined,
      });
      setAnswer(sanitizeAiText(result.answer || ''));
      if (result.interactionId) {
        setInteractionId(result.interactionId);
      }
    } catch (err) {
      setAskError(err.message || 'Could not reach KrishiPulse advisor.');
    } finally {
      setAskLoading(false);
    }
  }

  async function handleAskSubmit(e) {
    e.preventDefault();
    await submitQuestion(query);
  }

  async function handleListenAnswer() {
    if (!answer) return;
    if (ttsPlaying) {
      stopAnswerAudio();
      return;
    }

    setTtsLoading(true);
    try {
      const res = await synthesizeSpeech({ text: answer, language: langMeta.code });
      const url = base64ToAudioUrl(res.audioBase64, res.mimeType || 'audio/wav');
      stopAnswerAudio();
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => stopAnswerAudio();
      audio.onerror = () => {
        stopAnswerAudio();
        setTtsPlaying(true);
        speakWithBrowserFallback(answer, langMeta.code, {
          onEnd: () => setTtsPlaying(false),
          onError: () => setTtsPlaying(false),
        });
      };
      await audio.play();
      setTtsPlaying(true);
    } catch {
      setTtsPlaying(true);
      speakWithBrowserFallback(answer, langMeta.code, {
        onEnd: () => setTtsPlaying(false),
        onError: () => setTtsPlaying(false),
      });
    } finally {
      setTtsLoading(false);
    }
  }

  async function handleSoilPhotoSelected(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    setSoilError('');

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setSoilError('Please upload a JPEG, PNG, or WebP soil photo.');
      e.target.value = '';
      return;
    }

    if (file.size > MAX_SOIL_FILE_BYTES) {
      setSoilError('Photo exceeds 5MB limit. Choose a smaller image.');
      e.target.value = '';
      return;
    }

    setSoilLoading(true);
    try {
      const [thumbnailUrl, scanResult] = await Promise.all([
        createThumbnailDataUrl(file, 360),
        scanSoilPhoto({
          file,
          district,
          language: langMeta.code,
        }),
      ]);

      setLastSoilScan({
        imagePreviewUrl: thumbnailUrl,
        soilType: sanitizeAiText(scanResult.soilType),
        pH: scanResult.pH,
        nitrogen: sanitizeAiText(scanResult.nitrogen),
        status: sanitizeAiText(scanResult.status),
        recommendations: Array.isArray(scanResult.recommendations)
          ? scanResult.recommendations.map(sanitizeAiText)
          : [],
        suitableCrops: Array.isArray(scanResult.suitableCrops)
          ? scanResult.suitableCrops.map(sanitizeAiText)
          : [],
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      setSoilError(err.message || 'Soil scan failed. Please retry.');
    } finally {
      setSoilLoading(false);
      e.target.value = '';
    }
  }

  async function handleLeafPhotoSelected(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    setLeafError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setLeafError('Please upload a JPEG, PNG, or WebP leaf/pest photo.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_SOIL_FILE_BYTES) {
      setLeafError('Photo exceeds 5MB limit. Choose a smaller image.');
      e.target.value = '';
      return;
    }

    setLeafLoading(true);
    try {
      const [thumbnailUrl, leafResult] = await Promise.all([
        createThumbnailDataUrl(file, 360),
        scanLeafPhoto({
          file,
          district,
          cropName: selectedCropPlan?.mainCrop || selectedCropPlan?.crop || undefined,
          language: langMeta.code,
        }),
      ]);

      setLastLeafScan({
        imagePreviewUrl: thumbnailUrl,
        cropDetected: sanitizeAiText(leafResult.cropDetected),
        issueName: sanitizeAiText(leafResult.issueName),
        severity: sanitizeAiText(leafResult.severity),
        symptomsObserved: sanitizeAiText(leafResult.symptomsObserved),
        organicTreatment: sanitizeAiText(leafResult.organicTreatment),
        chemicalTreatment: sanitizeAiText(leafResult.chemicalTreatment),
        dosageForPlot: sanitizeAiText(leafResult.dosageForPlot),
        safeWaitDays: sanitizeAiText(leafResult.safeWaitDays),
        preventiveSteps: Array.isArray(leafResult.preventiveSteps)
          ? leafResult.preventiveSteps.map(sanitizeAiText)
          : [],
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      setLeafError(err.message || 'Leaf diagnosis failed. Please retry.');
    } finally {
      setLeafLoading(false);
      e.target.value = '';
    }
  }

  async function handleListenLeafDiagnosis() {
    if (!lastLeafScan) return;
    if (leafTtsPlaying) {
      stopAnswerAudio();
      setLeafTtsPlaying(false);
      return;
    }

    const script = [
      `${lastLeafScan.cropDetected}: ${lastLeafScan.issueName}.`,
      lastLeafScan.symptomsObserved,
      `${t('leaf.organicLabel')}: ${lastLeafScan.organicTreatment}.`,
      `${t('leaf.dosageLabel')}: ${lastLeafScan.dosageForPlot}.`,
    ]
      .filter(Boolean)
      .join(' ');

    setLeafTtsLoading(true);
    const cacheKey = `${langMeta.code}::leaf::${script}`;
    try {
      let audioRes = null;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        audioRes = await getCachedTtsAudio(cacheKey);
      }
      if (!audioRes) {
        try {
          audioRes = await synthesizeSpeech({ text: script, language: langMeta.code });
          await setCachedTtsAudio(cacheKey, audioRes);
        } catch (err) {
          const cached = await getCachedTtsAudio(cacheKey);
          if (!cached) throw err;
          audioRes = cached;
        }
      }

      const url = base64ToAudioUrl(audioRes.audioBase64, audioRes.mimeType || 'audio/wav');
      stopAnswerAudio();
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        stopAnswerAudio();
        setLeafTtsPlaying(false);
      };
      audio.onerror = () => {
        stopAnswerAudio();
        setLeafTtsPlaying(true);
        speakWithBrowserFallback(script, langMeta.code, {
          onEnd: () => setLeafTtsPlaying(false),
          onError: () => setLeafTtsPlaying(false),
        });
      };
      await audio.play();
      setLeafTtsPlaying(true);
    } catch {
      setLeafTtsPlaying(true);
      speakWithBrowserFallback(script, langMeta.code, {
        onEnd: () => setLeafTtsPlaying(false),
        onError: () => setLeafTtsPlaying(false),
      });
    } finally {
      setLeafTtsLoading(false);
    }
  }

  return (
    <div className="px-4 md:px-6 pt-5 pb-6 flex flex-col gap-5">
      {/* Greeting Header + Use My GPS button */}
      <section aria-label="Farmer greeting" className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl md:text-2xl font-bold tracking-tight text-[#111827] truncate">
            {farmerName ? `${t('home.greeting')}, ${farmerName}` : t('home.greeting')}
          </h1>
          <p className="text-xs font-medium text-[#4B5563] mt-1 flex items-center gap-1.5 truncate">
            <MapPin className="w-3.5 h-3.5 text-[#1B5E20] shrink-0" />
            <span className="truncate kp-tabular">
              {[village, district, stateName].filter(Boolean).join(', ') || t('home.locationNotSet')}
              {landSize != null
                ? ` • ${landSize} ${
                    landUnit === 'guntas'
                      ? t('common.unitGuntas')
                      : landUnit === 'hectares'
                      ? t('common.unitHectares')
                      : t('common.unitAcres')
                  }`
                : acres != null
                ? ` • ${acres} ${t('home.acresLabel')}`
                : ''}
              {farmer?.budget != null
                ? ` • ₹${Number(farmer.budget).toLocaleString('en-IN')}`
                : ''}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={handleUseGps}
          disabled={gpsLoading}
          className={`px-3 py-1.5 rounded-full border text-[11px] font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
            typeof lat === 'number' && typeof lon === 'number'
              ? 'bg-[#E8F5E9] border-[#C8E6C9] text-[#1B5E20]'
              : 'bg-[#FFFFFF] border-[#E3E6DE] hover:border-[#1B5E20] text-[#1B5E20]'
          }`}
        >
          {gpsLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <LocateFixed className="w-3.5 h-3.5" />
          )}
          <span>
            {typeof lat === 'number' && typeof lon === 'number'
              ? t('onboarding.gpsLocked')
              : t('onboarding.useGpsBtn')}
          </span>
        </button>
      </section>

      {/* 3 Live Status Chips from GET /api/dashboard */}
      <section aria-label="Farm telemetry status">
        {dashError && (
          <div className="mb-2.5">
            <ErrorBanner
              message={dashError}
              onRetry={loadDashboard}
              retryLabel={t('common.retry')}
            />
          </div>
        )}

        <div className="grid grid-cols-3 gap-2.5 md:gap-3.5">
          {/* Weather */}
          <div className="kp-card p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                {t('home.weatherLabel')}
              </span>
              <span className="w-6 h-6 rounded-lg bg-[#E8F5E9] flex items-center justify-center shrink-0">
                <CloudSun className="w-3.5 h-3.5 text-[#1B5E20]" />
              </span>
            </div>
            {dashLoading ? (
              <div className="mt-2.5 space-y-1.5">
                <div className="h-5 w-12 rounded bg-[#E5E7EB] animate-pulse" />
                <div className="h-3 w-16 rounded bg-[#F3F4F6] animate-pulse" />
              </div>
            ) : (
              <div className="mt-2.5">
                <p className="text-lg md:text-xl font-bold text-[#111827] leading-none kp-tabular">
                  {typeof dashboard?.weather?.tempC === 'number'
                    ? `${dashboard.weather.tempC}°C`
                    : '—'}
                </p>
                <p className="text-[11px] text-[#4B5563] mt-1.5 truncate">
                  {dashboard?.weather?.condition || t('onboarding.useGpsBtn')}
                </p>
              </div>
            )}
          </div>

          {/* Soil Moisture */}
          <div className="kp-card p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280] truncate">
                {t('home.moistureLabel')}
              </span>
              <span className="w-6 h-6 rounded-lg bg-[#E3F2FD] flex items-center justify-center shrink-0">
                <Droplets className="w-3.5 h-3.5 text-[#1976D2]" />
              </span>
            </div>
            {dashLoading ? (
              <div className="mt-2.5 space-y-1.5">
                <div className="h-5 w-12 rounded bg-[#E5E7EB] animate-pulse" />
                <div className="h-3 w-14 rounded bg-[#F3F4F6] animate-pulse" />
              </div>
            ) : (
              <div className="mt-2.5">
                <p className="text-lg md:text-xl font-bold text-[#111827] leading-none kp-tabular">
                  {typeof dashboard?.soilMoisture?.percentage === 'number'
                    ? `${dashboard.soilMoisture.percentage}%`
                    : '—'}
                </p>
                <p className="text-[11px] text-[#1B5E20] font-semibold mt-1.5 truncate">
                  {dashboard?.soilMoisture?.status || t('onboarding.useGpsBtn')}
                </p>
              </div>
            )}
          </div>

          {/* Live Humidity & Rain Forecast (Open-Meteo) */}
          <div className="kp-card p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280] truncate">
                {t('home.humidityLabel')}
              </span>
              <span className="w-6 h-6 rounded-lg bg-[#E8F5E9] flex items-center justify-center shrink-0">
                <CloudRain className="w-3.5 h-3.5 text-[#1B5E20]" />
              </span>
            </div>
            {dashLoading ? (
              <div className="mt-2.5 space-y-1.5">
                <div className="h-5 w-12 rounded bg-[#E5E7EB] animate-pulse" />
                <div className="h-3 w-14 rounded bg-[#F3F4F6] animate-pulse" />
              </div>
            ) : (
              <div className="mt-2.5">
                <p className="text-lg md:text-xl font-bold text-[#111827] leading-none kp-tabular">
                  {typeof dashboard?.weather?.humidity === 'number'
                    ? `${dashboard.weather.humidity}%`
                    : '—'}
                </p>
                <p className="text-[11px] text-[#1B5E20] font-semibold mt-1.5 truncate">
                  {dashboard?.humidityRain?.status || t('onboarding.useGpsBtn')}
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Monsoon-Delay / Heavy Rain Pivot Alert Banner */}
      {(dashboard?.monsoonAlert?.status === 'Delayed Rain' ||
        dashboard?.monsoonAlert?.status === 'Heavy Rain') && (
        <section className="kp-alert-card p-4 flex flex-col gap-2.5" aria-label="Monsoon alert">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-[#D84315] shrink-0" />
              <p className="text-xs font-bold text-[#8E2A0B] truncate">
                {dashboard.monsoonAlert.status === 'Delayed Rain'
                  ? t('home.monsoonDelayedTitle')
                  : t('home.monsoonHeavyTitle')}
              </p>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-[#FFFFFF] border border-[#F5C5A3] text-[11px] font-bold text-[#D84315] shrink-0 kp-tabular">
              {t('home.rainfall14dLabel')} {dashboard.monsoonAlert.rainfall14dMm} mm
            </span>
          </div>
          <p className="text-xs text-[#5E240E] leading-relaxed">
            {dashboard.monsoonAlert.advice}
          </p>
          <button
            type="button"
            onClick={() => navigate('/app/plot')}
            className="self-start px-3 py-1.5 rounded-lg bg-[#FFFFFF] border border-[#D84315] text-xs font-bold text-[#D84315] hover:bg-[#FFF8F3] cursor-pointer transition-colors"
          >
            {t('home.monsoonPlanBtn')}
          </button>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 flex flex-col gap-5">
          {/* Center "Ask KrishiPulse" White Hero Card */}
          <section className="kp-card p-5 md:p-6 flex flex-col items-center text-center">
        <h2 className="text-base font-bold text-[#111827]">{t('home.askTitle')}</h2>
        <p className="text-xs text-[#4B5563] mt-0.5">{t('home.askSubtitle')}</p>

        {/* Large solid #1B5E20 circular microphone button */}
        <button
          type="button"
          onClick={handleVoiceToggle}
          disabled={isTranscribing}
          aria-label={isListening ? t('home.listening') : t('home.tapToSpeak')}
          className={`mt-5 w-20 h-20 rounded-full flex items-center justify-center transition-all cursor-pointer disabled:opacity-65 ${
            isListening
              ? 'bg-[#D84315] text-[#FFFFFF] ring-8 ring-[#FCEAE3]'
              : 'bg-[#1B5E20] text-[#FFFFFF] hover:bg-[#154A19] ring-8 ring-[#E8F5E9] hover:ring-[#D7EED9]'
          }`}
        >
          {isTranscribing ? (
            <Loader2 className="w-8 h-8 animate-spin" />
          ) : isListening ? (
            <MicOff className="w-8 h-8" />
          ) : (
            <Mic className="w-8 h-8" />
          )}
        </button>

        {/* Waveform + Live Transcript Preview */}
        {isTranscribing ? (
          <p className="mt-3 text-xs font-semibold text-[#1B5E20]">{t('home.transcribing')}</p>
        ) : isListening ? (
          <div className="mt-3 w-full flex flex-col items-center gap-2">
            <div className="flex items-center justify-center gap-1.5 h-6" aria-hidden="true">
              {[0, 0.15, 0.3, 0.45, 0.2].map((delay, idx) => (
                <span
                  key={idx}
                  className="w-1 h-5 rounded-full bg-[#1B5E20] kp-wave-bar"
                  style={{ animationDelay: `${delay}s` }}
                />
              ))}
            </div>
            <p className="text-xs font-semibold text-[#D84315]">{t('home.listening')}</p>
            {(interimTranscript || query) && (
              <p className="w-full rounded-xl bg-[#F7F8F4] border border-[#E5E7EB] px-3 py-2 text-xs text-[#111827]">
                {interimTranscript || query}
              </p>
            )}
          </div>
        ) : (
          <p className="mt-2.5 text-xs font-semibold text-[#1B5E20]">
            {t('home.tapToSpeak')} ({langMeta.label})
          </p>
        )}

        {/* Collapsible text input toggle */}
        <button
          type="button"
          onClick={() => setShowTextInput((prev) => !prev)}
          className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#4B5563] hover:text-[#1B5E20] cursor-pointer"
        >
          <Keyboard className="w-3.5 h-3.5" />
          <span>{showTextInput ? t('home.hideInput') : t('home.typeQuestion')}</span>
        </button>

        {showTextInput && (
          <form onSubmit={handleAskSubmit} className="mt-3 w-full flex items-center gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('home.askPlaceholder')}
              className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-[#D1D5DB] bg-[#F7F8F4] focus:bg-[#FFFFFF] focus:border-[#1B5E20] text-sm text-[#111827] outline-none"
            />
            <button
              type="submit"
              disabled={askLoading || !query.trim()}
              aria-label="Send question"
              className="w-11 h-11 rounded-xl bg-[#1B5E20] text-[#FFFFFF] flex items-center justify-center shrink-0 hover:bg-[#154A19] transition-colors cursor-pointer disabled:opacity-45"
            >
              {askLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </form>
        )}

        {speechError && (
          <p className="mt-2.5 text-xs font-medium text-[#D84315]">{speechError}</p>
        )}

        {askLoading && !showTextInput && (
          <div className="mt-3 flex items-center gap-2 text-xs font-semibold text-[#1B5E20]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{t('common.loading')}</span>
          </div>
        )}

        {askError && (
          <div className="mt-3 w-full text-left">
            <ErrorBanner
              message={askError}
              onRetry={() => submitQuestion(query)}
              retryLabel={t('common.retry')}
            />
          </div>
        )}

        {/* Sanitized AI Response Card */}
        {answer && (
          <div className="mt-4 w-full text-left rounded-2xl bg-[#F7F8F4] border border-[#E5E7EB] p-3.5">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#1B5E20]">
                {t('home.advisorReply')}
              </span>
              <button
                type="button"
                onClick={handleListenAnswer}
                disabled={ttsLoading}
                className="px-3 py-1 rounded-full bg-[#FFFFFF] border border-[#E5E7EB] text-xs font-semibold text-[#1B5E20] flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                {ttsLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : ttsPlaying ? (
                  <Square className="w-3 h-3 fill-current text-[#D84315]" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
                <span>{ttsPlaying ? t('common.stop') : t('common.playAudio')}</span>
              </button>
            </div>
            <p className="text-sm text-[#111827] whitespace-pre-line leading-relaxed">
              {answer}
            </p>
          </div>
        )}

        {/* Action Buttons: Scan Soil Photo, Scan Leaf / Pest & Mandi Rates */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleSoilPhotoSelected}
          className="hidden"
        />
        <input
          ref={leafInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleLeafPhotoSelected}
          className="hidden"
        />

        <div className="mt-5 w-full grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            disabled={soilLoading}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[46px] px-3 rounded-xl border border-[#C8E6C9] bg-[#F4F9F4] text-[#1B5E20] text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-[#E8F5E9] hover:border-[#1B5E20] transition-colors cursor-pointer disabled:opacity-60"
          >
            {soilLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t('home.scanningSoil')}</span>
              </>
            ) : (
              <>
                <Camera className="w-4 h-4" />
                <span>{t('home.scanSoilBtn')}</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={leafLoading}
            onClick={() => leafInputRef.current?.click()}
            className="min-h-[46px] px-3 rounded-xl border border-[#C8E6C9] bg-[#F4F9F4] text-[#1B5E20] text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-[#E8F5E9] hover:border-[#1B5E20] transition-colors cursor-pointer disabled:opacity-60"
          >
            {leafLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t('leaf.scanning')}</span>
              </>
            ) : (
              <>
                <Leaf className="w-4 h-4" />
                <span>{t('leaf.scanBtn')}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => navigate('/app/market')}
            className="col-span-2 sm:col-span-1 min-h-[46px] px-3 rounded-xl border border-[#E3E6DE] bg-[#FFFFFF] text-[#111827] text-xs font-bold flex items-center justify-center gap-1.5 hover:border-[#1B5E20] hover:bg-[#FAFBF8] transition-colors cursor-pointer"
          >
            <TrendingUp className="w-4 h-4 text-[#1B5E20]" />
            <span>{t('home.mandiRatesBtn')}</span>
          </button>
        </div>
          </section>

          {/* 7-Day Live Weather Irrigation & Spray Calendar */}
          <WeatherActionCalendar schedule={dashboard?.dailySchedule || []} />
        </div>

        <div className="lg:col-span-5 flex flex-col gap-5">
          {/* Shortcut: Plan My Land (Photo + Size) */}
      <button
        type="button"
        onClick={() => navigate('/app/plot')}
        className="kp-card kp-card-interactive p-4 flex items-center gap-3.5 text-left cursor-pointer"
      >
        <div className="w-10 h-10 rounded-xl bg-[#E8F5E9] text-[#1B5E20] flex items-center justify-center shrink-0">
          <Map className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-[#111827] truncate">
            {t('home.planMyLandBtn')}
          </p>
          <p className="text-xs text-[#4B5563] mt-0.5 line-clamp-2">
            {t('home.planMyLandSub')}
          </p>
        </div>
      </button>

      {leafError && (
        <ErrorBanner
          message={leafError}
          onRetry={() => leafInputRef.current?.click()}
          retryLabel={t('common.retry')}
        />
      )}

      {/* Leaf & Pest Doctor Result Card */}
      {lastLeafScan && (
        <section className="kp-card p-4 flex flex-col gap-2.5" aria-label="Leaf and pest diagnosis">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Leaf className="w-4 h-4 text-[#1B5E20] shrink-0" />
              <h2 className="text-sm font-bold text-[#111827] truncate">{t('leaf.lastTitle')}</h2>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  lastLeafScan.severity === 'Healthy'
                    ? 'bg-[#E8F5E9] text-[#1B5E20]'
                    : lastLeafScan.severity === 'Urgent'
                      ? 'bg-[#FFF3E0] border border-[#F5C5A3] text-[#D84315]'
                      : 'bg-[#FFF3E0] text-[#8E5B0B]'
                }`}
              >
                {lastLeafScan.severity}
              </span>
              <button
                type="button"
                onClick={handleListenLeafDiagnosis}
                disabled={leafTtsLoading}
                className="px-2.5 py-1 rounded-full bg-[#F7F8F4] border border-[#E5E7EB] text-[11px] font-semibold text-[#1B5E20] flex items-center gap-1 cursor-pointer"
              >
                {leafTtsLoading ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : leafTtsPlaying ? (
                  <Square className="w-2.5 h-2.5 fill-current text-[#D84315]" />
                ) : (
                  <Volume2 className="w-3 h-3" />
                )}
                <span>{leafTtsPlaying ? t('common.stop') : t('common.listen')}</span>
              </button>
            </div>
          </div>

          <div className="flex items-start gap-3">
            {lastLeafScan.imagePreviewUrl && (
              <img
                src={lastLeafScan.imagePreviewUrl}
                alt="Leaf diagnosis thumbnail"
                className="w-16 h-16 rounded-xl object-cover border border-[#E5E7EB] shrink-0"
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-[#111827]">
                {lastLeafScan.cropDetected} — {lastLeafScan.issueName}
              </p>
              <p className="text-xs text-[#4B5563] mt-0.5 leading-relaxed">
                {lastLeafScan.symptomsObserved}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-[#F7F8F4] border border-[#E5E7EB] p-2.5 text-xs flex flex-col gap-1.5">
            <p className="text-[#111827]">
              <strong className="text-[#1B5E20]">{t('leaf.organicLabel')}:</strong>{' '}
              {lastLeafScan.organicTreatment}
            </p>
            <p className="text-[#4B5563]">
              <strong>{t('leaf.chemicalLabel')}:</strong> {lastLeafScan.chemicalTreatment}
            </p>
            <p className="text-[#111827]">
              <strong>{t('leaf.dosageLabel')}:</strong> {lastLeafScan.dosageForPlot}
            </p>
            <p className="text-[11px] text-[#8E5B0B] font-semibold">
              {t('leaf.waitLabel')} {lastLeafScan.safeWaitDays}
            </p>
          </div>
        </section>
      )}

      {soilError && (
        <ErrorBanner
          message={soilError}
          onRetry={() => fileInputRef.current?.click()}
          retryLabel={t('common.retry')}
        />
      )}

      {/* Last Soil Scan Card */}
      {lastSoilScan && (
        <section className="kp-card p-4" aria-label="Last soil scan">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-bold text-[#111827]">{t('home.lastSoilScan')}</h2>
            <span className="px-2.5 py-0.5 rounded-full bg-[#E8F5E9] text-[#1B5E20] text-[11px] font-bold">
              {lastSoilScan.status}
            </span>
          </div>

          <div className="flex items-start gap-3">
            {lastSoilScan.imagePreviewUrl && (
              <img
                src={lastSoilScan.imagePreviewUrl}
                alt="Soil sample thumbnail"
                className="w-20 h-20 rounded-xl object-cover border border-[#E5E7EB] shrink-0"
              />
            )}

            <div className="flex-1 grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-[#F7F8F4] border border-[#E5E7EB] p-2">
                <p className="text-[10px] font-semibold text-[#4B5563]">
                  {t('home.soilType')}
                </p>
                <p className="text-xs font-bold text-[#111827] mt-0.5 break-words">
                  {lastSoilScan.soilType}
                </p>
              </div>
              <div className="rounded-xl bg-[#F7F8F4] border border-[#E5E7EB] p-2">
                <p className="text-[10px] font-semibold text-[#4B5563]">
                  {t('home.phLabel')}
                </p>
                <p className="text-xs font-bold text-[#1B5E20] mt-0.5">
                  {lastSoilScan.pH}
                </p>
              </div>
              <div className="rounded-xl bg-[#F7F8F4] border border-[#E5E7EB] p-2">
                <p className="text-[10px] font-semibold text-[#4B5563]">
                  {t('home.nitrogenLabel')}
                </p>
                <p className="text-xs font-bold text-[#111827] mt-0.5">
                  {lastSoilScan.nitrogen}
                </p>
              </div>
            </div>
          </div>

          {Array.isArray(lastSoilScan.recommendations) &&
            lastSoilScan.recommendations.length > 0 && (
              <ul className="mt-3 space-y-1 text-xs text-[#4B5563] list-disc pl-4">
                {lastSoilScan.recommendations.slice(0, 3).map((rec, idx) => (
                  <li key={idx}>{rec}</li>
                ))}
              </ul>
            )}
        </section>
      )}

      {/* Voice-First Expense & Budget Ledger */}
      <ExpenseLedgerCard />
        </div>
      </div>
    </div>
  );
}
