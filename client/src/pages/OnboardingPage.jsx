import {
  CheckCircle2,
  LocateFixed,
  Loader2,
  LogIn,
  MapPin,
  Mic,
  MicOff,
  Sprout,
  UserPlus,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ErrorBanner from '../components/ErrorBanner.jsx';
import LandSizeField from '../components/LandSizeField.jsx';
import LanguageSwitcherPill from '../components/LanguageSwitcherPill.jsx';
import LeafPulseLogo from '../components/LeafPulseLogo.jsx';
import MobileShell from '../components/MobileShell.jsx';
import { useApp } from '../context/AppContext.jsx';
import {
  convertLandToAcres,
  getDefaultStateForLanguage,
  getDistrictsForState,
  getStatesForLanguage,
  matchStateAndDistrict,
} from '../data/regions.js';
import { getLanguageMeta, LANGUAGE_CHIPS } from '../data/translations.js';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder.js';
import {
  fetchFarmerProfile,
  parseFarmerVoice,
  saveFarmerProfile,
} from '../services/api.js';

export default function OnboardingPage() {
  const navigate = useNavigate();
  const { farmer, language, t, setLanguage, setFarmerProfile } = useApp();
  const langMeta = getLanguageMeta(language);

  const initialState = farmer?.state || getDefaultStateForLanguage(langMeta.code) || 'Karnataka';
  const [mode, setMode] = useState('signup'); // 'signup' | 'login'
  const [form, setForm] = useState({
    name: farmer?.name || '',
    village: farmer?.village || '',
    taluk: farmer?.taluk || '',
    state: initialState,
    district: farmer?.district || '',
    landSize:
      farmer?.landSize != null
        ? String(farmer.landSize)
        : farmer?.acres != null
        ? String(farmer.acres)
        : '',
    landUnit: farmer?.landUnit || 'acres',
    budget: farmer?.budget != null ? String(farmer.budget) : '',
    lat: typeof farmer?.lat === 'number' ? farmer.lat : null,
    lon: typeof farmer?.lon === 'number' ? farmer.lon : null,
  });
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [voiceParsing, setVoiceParsing] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceNotice, setVoiceNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    const preferredState = getDefaultStateForLanguage(langMeta.code);
    if (!preferredState) return;
    setForm((prev) => {
      if (prev.district) return prev;
      return { ...prev, state: preferredState };
    });
  }, [langMeta.code]);

  function updateField(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function handleStateChange(nextState) {
    const districtsInState = getDistrictsForState(nextState);
    setForm((prev) => ({
      ...prev,
      state: nextState,
      district: districtsInState.includes(prev.district) ? prev.district : '',
    }));
  }

  async function extractAndApplyVoice(transcript) {
    const cleanTranscript = (transcript || '').trim();
    if (!cleanTranscript) return;

    setVoiceParsing(true);
    setVoiceError('');
    setVoiceNotice('');

    try {
      const result = await parseFarmerVoice({
        transcript: cleanTranscript,
        language: langMeta.code,
      });
      const fields = result?.fields || {};
      const matched = matchStateAndDistrict(fields.state, fields.district);

      setForm((prev) => ({
        ...prev,
        name: fields.name || prev.name,
        village: fields.village || prev.village,
        taluk: fields.taluk || prev.taluk,
        state: matched.state || prev.state,
        district: matched.district || prev.district,
        landSize:
          fields.landSize != null
            ? String(fields.landSize)
            : fields.acres != null
            ? String(fields.acres)
            : prev.landSize,
        landUnit: fields.landUnit || prev.landUnit,
        budget: fields.budget != null ? String(fields.budget) : prev.budget,
      }));

      setVoiceNotice(t('onboarding.voiceFilled'));
    } catch (err) {
      setVoiceError(err.message || 'Could not extract details from speech. Please edit manually.');
    } finally {
      setVoiceParsing(false);
    }
  }

  const {
    isListening,
    isTranscribing,
    voiceError,
    setVoiceError,
    toggleListening,
  } = useVoiceRecorder({
    language: langMeta.code,
    onInterim: (spoken) => {
      setVoiceTranscript(spoken);
    },
    onTranscript: (spoken) => {
      setVoiceTranscript(spoken);
      extractAndApplyVoice(spoken);
    },
  });

  function handleVoiceOnboarding() {
    setVoiceError('');
    setVoiceNotice('');
    if (!isListening) {
      setVoiceTranscript('');
    }
    toggleListening();
  }

  function handleCaptureGps() {
    setGpsError('');
    if (!navigator.geolocation) {
      setGpsError('GPS geolocation is not supported on this browser.');
      return;
    }

    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setForm((prev) => ({
          ...prev,
          lat: Number(position.coords.latitude.toFixed(5)),
          lon: Number(position.coords.longitude.toFixed(5)),
        }));
        setGpsLoading(false);
      },
      (geoErr) => {
        setGpsError(geoErr.message || 'Unable to read GPS location.');
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function handleSignUpSubmit(e) {
    e?.preventDefault();
    setError('');
    setStatusMessage('');

    const numericLandSize = Number(form.landSize);
    const computedAcres = convertLandToAcres(numericLandSize, form.landUnit);
    const numericBudget = Number(form.budget);

    if (
      !form.name.trim() ||
      !form.village.trim() ||
      !form.taluk.trim() ||
      !form.state ||
      !form.district
    ) {
      setError(t('onboarding.missingFieldsErr'));
      return;
    }
    if (!Number.isFinite(numericLandSize) || numericLandSize <= 0 || !computedAcres) {
      setError(t('onboarding.invalidLandErr'));
      return;
    }
    if (!Number.isFinite(numericBudget) || numericBudget < 0) {
      setError(t('onboarding.invalidBudgetErr'));
      return;
    }

    setLoading(true);
    try {
      const payload = {
        name: form.name.trim(),
        village: form.village.trim(),
        taluk: form.taluk.trim(),
        state: form.state,
        district: form.district,
        landSize: numericLandSize,
        landUnit: form.landUnit,
        acres: computedAcres,
        budget: numericBudget,
        language: langMeta.code,
      };
      if (typeof form.lat === 'number' && typeof form.lon === 'number') {
        payload.lat = form.lat;
        payload.lon = form.lon;
      }

      const response = await saveFarmerProfile(payload);
      setFarmerProfile(response.profile);
      navigate('/guide', { replace: true });
    } catch (err) {
      if (err.status === 401) {
        setError('OTP session expired. Please verify your mobile number first.');
      } else {
        setError(err.message || 'Could not save farmer profile.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleLoginLookup() {
    setError('');
    setStatusMessage('');
    setLoading(true);
    try {
      const response = await fetchFarmerProfile();
      if (response?.profile) {
        setFarmerProfile(response.profile);
        setStatusMessage(`Welcome back, ${response.profile.name}!`);
        setTimeout(() => {
          navigate('/app/home', { replace: true });
        }, 450);
      }
    } catch (err) {
      if (err.status === 401) {
        navigate('/verify');
        return;
      }
      setError(
        err.status === 404
          ? 'No saved profile found for this phone number yet. Switch to Sign Up to create one.'
          : err.message || 'Unable to load your profile.'
      );
    } finally {
      setLoading(false);
    }
  }

  const hasGps = typeof form.lat === 'number' && typeof form.lon === 'number';
  const prioritizedStates = getStatesForLanguage(langMeta.code);
  const availableDistricts = getDistrictsForState(form.state);

  return (
    <MobileShell wide className="px-5 md:px-7 py-6">
      {/* Top bar: Logo left, Language pill + Step 2 of 3 pill right */}
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <LeafPulseLogo size={38} />
          <div className="min-w-0">
            <p className="text-base font-bold text-[#1B5E20] leading-tight">KrishiPulse</p>
            <p className="text-[11px] text-[#4B5563] truncate">
              {farmer?.phone ? farmer.phone : t('onboarding.subtitle')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <LanguageSwitcherPill compact />
          <span className="px-2.5 py-1 rounded-full bg-[#E8F5E9] border border-[#C8E6C9] text-[11px] font-semibold text-[#1B5E20]">
            {t('onboarding.stepPill')}
          </span>
        </div>
      </header>

      {/* Segmented pill toggle: Sign Up | Log In */}
      <div
        className="mt-5 p-1 rounded-full bg-[#FFFFFF] border border-[#E5E7EB] grid grid-cols-2 gap-1"
        role="tablist"
        aria-label="Account mode"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'signup'}
          onClick={() => {
            setMode('signup');
            setError('');
          }}
          className={`min-h-[42px] rounded-full text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
            mode === 'signup'
              ? 'bg-[#1B5E20] text-[#FFFFFF]'
              : 'text-[#4B5563] hover:bg-[#F7F8F4]'
          }`}
        >
          <UserPlus className="w-4 h-4" />
          <span>{t('onboarding.signUp')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          onClick={() => {
            setMode('login');
            setError('');
          }}
          className={`min-h-[42px] rounded-full text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
            mode === 'login'
              ? 'bg-[#1B5E20] text-[#FFFFFF]'
              : 'text-[#4B5563] hover:bg-[#F7F8F4]'
          }`}
        >
          <LogIn className="w-4 h-4" />
          <span>{t('onboarding.logIn')}</span>
        </button>
      </div>

      {mode === 'signup' ? (
        <div className="kp-card p-5 mt-4">
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="flex items-center gap-2">
              <Sprout className="w-4 h-4 text-[#1B5E20]" />
              <h1 className="text-lg font-bold text-[#111827]">{t('onboarding.formTitle')}</h1>
            </div>
          </div>
          <p className="text-xs text-[#4B5563] mb-4">{t('onboarding.formSubtitle')}</p>

          {/* Language selector + Zero-Typing Voice Onboarding Hero Button */}
          <div className="rounded-2xl bg-[#F7F8F4] border border-[#E5E7EB] p-3.5 mb-4 flex flex-col gap-2.5">
            <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Voice language">
              {LANGUAGE_CHIPS.map((chip) => {
                const selected = langMeta.code === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setLanguage(chip.id)}
                    className={`py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#1B5E20] text-[#FFFFFF] border-[#1B5E20]'
                        : 'bg-[#FFFFFF] text-[#111827] border-[#E5E7EB]'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleVoiceOnboarding}
              disabled={voiceParsing || isTranscribing}
              className={`w-full min-h-[48px] px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ${
                isListening
                  ? 'bg-[#D84315] text-[#FFFFFF]'
                  : 'bg-[#1B5E20] text-[#FFFFFF] hover:bg-[#154A19]'
              }`}
            >
              {isTranscribing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t('home.transcribing')}</span>
                </>
              ) : voiceParsing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t('onboarding.parsingVoice')}</span>
                </>
              ) : isListening ? (
                <>
                  <MicOff className="w-4 h-4" />
                  <span>{t('common.stop')}</span>
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4" />
                  <span>{t('onboarding.speakDetailsBtn')}</span>
                </>
              )}
            </button>

            {isListening && (
              <p className="text-[11px] font-semibold text-[#D84315] text-center">
                {t('onboarding.listeningDetails')}
              </p>
            )}

            {voiceTranscript && (
              <p className="rounded-xl bg-[#FFFFFF] border border-[#E5E7EB] px-3 py-2 text-xs text-[#111827]">
                “{voiceTranscript}”
              </p>
            )}

            {voiceNotice && (
              <div className="rounded-xl bg-[#E8F5E9] border border-[#C8E6C9] px-3 py-2 text-xs font-semibold text-[#1B5E20] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{voiceNotice}</span>
              </div>
            )}

            {voiceError && (
              <ErrorBanner
                message={voiceError}
                onRetry={
                  voiceTranscript ? () => extractAndApplyVoice(voiceTranscript) : undefined
                }
                retryLabel={t('common.retry')}
              />
            )}
          </div>

          <form onSubmit={handleSignUpSubmit} className="flex flex-col gap-3.5">
            <div>
              <label htmlFor="farmer-name" className="block text-xs font-semibold text-[#4B5563] mb-1.5">
                {t('onboarding.nameLabel')}
              </label>
              <input
                id="farmer-name"
                type="text"
                required
                placeholder={t('onboarding.namePlaceholder')}
                value={form.name}
                onChange={(e) => updateField('name', e.target.value)}
                className="w-full min-h-[46px] px-3.5 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-sm font-medium text-[#111827] outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="farmer-village" className="block text-xs font-semibold text-[#4B5563] mb-1.5">
                  {t('onboarding.villageLabel')}
                </label>
                <input
                  id="farmer-village"
                  type="text"
                  required
                  placeholder={t('onboarding.villagePlaceholder')}
                  value={form.village}
                  onChange={(e) => updateField('village', e.target.value)}
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-sm font-medium text-[#111827] outline-none"
                />
              </div>

              <div>
                <label htmlFor="farmer-taluk" className="block text-xs font-semibold text-[#4B5563] mb-1.5">
                  {t('onboarding.talukLabel')}
                </label>
                <input
                  id="farmer-taluk"
                  type="text"
                  required
                  placeholder={t('onboarding.talukPlaceholder')}
                  value={form.taluk}
                  onChange={(e) => updateField('taluk', e.target.value)}
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-sm font-medium text-[#111827] outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="farmer-state" className="block text-xs font-semibold text-[#4B5563] mb-1.5">
                {t('onboarding.stateLabel')}
              </label>
              <select
                id="farmer-state"
                required
                value={form.state}
                onChange={(e) => handleStateChange(e.target.value)}
                className="w-full min-h-[46px] px-3.5 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-sm font-medium text-[#111827] outline-none cursor-pointer"
              >
                <option value="" disabled>
                  {t('onboarding.selectState')}
                </option>
                {prioritizedStates.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label htmlFor="farmer-district" className="block text-xs font-semibold text-[#4B5563] mb-1.5">
                  {t('onboarding.districtLabel')}
                </label>
                <select
                  id="farmer-district"
                  required
                  value={form.district}
                  onChange={(e) => updateField('district', e.target.value)}
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-sm font-medium text-[#111827] outline-none cursor-pointer"
                >
                  <option value="" disabled>
                    {t('onboarding.selectDistrict')}
                  </option>
                  {availableDistricts.map((dist) => (
                    <option key={dist} value={dist}>
                      {dist}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleCaptureGps}
                disabled={gpsLoading}
                className={`min-h-[46px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                  hasGps
                    ? 'bg-[#E8F5E9] border-[#C8E6C9] text-[#1B5E20]'
                    : 'bg-[#FFFFFF] border-[#1B5E20] text-[#1B5E20] hover:bg-[#E8F5E9]'
                }`}
              >
                {gpsLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LocateFixed className="w-4 h-4" />
                )}
                <span>{hasGps ? t('onboarding.gpsLocked') : t('onboarding.useGpsBtn')}</span>
              </button>
            </div>

            {hasGps && (
              <p className="text-[11px] font-medium text-[#1B5E20] -mt-1.5">
                GPS: {form.lat}, {form.lon}
              </p>
            )}
            {gpsError && (
              <p className="text-[11px] font-medium text-[#D84315] -mt-1.5">{gpsError}</p>
            )}

            <LandSizeField
              id="farmer-land-size"
              sizeLabel={t('onboarding.landSizeLabel')}
              unitLabel={t('onboarding.landUnitLabel')}
              landSize={form.landSize}
              landUnit={form.landUnit}
              onSizeChange={(val) => updateField('landSize', val)}
              onUnitChange={(unit) => updateField('landUnit', unit)}
              unitLabels={{
                acres: t('common.unitAcres'),
                guntas: t('common.unitGuntas'),
                hectares: t('common.unitHectares'),
              }}
            />

            <div>
              <label htmlFor="farmer-budget" className="block text-xs font-semibold text-[#4B5563] mb-1.5">
                {t('onboarding.budgetLabel')}
              </label>
              <input
                id="farmer-budget"
                type="number"
                step="500"
                min="0"
                max="100000000"
                required
                placeholder={t('onboarding.budgetPlaceholder')}
                value={form.budget}
                onChange={(e) => updateField('budget', e.target.value)}
                className="w-full min-h-[46px] px-3.5 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-sm font-medium text-[#111827] outline-none"
              />
            </div>

            <ErrorBanner
              message={error}
              onRetry={handleSignUpSubmit}
              retryLabel={t('common.retry')}
            />

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[50px] mt-1 rounded-xl bg-[#1B5E20] text-[#FFFFFF] text-base font-semibold hover:bg-[#154A19] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t('onboarding.savingBtn')}</span>
                </>
              ) : (
                <span>{t('onboarding.saveBtn')}</span>
              )}
            </button>
          </form>
        </div>
      ) : (
        <div className="kp-card p-5 mt-5 flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#E8F5E9] text-[#1B5E20] flex items-center justify-center shrink-0">
              <MapPin className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#111827]">{t('onboarding.loginTitle')}</h1>
              <p className="text-xs text-[#4B5563] mt-1 leading-relaxed">
                {t('onboarding.loginDesc')}
              </p>
            </div>
          </div>

          {statusMessage && (
            <div className="rounded-xl bg-[#E8F5E9] border border-[#C8E6C9] px-3.5 py-2.5 text-xs font-semibold text-[#1B5E20] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          <ErrorBanner
            message={error}
            onRetry={handleLoginLookup}
            retryLabel={t('common.retry')}
          />

          <button
            type="button"
            onClick={handleLoginLookup}
            disabled={loading}
            className="w-full min-h-[50px] rounded-xl bg-[#1B5E20] text-[#FFFFFF] text-base font-semibold hover:bg-[#154A19] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t('onboarding.checkingBtn')}</span>
              </>
            ) : (
              <span>{t('onboarding.loginBtn')}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => navigate('/verify')}
            className="w-full min-h-[46px] rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] text-sm font-semibold text-[#111827] hover:bg-[#F7F8F4] transition-colors cursor-pointer"
          >
            {t('onboarding.switchPhoneBtn')}
          </button>
        </div>
      )}
    </MobileShell>
  );
}
