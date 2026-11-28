import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ErrorBanner from '../components/ErrorBanner.jsx';
import LanguageSwitcherPill from '../components/LanguageSwitcherPill.jsx';
import LeafPulseLogo from '../components/LeafPulseLogo.jsx';
import MobileShell from '../components/MobileShell.jsx';
import { useApp } from '../context/AppContext.jsx';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder.js';
import { sendOtp, verifyOtp } from '../services/api.js';

const SPOKEN_DIGIT_WORDS = {
  zero: '0',
  oh: '0',
  o: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
};

function normalizeUnicodeDigits(str) {
  return String(str || '').replace(/[\u0966-\u096F\u0BE6-\u0BEF\u0CE6-\u0CEF]/g, (ch) => {
    const code = ch.charCodeAt(0);
    if (code >= 0x0966 && code <= 0x096f) return String(code - 0x0966);
    if (code >= 0x0be6 && code <= 0x0bef) return String(code - 0x0be6);
    if (code >= 0x0ce6 && code <= 0x0cef) return String(code - 0x0ce6);
    return ch;
  });
}

function extractSpokenDigits(rawText) {
  const normalized = normalizeUnicodeDigits(rawText).toLowerCase();
  const tokens = normalized.split(/[\s,.-]+/).filter(Boolean);
  let out = '';
  for (const token of tokens) {
    if (SPOKEN_DIGIT_WORDS[token] !== undefined) {
      out += SPOKEN_DIGIT_WORDS[token];
    } else {
      out += token.replace(/\D/g, '');
    }
  }
  return out || normalized.replace(/\D/g, '');
}

export default function VerifyPage() {
  const navigate = useNavigate();
  const { phone: savedPhone, language, t, setAuthSession } = useApp();

  const initialDigits = (savedPhone || '').replace(/\D/g, '').slice(-10);
  const [phoneDigits, setPhoneDigits] = useState(initialDigits);
  const [step, setStep] = useState('phone'); // 'phone' | 'otp'
  const [otpSent, setOtpSent] = useState(false);
  const [demoOtpCode, setDemoOtpCode] = useState('');
  const [otpBoxes, setOtpBoxes] = useState(['', '', '', '', '', '']);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);

  const inputRefs = useRef([]);

  const {
    isListening,
    isTranscribing,
    voiceError,
    setVoiceError,
    toggleListening,
  } = useVoiceRecorder({
    language,
    onTranscript: (spoken) => {
      const digits = extractSpokenDigits(spoken);
      if (!digits) {
        setVoiceError(step === 'phone' ? t('verify.invalidPhoneErr') : t('verify.invalidOtpErr'));
        return;
      }
      if (step === 'phone') {
        setPhoneDigits(digits.slice(-10));
      } else {
        const next = ['', '', '', '', '', ''];
        const clipped = digits.slice(0, 6);
        for (let i = 0; i < clipped.length; i += 1) {
          next[i] = clipped[i];
        }
        setOtpBoxes(next);
      }
    },
  });

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const id = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [cooldown]);

  const isPhoneValid = phoneDigits.length === 10;

  function applyOtpString(codeStr) {
    const clean = String(codeStr || '').replace(/\D/g, '').slice(0, 6);
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < clean.length; i += 1) {
      next[i] = clean[i];
    }
    setOtpBoxes(next);
  }

  async function handleSendOtp(e) {
    e?.preventDefault();
    setError('');
    setVoiceError('');

    if (!isPhoneValid) {
      setError(t('verify.invalidPhoneErr'));
      return;
    }

    setLoading(true);
    try {
      const res = await sendOtp(`+91${phoneDigits}`);
      setStep('otp');
      setOtpSent(true);
      setDemoOtpCode(res?.demoOtp || '');
      setOtpBoxes(['', '', '', '', '', '']);
      setCooldown(30);
      setTimeout(() => {
        inputRefs.current[0]?.focus();
      }, 60);
    } catch (err) {
      setError(err.message || 'Failed to send OTP. Ensure the backend server is running.');
    } finally {
      setLoading(false);
    }
  }

  function handleOtpChange(index, rawValue) {
    const digitsOnly = rawValue.replace(/\D/g, '');
    if (!digitsOnly) {
      const next = [...otpBoxes];
      next[index] = '';
      setOtpBoxes(next);
      return;
    }

    if (digitsOnly.length > 1) {
      const next = [...otpBoxes];
      for (let i = 0; i < 6; i += 1) {
        next[i] = digitsOnly[i] || '';
      }
      setOtpBoxes(next);
      inputRefs.current[Math.min(digitsOnly.length, 5)]?.focus();
      return;
    }

    const next = [...otpBoxes];
    next[index] = digitsOnly[0];
    setOtpBoxes(next);
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleOtpKeyDown(index, e) {
    if (e.key === 'Backspace' && !otpBoxes[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  }

  function handleOtpPaste(e) {
    const pasted = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i += 1) {
      next[i] = pasted[i];
    }
    setOtpBoxes(next);
    inputRefs.current[Math.min(pasted.length, 5)]?.focus();
  }

  async function handleVerifyOtp(e) {
    e?.preventDefault();
    setError('');
    const code = otpBoxes.join('');
    if (code.length !== 6) {
      setError(t('verify.invalidOtpErr'));
      return;
    }

    setLoading(true);
    try {
      const normalized = `+91${phoneDigits}`;
      const result = await verifyOtp(normalized, code);
      setAuthSession({
        phone: normalized,
        farmer: result.farmer,
      });

      if (result.farmer?.profileComplete) {
        navigate('/app/home', { replace: true });
      } else {
        navigate('/onboarding', { replace: true });
      }
    } catch (err) {
      setError(err.message || 'Invalid OTP. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <MobileShell className="px-5 py-6 justify-between">
      <div>
        {/* Top bar: Logo left, Language pill & Step 1 of 3 pill right */}
        <header className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <LeafPulseLogo size={40} />
            <div className="min-w-0">
              <p className="text-base font-bold text-[#1B5E20] leading-tight">KrishiPulse</p>
              <p className="text-[11px] text-[#4B5563] truncate">{t('verify.subtitle')}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <LanguageSwitcherPill compact />
            <span className="px-2.5 py-1 rounded-full bg-[#E8F5E9] border border-[#C8E6C9] text-[11px] font-semibold text-[#1B5E20]">
              {t('verify.stepPill')}
            </span>
          </div>
        </header>

        <div className="mt-7">
          {step === 'otp' && (
            <button
              type="button"
              onClick={() => {
                setStep('phone');
                setOtpSent(false);
                setError('');
              }}
              className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-[#1B5E20] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t('verify.changePhone')}</span>
            </button>
          )}

          <div className="flex items-center justify-between gap-2">
            <h1 className="text-2xl font-bold text-[#111827] leading-tight">
              {step === 'phone' ? t('verify.headingPhone') : t('verify.headingOtp')}
            </h1>
            {otpSent && step === 'otp' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E8F5E9] border border-[#C8E6C9] text-[11px] font-bold text-[#1B5E20] shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {t('verify.otpSentBadge')}
              </span>
            )}
          </div>

          <p className="text-sm text-[#4B5563] mt-1.5 leading-relaxed">
            {step === 'phone'
              ? t('verify.descPhone')
              : `${t('verify.descOtp')} +91 ${phoneDigits}`}
          </p>
        </div>

        {/* Main Card */}
        <div className="kp-card p-5 mt-6">
          {step === 'phone' ? (
            <form onSubmit={handleSendOtp} className="flex flex-col gap-4">
              <div>
                <label
                  htmlFor="phone-input"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#4B5563] mb-2"
                >
                  {t('verify.phoneLabel')}
                </label>
                <div
                  className={`flex items-center rounded-xl border bg-[#FFFFFF] transition-colors overflow-hidden ${
                    phoneDigits.length > 0 && !isPhoneValid
                      ? 'border-[#D84315]'
                      : 'border-[#D1D5DB] focus-within:border-[#1B5E20]'
                  }`}
                >
                  <span className="px-3.5 py-3 text-sm font-bold text-[#1B5E20] border-r border-[#E5E7EB] bg-[#E8F5E9] flex items-center gap-1.5">
                    <Phone className="w-4 h-4" />
                    +91
                  </span>
                  <input
                    id="phone-input"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    maxLength={10}
                    placeholder={t('verify.phonePlaceholder')}
                    value={phoneDigits}
                    onChange={(e) =>
                      setPhoneDigits(e.target.value.replace(/\D/g, '').slice(0, 10))
                    }
                    className="w-full px-3.5 py-3 text-base font-semibold tracking-wide text-[#111827] bg-transparent outline-none"
                  />
                  <span className="pr-3 text-xs font-semibold text-[#4B5563]">
                    {phoneDigits.length}/10
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={toggleListening}
                disabled={isTranscribing}
                className={`w-full min-h-[42px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ${
                  isListening
                    ? 'bg-[#D84315] border-[#D84315] text-[#FFFFFF]'
                    : 'bg-[#F7F8F4] border-[#E5E7EB] hover:border-[#1B5E20] text-[#1B5E20]'
                }`}
              >
                {isTranscribing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{t('home.transcribing')}</span>
                  </>
                ) : isListening ? (
                  <>
                    <MicOff className="w-3.5 h-3.5" />
                    <span>{t('common.stop')}</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5" />
                    <span>{t('verify.speakPhoneBtn')}</span>
                  </>
                )}
              </button>

              {voiceError && <p className="text-xs font-medium text-[#D84315]">{voiceError}</p>}

              <ErrorBanner
                message={error}
                onRetry={handleSendOtp}
                retryLabel={t('common.retry')}
              />

              <button
                type="submit"
                disabled={loading || !isPhoneValid}
                className="w-full min-h-[50px] rounded-xl bg-[#1B5E20] text-[#FFFFFF] text-base font-semibold hover:bg-[#154A19] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t('verify.sendingOtp')}</span>
                  </>
                ) : (
                  <span>{t('verify.sendOtp')}</span>
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="flex flex-col gap-4">
              {demoOtpCode && (
                <div className="rounded-xl bg-[#E8F5E9] border border-[#C8E6C9] px-3 py-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#1B5E20]">
                    {t('verify.demoOtpLabel')} <strong className="tracking-wider">{demoOtpCode}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => applyOtpString(demoOtpCode)}
                    className="px-2.5 py-1 rounded-lg bg-[#1B5E20] text-[#FFFFFF] text-[11px] font-semibold cursor-pointer hover:bg-[#154A19]"
                  >
                    {t('verify.autoFillOtp')}
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#4B5563] mb-2.5">
                  {t('verify.otpLabel')}
                </label>
                <div className="grid grid-cols-6 gap-2" onPaste={handleOtpPaste}>
                  {otpBoxes.map((digit, index) => (
                    <input
                      key={index}
                      ref={(el) => {
                        inputRefs.current[index] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      autoComplete={index === 0 ? 'one-time-code' : 'off'}
                      maxLength={1}
                      aria-label={`OTP digit ${index + 1}`}
                      value={digit}
                      onChange={(e) => handleOtpChange(index, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(index, e)}
                      className="h-12 w-full rounded-xl border border-[#D1D5DB] bg-[#F7F8F4] text-center text-lg font-bold text-[#111827] focus:border-[#1B5E20] focus:bg-[#FFFFFF] outline-none"
                    />
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={toggleListening}
                disabled={isTranscribing}
                className={`w-full min-h-[42px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ${
                  isListening
                    ? 'bg-[#D84315] border-[#D84315] text-[#FFFFFF]'
                    : 'bg-[#F7F8F4] border-[#E5E7EB] hover:border-[#1B5E20] text-[#1B5E20]'
                }`}
              >
                {isTranscribing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{t('home.transcribing')}</span>
                  </>
                ) : isListening ? (
                  <>
                    <MicOff className="w-3.5 h-3.5" />
                    <span>{t('common.stop')}</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5" />
                    <span>{t('verify.speakOtpBtn')}</span>
                  </>
                )}
              </button>

              {voiceError && <p className="text-xs font-medium text-[#D84315]">{voiceError}</p>}

              <ErrorBanner
                message={error}
                onRetry={handleVerifyOtp}
                retryLabel={t('common.retry')}
              />

              <button
                type="submit"
                disabled={loading || otpBoxes.join('').length !== 6}
                className="w-full min-h-[50px] rounded-xl bg-[#1B5E20] text-[#FFFFFF] text-base font-semibold hover:bg-[#154A19] transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t('verify.verifying')}</span>
                  </>
                ) : (
                  <span>{t('verify.verifyContinue')}</span>
                )}
              </button>

              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-[#4B5563]">{t('verify.resendPrompt')}</span>
                <button
                  type="button"
                  disabled={cooldown > 0 || loading}
                  onClick={handleSendOtp}
                  className="font-semibold text-[#1B5E20] disabled:text-[#9CA3AF] cursor-pointer"
                >
                  {cooldown > 0
                    ? `${t('verify.resendIn')} ${cooldown}s`
                    : t('verify.resendOtp')}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      <div className="mt-8 flex items-center justify-center gap-2 text-xs text-[#4B5563]">
        <ShieldCheck className="w-4 h-4 text-[#1B5E20]" />
        <span>{t('verify.securityNote')}</span>
      </div>
    </MobileShell>
  );
}
