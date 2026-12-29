// Browser-native Web Speech API helpers.
// Runs directly on the user's device, so it works even when Render's egress IP
// cannot reach Gnani (api.vachana.ai) due to Cloudflare restrictions.

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function canSpeakInBrowser(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function canListenInBrowser(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

function pickHindiVoice(lang: string): SpeechSynthesisVoice | undefined {
  const prefix = lang.toLowerCase().split('-')[0];
  const voices = window.speechSynthesis.getVoices();
  return (
    voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(prefix))
  );
}

export function speakInBrowser(text: string, lang: string = 'hi-IN'): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!canSpeakInBrowser()) {
      return reject(new Error('speechSynthesis unsupported'));
    }
    const synth = window.speechSynthesis;
    synth.cancel();

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang;
    utter.rate = 0.95;

    let started = false;
    const assignVoiceAndSpeak = () => {
      if (started) return;
      started = true;
      const voice = pickHindiVoice(lang);
      if (voice) utter.voice = voice;
      utter.onend = () => resolve();
      utter.onerror = (e) => reject(new Error(e.error || 'tts_error'));
      synth.speak(utter);
    };

    // Voices can load asynchronously on first call; guard with a short timeout
    if (synth.getVoices().length === 0) {
      const timer = window.setTimeout(assignVoiceAndSpeak, 400);
      synth.onvoiceschanged = () => {
        window.clearTimeout(timer);
        synth.onvoiceschanged = null;
        assignVoiceAndSpeak();
      };
    } else {
      assignVoiceAndSpeak();
    }
  });
}

export interface BrowserListenController {
  promise: Promise<string>;
  stop: () => void;
}

export function startBrowserListening(lang: string = 'hi-IN'): BrowserListenController {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    return {
      promise: Promise.reject(new Error('SpeechRecognition unsupported in this browser')),
      stop: () => {},
    };
  }

  const rec = new Ctor();
  rec.lang = lang;
  rec.interimResults = false;
  rec.maxAlternatives = 1;

  let settled = false;
  const promise = new Promise<string>((resolve, reject) => {
    rec.onresult = (e) => {
      settled = true;
      const transcript = e.results?.[0]?.[0]?.transcript?.trim() || '';
      if (transcript) {
        resolve(transcript);
      } else {
        reject(new Error('no_speech'));
      }
    };
    rec.onerror = (e) => {
      settled = true;
      reject(new Error(e.error || 'speech_recognition_error'));
    };
    rec.onend = () => {
      if (!settled) reject(new Error('no_speech'));
    };

    try {
      rec.start();
    } catch (err) {
      settled = true;
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });

  return {
    promise,
    stop: () => {
      try {
        rec.stop();
      } catch {
        // Ignore if already stopped
      }
    },
  };
}

