import {
  CheckCircle2,
  Droplets,
  Layers,
  Loader2,
  LogOut,
  MapPin,
  Phone,
  Save,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext.jsx';
import {
  convertLandToAcres,
  IRRIGATION_TYPE_OPTIONS,
  SOIL_TYPE_OPTIONS,
} from '../data/regions.js';
import {
  logoutSession,
  sendOtp,
  updateAuthProfile,
  verifyPhoneOtp,
} from '../services/api.js';
import ErrorBanner from './ErrorBanner.jsx';
import LandSizeField from './LandSizeField.jsx';

export default function ProfileSettingsModal({ open, onClose }) {
  const navigate = useNavigate();
  const { farmer, t, syncFarmerProfile, resetSession } = useApp();

  // Edit Profile form state
  const [name, setName] = useState('');
  const [landSize, setLandSize] = useState('');
  const [landUnit, setLandUnit] = useState('acres');
  const [soilType, setSoilType] = useState('');
  const [irrigationType, setIrrigationType] = useState('');
  const [budget, setBudget] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState('');

  // Change Phone + OTP state
  const [newPhoneDigits, setNewPhoneDigits] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [demoOtp, setDemoOtp] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingPhone, setVerifyingPhone] = useState(false);
  const [phoneError, setPhoneError] = useState('');
  const [cooldown, setCooldown] = useState(0);

  // Toast + Logout state
  const [toast, setToast] = useState(null); // { type: 'success' | 'error' | 'info', message: string }
  const [loggingOut, setLoggingOut] = useState(false);

  // Hydrate local form fields each time the modal opens
  useEffect(() => {
    if (!open) return;
    setName(farmer?.name || '');
    setLandSize(
      farmer?.landSize != null
        ? String(farmer.landSize)
        : farmer?.acres != null
        ? String(farmer.acres)
        : ''
    );
    setLandUnit(farmer?.landUnit || 'acres');
    setSoilType(farmer?.soilType || '');
    setIrrigationType(farmer?.irrigationType || '');
    setBudget(farmer?.budget != null ? String(farmer.budget) : '');
    setProfileError('');
    setPhoneError('');
    setNewPhoneDigits('');
    setOtpSent(false);
    setDemoOtp('');
    setOtpCode('');
    setToast(null);
  }, [open, farmer]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const id = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [cooldown]);

  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(id);
  }, [toast]);

  if (!open) return null;

  const computedAcres = convertLandToAcres(Number(landSize), landUnit);
  const locationSummary = [farmer?.village, farmer?.district, farmer?.state]
    .filter(Boolean)
    .join(', ');

  async function handleSaveProfile(e) {
    e.preventDefault();
    setProfileError('');
    setToast(null);

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      const msg = 'Name must be at least 2 characters.';
      setProfileError(msg);
      setToast({ type: 'error', message: msg });
      return;
    }

    const numericLand = Number(landSize);
    if (!Number.isFinite(numericLand) || numericLand <= 0 || !computedAcres) {
      const msg = t('onboarding.invalidLandErr');
      setProfileError(msg);
      setToast({ type: 'error', message: msg });
      return;
    }

    const payload = {
      name: trimmedName,
      landSize: numericLand,
      landUnit,
      soilType,
      irrigationType,
    };

    if (budget !== '') {
      const numericBudget = Number(budget);
      if (!Number.isFinite(numericBudget) || numericBudget < 0) {
        const msg = t('onboarding.invalidBudgetErr');
        setProfileError(msg);
        setToast({ type: 'error', message: msg });
        return;
      }
      payload.budget = numericBudget;
    }

    setSavingProfile(true);
    try {
      const res = await updateAuthProfile(payload);
      if (res?.farmer || res?.profile) {
        syncFarmerProfile(res.farmer || res.profile);
      }
      setToast({
        type: 'success',
        message: t('profile.saveSuccess'),
      });
    } catch (err) {
      const msg = err.message || 'Could not update profile.';
      setProfileError(msg);
      setToast({ type: 'error', message: msg });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSendPhoneOtp(e) {
    e?.preventDefault();
    setPhoneError('');
    setToast(null);

    if (newPhoneDigits.length !== 10) {
      const msg = t('verify.invalidPhoneErr');
      setPhoneError(msg);
      setToast({ type: 'error', message: msg });
      return;
    }

    setSendingOtp(true);
    try {
      const targetPhone = `+91${newPhoneDigits}`;
      const res = await sendOtp(targetPhone);
      const receivedOtp = res?.demoOtp || '';
      setOtpSent(true);
      setDemoOtp(receivedOtp);
      setOtpCode('');
      setCooldown(30);
      setToast({
        type: 'info',
        message: receivedOtp
          ? `OTP sent to +91 ${newPhoneDigits} • Demo OTP: ${receivedOtp}`
          : `OTP sent to +91 ${newPhoneDigits}`,
      });
    } catch (err) {
      const msg = err.message || 'Failed to send OTP.';
      setPhoneError(msg);
      setToast({ type: 'error', message: msg });
    } finally {
      setSendingOtp(false);
    }
  }

  async function handleVerifyPhoneOtp(e) {
    e.preventDefault();
    setPhoneError('');
    setToast(null);

    if (newPhoneDigits.length !== 10) {
      const msg = t('verify.invalidPhoneErr');
      setPhoneError(msg);
      return;
    }
    const cleanOtp = otpCode.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      const msg = t('verify.invalidOtpErr');
      setPhoneError(msg);
      setToast({ type: 'error', message: msg });
      return;
    }

    setVerifyingPhone(true);
    try {
      const targetPhone = `+91${newPhoneDigits}`;
      const res = await verifyPhoneOtp(targetPhone, cleanOtp);
      if (res?.farmer || res?.profile) {
        syncFarmerProfile(res.farmer || res.profile);
      }
      setOtpSent(false);
      setDemoOtp('');
      setOtpCode('');
      setNewPhoneDigits('');
      setCooldown(0);
      setToast({
        type: 'success',
        message: t('profile.phoneSuccess'),
      });
    } catch (err) {
      const msg = err.message || 'Invalid or expired OTP.';
      setPhoneError(msg);
      setToast({ type: 'error', message: msg });
    } finally {
      setVerifyingPhone(false);
    }
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logoutSession();
    } catch {
      // Clear local session cleanly even if backend is unreachable
    } finally {
      resetSession();
      setLoggingOut(false);
      onClose?.();
      navigate('/verify', { replace: true });
    }
  }

  const soilChoices = Array.from(
    new Set([soilType, ...SOIL_TYPE_OPTIONS].filter(Boolean))
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-settings-title"
    >
      <div className="w-full max-w-[540px] max-h-[92vh] bg-[#FFFFFF] border border-[#E3E6DE] rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden shadow-xl">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-[#E3E6DE] bg-[#F7F8F4] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#E8F5E9] border border-[#C8E6C9] text-[#1B5E20] flex items-center justify-center shrink-0">
              <User className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="profile-settings-title"
                className="text-base font-bold text-[#111827] leading-tight truncate"
              >
                {t('profile.modalTitle')}
              </h2>
              <p className="text-xs text-[#4B5563] truncate mt-0.5">
                {farmer?.phone || t('profile.modalSubtitle')}
                {locationSummary ? ` • ${locationSummary}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-9 h-9 rounded-xl bg-[#FFFFFF] border border-[#E3E6DE] text-[#4B5563] hover:text-[#111827] hover:bg-[#F7F8F4] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto flex flex-col gap-5">
          {/* Toast Feedback Banner */}
          {toast && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 ${
                toast.type === 'error'
                  ? 'bg-[#FFF8F0] border-[#F3D4B2] text-[#D84315]'
                  : 'bg-[#E8F5E9] border-[#C8E6C9] text-[#1B5E20]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span className="break-words">{toast.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label={t('common.close')}
                className="p-0.5 rounded hover:bg-black/5 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Section 1: Edit Profile & Land Variations */}
          <section className="kp-card p-4" aria-label={t('profile.editSectionTitle')}>
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#1B5E20]" />
                <h3 className="text-sm font-bold text-[#111827]">
                  {t('profile.editSectionTitle')}
                </h3>
              </div>
              {computedAcres && (
                <span className="px-2.5 py-0.5 rounded-full bg-[#E8F5E9] border border-[#C8E6C9] text-[11px] font-bold text-[#1B5E20] kp-tabular">
                  {computedAcres} {t('common.unitAcres')}
                </span>
              )}
            </div>

            {locationSummary && (
              <p className="text-[11px] text-[#4B5563] mb-3 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#1B5E20] shrink-0" />
                <span>{locationSummary}</span>
              </p>
            )}

            <form onSubmit={handleSaveProfile} className="flex flex-col gap-3">
              <div>
                <label
                  htmlFor="profile-name-input"
                  className="block text-xs font-semibold text-[#4B5563] mb-1.5"
                >
                  {t('profile.nameLabel')}
                </label>
                <input
                  id="profile-name-input"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('onboarding.namePlaceholder')}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-sm font-medium text-[#111827] outline-none"
                />
              </div>

              <LandSizeField
                id="profile-land-size"
                sizeLabel={t('onboarding.landSizeLabel')}
                unitLabel={t('onboarding.landUnitLabel')}
                landSize={landSize}
                landUnit={landUnit}
                onSizeChange={setLandSize}
                onUnitChange={setLandUnit}
                unitLabels={{
                  acres: t('common.unitAcres'),
                  guntas: t('common.unitGuntas'),
                  hectares: t('common.unitHectares'),
                }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="profile-soil-type"
                    className="block text-xs font-semibold text-[#4B5563] mb-1.5"
                  >
                    {t('profile.soilTypeLabel')}
                  </label>
                  <select
                    id="profile-soil-type"
                    value={soilType}
                    onChange={(e) => setSoilType(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-sm font-medium text-[#111827] outline-none cursor-pointer"
                  >
                    <option value="">{t('profile.selectSoilType')}</option>
                    {soilChoices.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="profile-irrigation-type"
                    className="block text-xs font-semibold text-[#4B5563] mb-1.5"
                  >
                    <span className="inline-flex items-center gap-1">
                      <Droplets className="w-3.5 h-3.5 text-[#1B5E20]" />
                      {t('profile.irrigationLabel')}
                    </span>
                  </label>
                  <select
                    id="profile-irrigation-type"
                    value={irrigationType}
                    onChange={(e) => setIrrigationType(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-sm font-medium text-[#111827] outline-none cursor-pointer"
                  >
                    <option value="">{t('profile.selectIrrigation')}</option>
                    {IRRIGATION_TYPE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="profile-budget-input"
                  className="block text-xs font-semibold text-[#4B5563] mb-1.5"
                >
                  {t('profile.budgetLabel')}
                </label>
                <input
                  id="profile-budget-input"
                  type="number"
                  min="0"
                  step="500"
                  max="100000000"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder={t('onboarding.budgetPlaceholder')}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus:border-[#1B5E20] text-sm font-medium text-[#111827] outline-none"
                />
              </div>

              {profileError && <ErrorBanner message={profileError} />}

              <button
                type="submit"
                disabled={savingProfile}
                className="w-full min-h-[46px] rounded-xl bg-[#1B5E20] text-[#FFFFFF] text-sm font-semibold hover:bg-[#154A19] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {savingProfile ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t('profile.savingBtn')}</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>{t('profile.saveBtn')}</span>
                  </>
                )}
              </button>
            </form>
          </section>

          {/* Section 2: Change Phone + OTP Verification */}
          <section className="kp-card p-4" aria-label={t('profile.phoneSectionTitle')}>
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Phone className="w-4 h-4 text-[#1B5E20]" />
                <h3 className="text-sm font-bold text-[#111827]">
                  {t('profile.phoneSectionTitle')}
                </h3>
              </div>
              {farmer?.phone && (
                <span className="text-[11px] font-semibold text-[#1B5E20] bg-[#E8F5E9] border border-[#C8E6C9] px-2 py-0.5 rounded-full kp-tabular">
                  {farmer.phone}
                </span>
              )}
            </div>

            <div className="flex flex-col gap-3">
              <div>
                <label
                  htmlFor="profile-new-phone"
                  className="block text-xs font-semibold text-[#4B5563] mb-1.5"
                >
                  {t('profile.newPhoneLabel')}
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="flex-1 flex items-center rounded-xl border border-[#D1D5DB] bg-[#FFFFFF] focus-within:border-[#1B5E20] overflow-hidden">
                    <span className="px-3 py-2.5 text-xs font-bold text-[#1B5E20] border-r border-[#E5E7EB] bg-[#E8F5E9]">
                      +91
                    </span>
                    <input
                      id="profile-new-phone"
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      placeholder={t('verify.phonePlaceholder')}
                      value={newPhoneDigits}
                      onChange={(e) =>
                        setNewPhoneDigits(e.target.value.replace(/\D/g, '').slice(0, 10))
                      }
                      className="w-full px-3 py-2.5 text-sm font-semibold text-[#111827] bg-transparent outline-none"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleSendPhoneOtp}
                    disabled={sendingOtp || newPhoneDigits.length !== 10 || cooldown > 0}
                    className="min-h-[44px] px-4 rounded-xl border border-[#1B5E20] bg-[#FFFFFF] text-[#1B5E20] text-xs font-semibold hover:bg-[#E8F5E9] transition-colors flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {sendingOtp ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{t('profile.sendingOtpBtn')}</span>
                      </>
                    ) : cooldown > 0 ? (
                      <span>
                        {t('verify.resendIn')} {cooldown}s
                      </span>
                    ) : (
                      <span>{t('profile.sendOtpBtn')}</span>
                    )}
                  </button>
                </div>
              </div>

              {demoOtp && (
                <div className="rounded-xl bg-[#E8F5E9] border border-[#C8E6C9] px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#1B5E20]">
                    {t('verify.demoOtpLabel')}{' '}
                    <strong className="tracking-wider kp-tabular">{demoOtp}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setOtpCode(demoOtp)}
                    className="px-2.5 py-1 rounded-lg bg-[#1B5E20] text-[#FFFFFF] text-[11px] font-semibold cursor-pointer hover:bg-[#154A19]"
                  >
                    {t('verify.autoFillOtp')}
                  </button>
                </div>
              )}

              {otpSent && (
                <form onSubmit={handleVerifyPhoneOtp} className="flex flex-col gap-2.5">
                  <div>
                    <label
                      htmlFor="profile-otp-input"
                      className="block text-xs font-semibold text-[#4B5563] mb-1.5"
                    >
                      {t('profile.otpInputLabel')}
                    </label>
                    <input
                      id="profile-otp-input"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder={t('profile.otpPlaceholder')}
                      value={otpCode}
                      onChange={(e) =>
                        setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D1D5DB] bg-[#F7F8F4] focus:bg-[#FFFFFF] focus:border-[#1B5E20] text-base font-bold tracking-[0.25em] text-center text-[#111827] outline-none kp-tabular"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={verifyingPhone || otpCode.length !== 6}
                    className="w-full min-h-[44px] rounded-xl bg-[#1B5E20] text-[#FFFFFF] text-sm font-semibold hover:bg-[#154A19] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {verifyingPhone ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{t('profile.verifyingPhoneBtn')}</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>{t('profile.verifyPhoneBtn')}</span>
                      </>
                    )}
                  </button>
                </form>
              )}

              {phoneError && <ErrorBanner message={phoneError} />}
            </div>
          </section>

          {/* Section 3: Logout */}
          <section
            className="rounded-2xl bg-[#FFF8F0] border border-[#F3D4B2] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            aria-label={t('profile.logoutTitle')}
          >
            <div>
              <h3 className="text-sm font-bold text-[#111827]">{t('profile.logoutTitle')}</h3>
              <p className="text-xs text-[#4B5563] mt-0.5">{t('profile.logoutDesc')}</p>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="min-h-[44px] px-4 rounded-xl bg-[#D84315] text-[#FFFFFF] text-sm font-semibold hover:bg-[#BF360C] transition-colors flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60"
            >
              {loggingOut ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t('profile.loggingOutBtn')}</span>
                </>
              ) : (
                <>
                  <LogOut className="w-4 h-4" />
                  <span>{t('profile.logoutBtn')}</span>
                </>
              )}
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}
