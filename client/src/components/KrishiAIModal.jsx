import {
  ArrowUpRight,
  ExternalLink,
  Loader2,
  Mic,
  MicOff,
  Send,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import krishiAiPhoto from '../assets/krishi-ai-avatar.jpg';
import { useApp } from '../context/AppContext.jsx';
import { getLanguageMeta } from '../data/translations.js';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder.js';
import { askKrishiAi, base64ToAudioUrl, synthesizeSpeech } from '../services/api.js';
import { sanitizeAiText } from '../utils/sanitize.js';
import { speakWithBrowserFallback, stopBrowserSpeech } from '../utils/ttsPlayer.js';
import ErrorBanner from './ErrorBanner.jsx';
import LanguageSwitcherPill from './LanguageSwitcherPill.jsx';

export default function KrishiAIModal({ open, onClose }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { language, t, farmer } = useApp();

  const langMeta = getLanguageMeta(language);
  const quickChips = [
    t('krishiAi.chip1'),
    t('krishiAi.chip2'),
    t('krishiAi.chip3'),
  ];

  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastFailedPrompt, setLastFailedPrompt] = useState('');
  const [interactionId, setInteractionId] = useState(null);

  // Audio playback state keyed by message id
  const [ttsLoadingId, setTtsLoadingId] = useState(null);
  const [playingMsgId, setPlayingMsgId] = useState(null);
  const audioRef = useRef(null);
  const audioUrlRef = useRef(null);
  const listEndRef = useRef(null);

  const {
    isListening,
    isTranscribing,
    interimText,
    voiceError: micError,
    setVoiceError: setMicError,
    toggleListening: handleVoiceToggle,
    stopListening,
  } = useVoiceRecorder({
    language: langMeta.code,
    onInterim: (text) => {
      if (text) setInputText(text);
    },
    onTranscript: (spoken) => {
      setInputText(spoken);
      sendPrompt(spoken);
    },
  });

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
    setPlayingMsgId(null);
  }

  useEffect(() => {
    if (!open) {
      stopAudio();
      stopListening();
    }
  }, [open, stopListening]);

  useEffect(() => {
    return () => {
      stopAudio();
      stopListening();
    };
  }, [stopListening]);

  useEffect(() => {
    if (open) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, loading, open]);

  if (!open) return null;

  async function sendPrompt(rawPrompt) {
    const trimmed = (rawPrompt || '').trim();
    if (!trimmed || loading) return;

    stopAudio();
    setError('');
    setMicError('');
    setLastFailedPrompt('');

    const userMsg = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputText('');
    setLoading(true);

    try {
      const res = await askKrishiAi({
        message: trimmed,
        language: langMeta.code,
        currentRoute: location.pathname,
        previousInteractionId: interactionId || undefined,
      });

      if (res.interactionId) {
        setInteractionId(res.interactionId);
      }

      const aiMsg = {
        id: `ai-${Date.now()}`,
        role: 'assistant',
        text: sanitizeAiText(res.reply || ''),
        sources: Array.isArray(res.sources) ? res.sources : [],
        suggestedAction: res.suggestedAction || null,
      };
      setMessages((prev) => [...prev, aiMsg]);
    } catch (err) {
      setLastFailedPrompt(trimmed);
      setError(
        err.message || 'Krishi AI is offline or unreachable. Check your connection and retry.'
      );
    } finally {
      setLoading(false);
    }
  }

  function handleRetry() {
    if (!lastFailedPrompt) return;
    // Remove the duplicate failed prompt retry edge by calling askKrishiAi directly
    const promptToRetry = lastFailedPrompt;
    setError('');
    setLastFailedPrompt('');
    setLoading(true);

    askKrishiAi({
      message: promptToRetry,
      language: langMeta.code,
      currentRoute: location.pathname,
      previousInteractionId: interactionId || undefined,
    })
      .then((res) => {
        if (res.interactionId) setInteractionId(res.interactionId);
        setMessages((prev) => [
          ...prev,
          {
            id: `ai-${Date.now()}`,
            role: 'assistant',
            text: sanitizeAiText(res.reply || ''),
            sources: Array.isArray(res.sources) ? res.sources : [],
            suggestedAction: res.suggestedAction || null,
          },
        ]);
      })
      .catch((err) => {
        setLastFailedPrompt(promptToRetry);
        setError(err.message || 'Krishi AI is still unreachable.');
      })
      .finally(() => {
        setLoading(false);
      });
  }

  async function handleListenMessage(msg) {
    if (playingMsgId === msg.id) {
      stopAudio();
      return;
    }

    stopAudio();
    setTtsLoadingId(msg.id);

    try {
      const res = await synthesizeSpeech({
        text: msg.text,
        language: langMeta.code,
      });
      const url = base64ToAudioUrl(res.audioBase64, res.mimeType || 'audio/wav');
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;

      audio.onended = () => stopAudio();
      audio.onerror = () => {
        stopAudio();
        setPlayingMsgId(msg.id);
        speakWithBrowserFallback(msg.text, langMeta.code, {
          onEnd: () => setPlayingMsgId(null),
          onError: () => setPlayingMsgId(null),
        });
      };

      await audio.play();
      setPlayingMsgId(msg.id);
    } catch {
      setPlayingMsgId(msg.id);
      speakWithBrowserFallback(msg.text, langMeta.code, {
        onEnd: () => setPlayingMsgId(null),
        onError: () => setPlayingMsgId(null),
      });
    } finally {
      setTtsLoadingId(null);
    }
  }

  function handleNavigateAction(route) {
    stopAudio();
    onClose?.();
    navigate(route);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-stretch justify-center md:justify-end bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-labelledby="krishi-ai-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="w-full max-w-[430px] md:max-w-[460px] max-h-[88dvh] md:max-h-screen md:h-full bg-[#FFFFFF] border-t border-x md:border-t-0 md:border-r-0 md:border-l border-[#E5E7EB] rounded-t-2xl md:rounded-none md:rounded-l-2xl flex flex-col overflow-hidden">
        {/* Drawer Header */}
        <header className="px-3.5 py-3 border-b border-[#E5E7EB] bg-[#FFFFFF] flex flex-col gap-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={krishiAiPhoto}
                alt={t('krishiAi.title')}
                className="h-9 w-auto max-w-[100px] rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] object-contain p-0.5 shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 id="krishi-ai-title" className="text-sm font-bold text-[#111827] truncate">
                    {t('krishiAi.title')}
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-[#E8F5E9] border border-[#C8E6C9] text-[10px] font-bold text-[#1B5E20] shrink-0">
                    {langMeta.label}
                  </span>
                </div>
                <p className="text-[11px] text-[#4B5563] truncate">
                  {farmer?.district ? `${farmer.district} • ` : ''}
                  {t('krishiAi.subtitle')}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="w-8 h-8 rounded-full border border-[#E5E7EB] text-[#4B5563] hover:text-[#111827] hover:bg-[#F7F8F4] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <LanguageSwitcherPill compact />
          </div>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto bg-[#F7F8F4] px-4 py-4 flex flex-col gap-3">
          {/* Quick Action Chips */}
          <div className="flex flex-wrap gap-2" aria-label="Quick actions">
            {quickChips.map((chipText) => (
              <button
                key={chipText}
                type="button"
                disabled={loading}
                onClick={() => sendPrompt(chipText)}
                className="px-3 py-1.5 rounded-full bg-[#FFFFFF] border border-[#E5E7EB] hover:border-[#1B5E20] text-xs font-semibold text-[#1B5E20] text-left transition-colors cursor-pointer disabled:opacity-50"
              >
                {chipText}
              </button>
            ))}
          </div>

          {/* Empty Intro State with Krishi AI Photo */}
          {messages.length === 0 && !loading && (
            <div className="kp-card p-4 flex flex-col items-center text-center">
              <img
                src={krishiAiPhoto}
                alt={t('krishiAi.title')}
                className="w-44 h-auto rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-1.5 object-contain"
              />
              <p className="text-sm font-bold text-[#111827] mt-3">
                {t('krishiAi.introTitle')}
              </p>
              <p className="text-xs text-[#4B5563] mt-1 leading-relaxed">
                {t('krishiAi.introDesc')}
              </p>
            </div>
          )}

          {/* Conversation Messages */}
          {messages.map((msg) =>
            msg.role === 'user' ? (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#1B5E20] text-[#FFFFFF] px-3.5 py-2.5 text-sm leading-relaxed">
                  {msg.text}
                </div>
              </div>
            ) : (
              <article
                key={msg.id}
                className="kp-card p-3.5 flex flex-col gap-2.5 max-w-[95%]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <img
                      src={krishiAiPhoto}
                      alt="Krishi AI"
                      className="h-5 w-auto rounded border border-[#E5E7EB] object-contain"
                    />
                    <span className="text-[11px] font-bold text-[#1B5E20]">Krishi AI</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleListenMessage(msg)}
                    disabled={ttsLoadingId === msg.id}
                    className="px-2.5 py-1 rounded-full bg-[#F7F8F4] border border-[#E5E7EB] hover:border-[#1B5E20] text-[11px] font-semibold text-[#1B5E20] flex items-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    {ttsLoadingId === msg.id ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : playingMsgId === msg.id ? (
                      <Square className="w-3 h-3 fill-current text-[#D84315]" />
                    ) : (
                      <Volume2 className="w-3 h-3" />
                    )}
                    <span>
                      {playingMsgId === msg.id ? t('common.stop') : t('common.listen')}
                    </span>
                  </button>
                </div>

                <p className="text-sm text-[#111827] whitespace-pre-line leading-relaxed">
                  {msg.text}
                </p>

                {msg.suggestedAction && (
                  <div>
                    <button
                      type="button"
                      onClick={() => handleNavigateAction(msg.suggestedAction)}
                      className="px-3 py-1.5 rounded-xl border border-[#1B5E20] bg-[#FFFFFF] hover:bg-[#E8F5E9] text-xs font-bold text-[#1B5E20] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>{t(`krishiAi.actions.${msg.suggestedAction}`)}</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {Array.isArray(msg.sources) && msg.sources.length > 0 && (
                  <div className="pt-2 border-t border-[#E5E7EB] flex flex-wrap gap-1.5">
                    {msg.sources.slice(0, 3).map((src, idx) => (
                      <a
                        key={`${src.url}-${idx}`}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F7F8F4] border border-[#E5E7EB] text-[10px] font-medium text-[#4B5563] hover:text-[#1B5E20] max-w-full truncate"
                      >
                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">{sanitizeAiText(src.title)}</span>
                      </a>
                    ))}
                  </div>
                )}
              </article>
            )
          )}

          {/* Loading Skeleton */}
          {loading && (
            <div className="kp-card p-3.5 space-y-2.5 max-w-[92%]" aria-label="Krishi AI is thinking">
              <div className="flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1B5E20]" />
                <span className="text-xs font-semibold text-[#1B5E20]">
                  {t('krishiAi.thinking')}
                </span>
              </div>
              <div className="h-3 w-full rounded bg-[#E5E7EB] animate-pulse" />
              <div className="h-3 w-5/6 rounded bg-[#F3F4F6] animate-pulse" />
              <div className="h-3 w-2/3 rounded bg-[#F3F4F6] animate-pulse" />
            </div>
          )}

          {/* Retry Banner on Offline/Error */}
          <ErrorBanner
            message={error}
            onRetry={lastFailedPrompt ? handleRetry : undefined}
            retryLabel={t('common.retry')}
          />

          <div ref={listEndRef} />
        </div>

        {/* Voice + Text Composer */}
        <div className="px-4 py-3 border-t border-[#E5E7EB] bg-[#FFFFFF] shrink-0">
          {(isListening || isTranscribing || micError) && (
            <div className="mb-2">
              {isListening && (
                <p className="text-xs font-semibold text-[#D84315]">
                  {t('home.listening')} {interimText ? `“${interimText}”` : ''}
                </p>
              )}
              {isTranscribing && (
                <p className="text-xs font-semibold text-[#1B5E20] flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{t('home.transcribing')}</span>
                </p>
              )}
              {micError && <p className="text-xs text-[#D84315]">{micError}</p>}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt(inputText);
            }}
            className="flex items-center gap-2"
          >
            <button
              type="button"
              onClick={handleVoiceToggle}
              disabled={isTranscribing}
              aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-60 ${
                isListening
                  ? 'bg-[#D84315] text-[#FFFFFF]'
                  : 'bg-[#E8F5E9] text-[#1B5E20] hover:bg-[#D7EED9]'
              }`}
            >
              {isTranscribing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isListening ? (
                <MicOff className="w-4 h-4" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>

            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={t('krishiAi.placeholder')}
              className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-[#D1D5DB] bg-[#F7F8F4] focus:bg-[#FFFFFF] focus:border-[#1B5E20] text-sm text-[#111827] outline-none"
            />

            <button
              type="submit"
              disabled={loading || !inputText.trim()}
              aria-label="Send to Krishi AI"
              className="w-11 h-11 rounded-xl bg-[#1B5E20] text-[#FFFFFF] flex items-center justify-center shrink-0 hover:bg-[#154A19] transition-colors cursor-pointer disabled:opacity-45"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
