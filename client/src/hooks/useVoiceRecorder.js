import { useCallback, useEffect, useRef, useState } from 'react';
import { getLanguageMeta } from '../data/translations.js';
import { transcribeAudio } from '../services/api.js';

const FALLBACK_TRIGGER_ERRORS = new Set([
  'service-not-allowed',
  'network',
  'language-not-supported',
  'audio-capture',
]);

function pickSupportedAudioMimeType() {
  if (typeof window === 'undefined' || !window.MediaRecorder?.isTypeSupported) {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  return candidates.find((type) => window.MediaRecorder.isTypeSupported(type)) || '';
}

export function useVoiceRecorder({ language = 'en', onInterim, onTranscript } = {}) {
  const langMeta = getLanguageMeta(language);

  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [voiceError, setVoiceError] = useState('');

  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const chunksRef = useRef([]);
  const preferServerSttRef = useRef(false);

  const onInterimRef = useRef(onInterim);
  const onTranscriptRef = useRef(onTranscript);
  onInterimRef.current = onInterim;
  onTranscriptRef.current = onTranscript;

  const stopMediaTracks = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  }, []);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        stopMediaTracks();
      }
    }
    setIsListening(false);
  }, [stopMediaTracks]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopMediaTracks();
    };
  }, [stopMediaTracks]);

  const startMediaRecorder = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof window.MediaRecorder === 'undefined'
    ) {
      setVoiceError('Microphone recording is not supported on this browser. Please type instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];

      const mimeType = pickSupportedAudioMimeType();
      const recorder = mimeType
        ? new window.MediaRecorder(stream, { mimeType })
        : new window.MediaRecorder(stream);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        setIsListening(false);
        stopMediaTracks();
        setVoiceError('Audio recording failed. Please try again or type.');
      };

      recorder.onstop = async () => {
        setIsListening(false);
        stopMediaTracks();

        const blobType = recorder.mimeType || mimeType || 'audio/webm';
        const audioBlob = new Blob(chunksRef.current, { type: blobType });
        chunksRef.current = [];

        if (audioBlob.size < 400) {
          setVoiceError('No speech detected. Tap the mic and speak clearly.');
          return;
        }

        setIsTranscribing(true);
        try {
          const result = await transcribeAudio({
            audioBlob,
            language: langMeta.code,
          });
          const transcript = (result?.transcript || '').trim();
          if (transcript) {
            onTranscriptRef.current?.(transcript);
          } else {
            setVoiceError('Could not transcribe audio. Please speak clearly or type.');
          }
        } catch (err) {
          setVoiceError(err.message || 'Voice transcription failed. Please try again or type.');
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsListening(true);
      setInterimText('');
    } catch (err) {
      stopMediaTracks();
      setIsListening(false);
      setVoiceError(err.message || 'Microphone access denied. Allow mic permission or type.');
    }
  }, [langMeta.code, stopMediaTracks]);

  const toggleListening = useCallback(() => {
    setVoiceError('');

    if (isTranscribing) return;

    if (isListening) {
      stopListening();
      return;
    }

    const SpeechRecognition =
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);

    if (!SpeechRecognition || preferServerSttRef.current) {
      startMediaRecorder();
      return;
    }

    let finalSpoken = '';
    let switchedToMediaRecorder = false;

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = langMeta.bcp47;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsListening(true);
        setInterimText('');
      };

      recognition.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalSpoken += `${piece} `;
          } else {
            interim += piece;
          }
        }
        const combined = (finalSpoken + interim).trim();
        setInterimText(combined);
        onInterimRef.current?.(combined);
      };

      recognition.onerror = (event) => {
        if (event.error === 'aborted') {
          setIsListening(false);
          return;
        }
        if (FALLBACK_TRIGGER_ERRORS.has(event.error)) {
          switchedToMediaRecorder = true;
          preferServerSttRef.current = true;
          try {
            recognition.abort();
          } catch {
            // ignore
          }
          setIsListening(false);
          startMediaRecorder();
          return;
        }
        setVoiceError(`Microphone error (${event.error}). Try again or type.`);
        setIsListening(false);
      };

      recognition.onend = () => {
        if (switchedToMediaRecorder) return;
        setIsListening(false);
        setInterimText('');
        const text = finalSpoken.trim();
        if (text) {
          onTranscriptRef.current?.(text);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      preferServerSttRef.current = true;
      startMediaRecorder();
    }
  }, [isListening, isTranscribing, langMeta.bcp47, startMediaRecorder, stopListening]);

  return {
    isListening,
    isTranscribing,
    interimText,
    voiceError,
    setVoiceError,
    toggleListening,
    stopListening,
  };
}
