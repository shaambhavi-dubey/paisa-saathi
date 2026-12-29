import type {
  JourneySessionState,
  StressQueueResponse,
  CustomerStressResponse,
  FraudCheckResponse,
  JourneyOffer,
} from '../types';

const BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const API_BASE = `${BASE_URL}/api`;

// If server-side Gnani STT is unavailable (e.g., Cloudflare 403 on Render),
// switch straight to browser SpeechRecognition for 5 minutes so users don't
// wait on a failing upload every turn, then re-probe automatically.
const SERVER_STT_RETRY_MS = 5 * 60 * 1000;
let serverSttDownUntil = 0;

export function isServerSttDown(): boolean {
  return Date.now() < serverSttDownUntil;
}

export function markServerSttDown(): void {
  serverSttDownUntil = Date.now() + SERVER_STT_RETRY_MS;
}

export function clearServerSttDown(): void {
  serverSttDownUntil = 0;
}

function mimeTypeToExtension(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  if (lower.includes('wav')) return 'wav';
  return 'webm';
}

export async function checkBackendHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE_URL}/health`, { method: 'GET' });
    return res.ok;
  } catch {
    return false;
  }
}

// -------------------------------------------------------------
// Voice Endpoints (Prisma STT + Evon LLM + Timbre TTS)
// -------------------------------------------------------------
export async function processVoiceText(
  message: string,
  customerId: string = 'C00098',
  journeyStep?: number
): Promise<{
  assistant_reply: string;
  audio_base64?: string | null;
  audio_format?: string;
  stt_provider?: string;
  tts_provider?: 'gnani' | 'edge_tts' | 'browser' | 'none';
  latency?: Record<string, number>;
  isFallback?: boolean;
  error?: string;
}> {
  try {
    const res = await fetch(`${API_BASE}/voice/process-text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        customer_id: customerId,
        journey_step: journeyStep ?? null,
        synthesize_audio: true,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}${detail ? `: ${detail.slice(0, 140)}` : ''}`);
    }
    return await res.json();
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.warn('Backend process-text failed:', errorMsg);
    return {
      assistant_reply:
        'Abhi backend AI se sampark nahi ho paya. Kripya thodi der baad dobara koshish karein. Loan ke 6 steps hain: Bhasha chunav, Consent, Pehchan, Aay pushti, Offer, aur Antim pushti.',
      tts_provider: 'browser',
      isFallback: true,
      error: errorMsg,
    };
  }
}

export async function processVoiceAudio(
  audioBlob: Blob,
  customerId: string = 'C00098',
  journeyStep?: number
): Promise<{
  user_transcript: string;
  assistant_reply: string;
  audio_base64?: string | null;
  audio_format?: string;
  stt_provider?: string;
  tts_provider?: 'gnani' | 'edge_tts' | 'browser' | 'none';
  stt_fallback?: 'browser_stt';
  latency?: Record<string, number>;
  isFallback?: boolean;
  error?: string;
}> {
  try {
    const mimeType = audioBlob.type || 'audio/webm';
    const ext = mimeTypeToExtension(mimeType);
    const filename = `recording.${ext}`;
    const fileToSend =
      audioBlob instanceof File ? audioBlob : new File([audioBlob], filename, { type: mimeType });

    const formData = new FormData();
    formData.append('audio_file', fileToSend, filename);
    formData.append('customer_id', customerId);
    if (journeyStep !== undefined && journeyStep !== null) {
      formData.append('journey_step', String(journeyStep));
    }
    formData.append('synthesize_audio', 'true');

    const res = await fetch(`${API_BASE}/voice/process-audio`, {
      method: 'POST',
      body: formData,
    });
    if (res.status === 503) {
      const payload = await res.json().catch(() => ({}));
      if (payload?.fallback === 'browser_stt') {
        markServerSttDown();
        return {
          user_transcript: '',
          assistant_reply: '',
          stt_fallback: 'browser_stt',
          isFallback: true,
          error: payload?.detail || 'Server STT unavailable',
        };
      }
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}${detail ? `: ${detail.slice(0, 140)}` : ''}`);
    }
    clearServerSttDown();
    return await res.json();
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.warn('Backend process-audio failed:', errorMsg);
    return {
      user_transcript: '(Voice upload failed — offline fallback)',
      assistant_reply:
        'Maaf kijiye, awaaz server tak nahi pahunch saki. Kripya internet connection ya backend status check karein, ya neeche likhkar poochhein.',
      tts_provider: 'browser',
      isFallback: true,
      error: errorMsg,
    };
  }
}

export async function synthesizeSpeechAudio(
  text: string,
  language: string = 'hi-IN',
  voice: string = 'Nalini'
): Promise<{
  audio_base64?: string | null;
  format?: string;
  tts_provider?: 'gnani' | 'edge_tts' | 'browser';
  error?: string;
}> {
  try {
    const formData = new FormData();
    formData.append('text', text);
    formData.append('language', language);
    formData.append('voice', voice);
    const res = await fetch(`${API_BASE}/voice/tts`, {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.warn('Backend TTS failed:', errorMsg);
    return { audio_base64: null, tts_provider: 'browser', error: errorMsg };
  }
}

// -------------------------------------------------------------
// 6-Step Loan Journey Endpoints
// -------------------------------------------------------------
export async function startLoanJourneySession(
  customerId: string = 'C00098',
  restart: boolean = false
): Promise<JourneySessionState> {
  const qs = `customer_id=${encodeURIComponent(customerId)}${restart ? '&restart=true' : ''}`;
  const res = await fetch(`${API_BASE}/journey/start?${qs}`, {
    method: 'POST',
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}${detail ? `: ${detail.slice(0, 140)}` : ''}`);
  }
  return await res.json();
}

export async function goToJourneyStep(
  sessionId: string,
  step: number
): Promise<JourneySessionState> {
  const res = await fetch(
    `${API_BASE}/journey/${encodeURIComponent(sessionId)}/go-to-step?step=${encodeURIComponent(String(step))}`,
    { method: 'POST' }
  );
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}${detail ? `: ${detail.slice(0, 140)}` : ''}`);
  }
  return await res.json();
}

export async function advanceLoanJourney(
  sessionId: string,
  stepInput: Record<string, unknown>
): Promise<JourneySessionState> {
  const res = await fetch(`${API_BASE}/journey/${encodeURIComponent(sessionId)}/advance`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ step_input: stepInput }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}${detail ? `: ${detail.slice(0, 140)}` : ''}`);
  }
  return await res.json();
}

export async function withdrawJourneyConsent(sessionId: string): Promise<JourneySessionState> {
  const res = await fetch(`${API_BASE}/journey/${encodeURIComponent(sessionId)}/withdraw-consent`, {
    method: 'POST',
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}${detail ? `: ${detail.slice(0, 140)}` : ''}`);
  }
  return await res.json();
}

// -------------------------------------------------------------
// Recommendations & Policy Layer
// -------------------------------------------------------------
export async function getCustomerRecommendation(customerId: string = 'C00098'): Promise<JourneyOffer> {
  const res = await fetch(`${API_BASE}/recommendations/${encodeURIComponent(customerId)}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

// -------------------------------------------------------------
// Stress & Proactive Care
// -------------------------------------------------------------
export async function getStressQueue(limit: number = 25): Promise<StressQueueResponse> {
  try {
    const res = await fetch(`${API_BASE}/stress/queue?limit=${limit}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn('Backend /api/stress/queue unreachable, showing cached sample:', err);
    return {
      total_stressed_detected: 0,
      queue: [],
      isFallback: true,
    };
  }
}

export async function getCustomerStress(customerId: string = 'C00098'): Promise<CustomerStressResponse> {
  try {
    const res = await fetch(`${API_BASE}/stress/${encodeURIComponent(customerId)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn('Backend /api/stress/{id} unreachable:', err);
    return {
      customer_id: customerId,
      is_stressed: false,
      isFallback: true,
    };
  }
}

// -------------------------------------------------------------
// Fraud Risk & Transfer Check
// -------------------------------------------------------------
export async function checkTransferRisk(
  amount: number,
  payeeId: string,
  customerId: string = 'C00098'
): Promise<FraudCheckResponse> {
  try {
    const res = await fetch(`${API_BASE}/fraud/check-transfer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount, payee_id: payeeId, customer_id: customerId }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn('Backend /api/fraud/check-transfer unreachable:', err);
    return {
      payee_id: payeeId,
      amount,
      risk_score: 0,
      is_suspicious: false,
      action_required: 'UNKNOWN',
      explanation: 'Backend fraud service unreachable. Please retry when connected.',
      voice_warning_hindi: null,
      isFallback: true,
    };
  }
}
