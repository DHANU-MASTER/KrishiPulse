import { Loader2, Pause, Play, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createTranslator, getLanguageMeta } from '../data/translations.js';
import { base64ToAudioUrl, synthesizeSpeech } from '../services/api.js';
import {
  getCachedTtsAudio,
  setCachedTtsAudio,
  speakWithBrowserFallback,
  stopBrowserSpeech,
} from '../utils/ttsPlayer.js';

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function AudioPlayerBar({ text, language = 'en', title }) {
  const langMeta = getLanguageMeta(language);
  const t = createTranslator(langMeta.code);

  const [loading, setLoading] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [usingFallback, setUsingFallback] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [audioSrc, setAudioSrc] = useState('');

  const audioElRef = useRef(null);
  const cacheKeyRef = useRef('');

  function resetPlayback() {
    if (audioElRef.current) {
      audioElRef.current.pause();
    }
    stopBrowserSpeech();
    if (audioSrc) {
      URL.revokeObjectURL(audioSrc);
    }
    setAudioSrc('');
    cacheKeyRef.current = '';
    setIsPlaying(false);
    setUsingFallback(false);
    setCurrentTime(0);
    setDuration(0);
  }

  useEffect(() => {
    resetPlayback();
    return () => {
      stopBrowserSpeech();
      if (audioSrc) URL.revokeObjectURL(audioSrc);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, langMeta.code]);

  async function handleTogglePlay() {
    const currentKey = `${langMeta.code}::${text}`;

    if (usingFallback) {
      stopBrowserSpeech();
      setUsingFallback(false);
      setIsPlaying(false);
      return;
    }

    if (audioElRef.current && audioSrc && cacheKeyRef.current === currentKey) {
      if (isPlaying) {
        audioElRef.current.pause();
        setIsPlaying(false);
      } else {
        await audioElRef.current.play();
        setIsPlaying(true);
      }
      return;
    }

    setLoading(true);
    try {
      let audioResult = null;

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        audioResult = await getCachedTtsAudio(currentKey);
      }

      if (!audioResult) {
        try {
          audioResult = await synthesizeSpeech({ text, language: langMeta.code });
          await setCachedTtsAudio(currentKey, audioResult);
        } catch (apiErr) {
          const cached = await getCachedTtsAudio(currentKey);
          if (!cached) throw apiErr;
          audioResult = cached;
        }
      }

      const url = base64ToAudioUrl(audioResult.audioBase64, audioResult.mimeType || 'audio/wav');
      if (audioSrc) URL.revokeObjectURL(audioSrc);

      cacheKeyRef.current = currentKey;
      setAudioSrc(url);
      setUsingFallback(false);

      // Play once the <audio> element binds src
      setTimeout(async () => {
        if (!audioElRef.current) return;
        try {
          await audioElRef.current.play();
          setIsPlaying(true);
        } catch {
          setIsPlaying(false);
        }
      }, 40);
    } catch {
      // Offline / API fallback using browser speechSynthesis
      setUsingFallback(true);
      setIsPlaying(true);
      speakWithBrowserFallback(text, langMeta.code, {
        onEnd: () => {
          setIsPlaying(false);
          setUsingFallback(false);
        },
        onError: () => {
          setIsPlaying(false);
          setUsingFallback(false);
        },
      });
    } finally {
      setLoading(false);
    }
  }

  function handleSeek(e) {
    if (!audioElRef.current || !duration) return;
    const nextTime = Number(e.target.value);
    audioElRef.current.currentTime = nextTime;
    setCurrentTime(nextTime);
  }

  return (
    <div className="rounded-2xl bg-[#1B5E20] text-[#FFFFFF] p-3.5 shadow-sm">
      <audio
        ref={audioElRef}
        src={audioSrc || undefined}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
        }}
        onError={() => setIsPlaying(false)}
      />

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleTogglePlay}
          disabled={loading}
          aria-label={isPlaying ? 'Pause voice guide' : 'Play voice guide'}
          className="w-11 h-11 rounded-full bg-[#FFFFFF] text-[#1B5E20] flex items-center justify-center shrink-0 hover:bg-[#E8F5E9] transition-colors cursor-pointer disabled:opacity-70"
        >
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : isPlaying ? (
            <Pause className="w-5 h-5" />
          ) : (
            <Play className="w-5 h-5 ml-0.5" />
          )}
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Volume2 className="w-3.5 h-3.5 text-[#C8E6C9] shrink-0" />
              <p className="text-xs font-bold text-[#FFFFFF] truncate">
                {title || t('plot.audioTitle')}
              </p>
            </div>
            <span className="text-[11px] font-semibold text-[#C8E6C9] shrink-0 tabular-nums">
              {usingFallback
                ? t('common.listen')
                : `${formatTime(currentTime)} / ${formatTime(duration)}`}
            </span>
          </div>

          <input
            type="range"
            min={0}
            max={duration || 100}
            step={0.1}
            value={duration ? currentTime : 0}
            onChange={handleSeek}
            disabled={!duration || usingFallback}
            aria-label="Audio progress"
            className="mt-2 w-full h-1.5 accent-[#FFFFFF] bg-[#2E7D32] rounded-full cursor-pointer"
          />
        </div>
      </div>
    </div>
  );
}
