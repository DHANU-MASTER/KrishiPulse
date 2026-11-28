import { Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import splashBrandImage from '../assets/krishipulse-splash.jpg';
import MobileShell from '../components/MobileShell.jsx';
import { useApp } from '../context/AppContext.jsx';

const SPLASH_DURATION_MS = 7000;

export default function SplashPage() {
  const navigate = useNavigate();
  const { isAuthenticated, farmer, t, setAuthSession } = useApp();

  const [secondsLeft, setSecondsLeft] = useState(7);

  const sessionCheckRef = useRef({
    validSession: isAuthenticated,
    hasProfile: Boolean(farmer?.profileComplete),
  });
  const setAuthSessionRef = useRef(setAuthSession);
  setAuthSessionRef.current = setAuthSession;

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const fetchTimeout = setTimeout(() => controller.abort(), 3000);

    fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'include',
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.json();
      })
      .then((me) => {
        if (!active) return;
        const hasProfile = Boolean(me?.profile?.name && me?.profile?.district);
        sessionCheckRef.current = {
          validSession: Boolean(me?.authenticated),
          hasProfile,
        };
        if (me?.authenticated) {
          setAuthSessionRef.current({
            phone: me.phone,
            farmer: me.profile || { phone: me.phone },
          });
        }
      })
      .catch(() => {
        if (!active) return;
        sessionCheckRef.current = {
          validSession: false,
          hasProfile: false,
        };
      })
      .finally(() => {
        clearTimeout(fetchTimeout);
      });

    const countdownInterval = setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    const timer = setTimeout(() => {
      if (!active) return;
      const status = sessionCheckRef.current;
      if (status.validSession && status.hasProfile) {
        navigate('/app/home', { replace: true });
      } else if (status.validSession) {
        navigate('/onboarding', { replace: true });
      } else {
        navigate('/verify', { replace: true });
      }
    }, SPLASH_DURATION_MS);

    return () => {
      active = false;
      clearTimeout(fetchTimeout);
      clearInterval(countdownInterval);
      clearTimeout(timer);
    };
  }, [navigate]);

  return (
    <MobileShell className="bg-[#FFFFFF] justify-between items-center px-6 py-12">
      <div />

      <div className="w-full flex flex-col items-center text-center">
        <div className="w-full max-w-[340px] rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-4">
          <img
            src={splashBrandImage}
            alt="KrishiPulse — Built with love"
            className="w-full h-auto object-contain block"
          />
        </div>

        <p className="mt-4 text-sm text-[#4B5563] font-medium">
          {t('splash.tagline')}
        </p>

        {/* 7-second loading indicator */}
        <div className="mt-6 w-full max-w-[240px] flex flex-col items-center gap-2.5">
          <div className="w-full h-1.5 rounded-full bg-[#E5E7EB] overflow-hidden">
            <div className="h-full bg-[#1B5E20] rounded-full animate-splash-7s" />
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold text-[#1B5E20]">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>
              {t('common.loading')} {secondsLeft > 0 ? `(${secondsLeft}s)` : ''}
            </span>
          </div>
        </div>
      </div>

      <footer className="flex items-center gap-1.5 text-xs font-medium text-[#4B5563]">
        <span>{t('splash.builtWith')}</span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="#1976D2"
          aria-label="blue heart"
          role="img"
        >
          <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
        </svg>
      </footer>
    </MobileShell>
  );
}
