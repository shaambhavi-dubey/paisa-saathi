import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Volume2,
  VolumeX,
  FileText,
  Play,
  ShieldCheck,
  CheckCircle2,
  Shield,
  ArrowRight,
  Check,
  AlertTriangle,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import {
  startLoanJourneySession,
  advanceLoanJourney,
  goToJourneyStep,
  withdrawJourneyConsent,
} from '../../services/api';
import type { JourneySessionState } from '../../types';

interface LoanJourneyStepperProps {
  onExit: () => void;
  onSuccess: (contractId: string) => void;
  showToast: (msg: string) => void;
  customerId: string;
  customerName: string;
  contractId: string;
  onPlayText?: (text: string) => void;
  onStopAudio?: () => void;
}

const STEP_FALLBACK_PROMPTS: Record<number, { hi: string; en: string }> = {
  1: {
    hi: 'Namaste! Main Paisa Saathi hoon. Aap kis bhasha mein baat karna chahenge — Hindi ya English? Aur awaaz se ya likhkar?',
    en: 'Hello! I am Paisa Saathi. Which language would you prefer — Hindi or English? And would you like to speak or type?',
  },
  2: {
    hi: 'Aage badhne ke liye, kripya bataiye kya hum aapka len-den aur pehchan verify kar sakte hain? Aap jab chahein ise wapas le sakte hain.',
    en: 'To proceed, do you consent to sharing your transaction history and identity verification? You can withdraw consent anytime.',
  },
  3: {
    hi: 'Pehchan pushti: Kripya apna demo aavedan number pusht karein.',
    en: 'Identity verification: Please confirm your demo ID for verification.',
  },
  4: {
    hi: 'Kripya apni rozana aamdani aur vyapar ki jankari pusht karein.',
    en: 'Please confirm your daily income and business details.',
  },
  5: {
    hi: 'Aapke liye tayyar personal offer dekhein aur batayein kya aap ise lena chahenge.',
    en: 'Review your personalized offer and choose whether to accept it.',
  },
  6: {
    hi: 'Antim pushti: Aapka aavedan taiyar hai. Kya aap niyam aur shartein manjoor karte hain?',
    en: 'Final confirmation: Your application summary is ready. Do you accept the terms?',
  },
};

export const LoanJourneyStepper: React.FC<LoanJourneyStepperProps> = ({
  onExit,
  onSuccess,
  showToast,
  customerId,
  customerName,
  contractId,
  onPlayText,
  onStopAudio,
}) => {
  const [session, setSession] = useState<JourneySessionState | null>(null);
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [mode, setMode] = useState<'voice' | 'text'>('voice');
  const [consentRhythm, setConsentRhythm] = useState<boolean>(true);
  const [consentKyc, setConsentKyc] = useState<boolean>(true);
  const [consentOffers, setConsentOffers] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isAdvancing, setIsAdvancing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Refs so callbacks never trigger effect re-runs / infinite loops
  const lastSpokenRef = useRef<string>('');
  const showToastRef = useRef(showToast);
  const onPlayTextRef = useRef(onPlayText);
  const onStopAudioRef = useRef(onStopAudio);
  showToastRef.current = showToast;
  onPlayTextRef.current = onPlayText;
  onStopAudioRef.current = onStopAudio;

  const stepNames = [
    'Language & Mode',
    'Granular DPDP Consent',
    'Identity & Mandi Registry',
    'Cash-Flow Rhythm',
    'Personalized Offer & Guardrails',
    'Digital Contract Sanction',
  ];

  // Always return the prompt matching the currently displayed step
  const getPromptForCurrentStep = useCallback(
    (s: JourneySessionState | null, step: number) => {
      if (s && s.current_step === step && s.spoken_prompt_hindi) {
        return { hi: s.spoken_prompt_hindi, en: s.spoken_prompt_en || STEP_FALLBACK_PROMPTS[step]?.en || '' };
      }
      return STEP_FALLBACK_PROMPTS[step] || STEP_FALLBACK_PROMPTS[1];
    },
    []
  );

  const speakPrompt = useCallback((text: string) => {
    if (!text) return;
    if (onPlayTextRef.current) {
      onPlayTextRef.current(text);
    } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'hi-IN';
      utter.rate = 0.95;
      window.speechSynthesis.speak(utter);
    }
  }, []);

  const stopAudio = useCallback(() => {
    if (onStopAudioRef.current) {
      onStopAudioRef.current();
    } else if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const initSession = useCallback(
    async (restart: boolean = false) => {
      stopAudio();
      setIsLoading(true);
      setErrorMsg(null);
      lastSpokenRef.current = '';
      try {
        let state = await startLoanJourneySession(customerId, restart);
        // If previous session already finished, start fresh from Step 1
        if (state.status === 'COMPLETED' && !restart) {
          state = await startLoanJourneySession(customerId, true);
        }
        setSession(state);
        setCurrentStep(state.current_step);
        setMode(state.mode === 'text' ? 'text' : 'voice');
        setConsentRhythm(Boolean(state.consent?.share_transactions ?? true));
        setConsentKyc(Boolean(state.consent?.verify_identity ?? true));
        setConsentOffers(Boolean(state.consent?.evaluate_offers ?? true));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMsg(`Could not start backend journey session (${msg}).`);
        showToastRef.current(`⚠️ Journey API error: ${msg}`);
      } finally {
        setIsLoading(false);
      }
    },
    [customerId, stopAudio]
  );

  useEffect(() => {
    initSession(false);
    return () => {
      stopAudio();
    };
  }, [initSession, stopAudio]);

  // Auto-speak the current step's Hindi prompt once per (session, step) in Voice-First mode
  useEffect(() => {
    if (isLoading || !session) return;
    if (mode !== 'voice') {
      stopAudio();
      return;
    }
    const prompt = getPromptForCurrentStep(session, currentStep);
    const key = `${session.session_id}:${currentStep}:voice`;
    if (lastSpokenRef.current !== key && prompt.hi) {
      lastSpokenRef.current = key;
      speakPrompt(prompt.hi);
    }
  }, [isLoading, session?.session_id, currentStep, mode, getPromptForCurrentStep, speakPrompt, stopAudio]);

  const handleSelectMode = (nextMode: 'voice' | 'text') => {
    setMode(nextMode);
    if (nextMode === 'voice') {
      const prompt = getPromptForCurrentStep(session, currentStep);
      lastSpokenRef.current = `${session?.session_id || 'local'}:${currentStep}:voice`;
      speakPrompt(prompt.hi);
      showToastRef.current('🔊 Voice-First mode ON — she will speak every step aloud.');
    } else {
      stopAudio();
      showToastRef.current('📝 Text-First mode ON — quiet form view.');
    }
  };

  const handleNext = async () => {
    if (!session) {
      await initSession(false);
      return;
    }

    setIsAdvancing(true);
    setErrorMsg(null);
    try {
      let stepInput: Record<string, unknown> = {};
      if (currentStep === 1) {
        stepInput = { language: 'hi', mode };
      } else if (currentStep === 2) {
        stepInput = {
          consent: {
            share_transactions: consentRhythm,
            verify_identity: consentKyc,
            evaluate_offers: consentOffers,
          },
        };
      } else if (currentStep === 3) {
        stepInput = { verified: true };
      } else if (currentStep === 4) {
        stepInput = { confirmed: true };
      } else if (currentStep === 5) {
        stepInput = { accepted: true };
      } else if (currentStep === 6) {
        stepInput = { agreed: true };
      }

      const updated = await advanceLoanJourney(session.session_id, stepInput);
      setSession(updated);
      setCurrentStep(updated.current_step);

      if (currentStep === 6 && updated.status === 'COMPLETED') {
        const finalContractId = updated.confirmation?.contract_id || contractId;
        showToast(`🎉 Contract ${finalContractId} Sanctioned! Verified via backend journey engine.`);
        if (mode === 'voice') {
          speakPrompt(
            `Badhai ho! Aapka loan aavedan manjoor ho gaya hai. Aapka contract number hai ${finalContractId}.`
          );
        }
        onSuccess(finalContractId);
      } else if (updated.status === 'BLOCKED_GUARDRAIL') {
        showToast('🛡️ Anti-predatory guardrail triggered: restructure offered instead of new debt.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
      showToast(`⚠️ ${msg}`);
    } finally {
      setIsAdvancing(false);
    }
  };

  const handlePrev = async () => {
    if (currentStep <= 1) return;
    const targetStep = currentStep - 1;
    setErrorMsg(null);
    if (session) {
      try {
        const updated = await goToJourneyStep(session.session_id, targetStep);
        setSession(updated);
        setCurrentStep(updated.current_step);
        return;
      } catch {
        // Fallback to local step move if backend lacks endpoint momentarily
      }
    }
    setCurrentStep(targetStep);
  };

  const handleWithdrawConsent = async () => {
    if (!session) return;
    setIsAdvancing(true);
    setErrorMsg(null);
    try {
      const updated = await withdrawJourneyConsent(session.session_id);
      setSession(updated);
      setConsentRhythm(false);
      setConsentKyc(false);
      setConsentOffers(false);
      setCurrentStep(updated.current_step || 2);
      showToast('🛡️ Consent withdrawn on backend ledger. Offer cleared.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(msg);
      showToast(`⚠️ Withdraw failed: ${msg}`);
    } finally {
      setIsAdvancing(false);
    }
  };

  const activePrompt = getPromptForCurrentStep(session, currentStep);
  const offer = session?.offer;
  const isBlocked = Boolean(offer?.loan_blocked);
  const isLoan = offer?.product_recommended === 'WORKING_CAPITAL_LOAN';
  const loanAmt = offer?.details?.amount ?? 20000;
  const monthlyRd = offer?.details?.monthly_deposit ?? 500;
  const dailyIncome = session?.income_business?.daily_income ?? 1100;
  const personaLabel = session?.income_business?.persona ?? 'vendor';
  const syntheticId = session?.identity?.synthetic_id ?? `DEMO-${customerId}`;
  const activeContractId = session?.confirmation?.contract_id || contractId;

  return (
    <div className="space-y-3 animate-in fade-in">
      {/* Sticky Progress & Mode Header */}
      <div className="bg-white rounded-xl p-3 border border-stone-200 shadow-2xs flex items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-bold text-emerald-800">
              Step {currentStep} of 6
            </span>
            <span className="text-[10px] bg-emerald-100 text-emerald-800 font-semibold px-2 py-0.5 rounded-full">
              {stepNames[currentStep - 1]}
            </span>
            <span
              className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full flex items-center gap-1 ${
                mode === 'voice'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-stone-200 text-slate-700'
              }`}
            >
              {mode === 'voice' ? <Volume2 className="w-2.5 h-2.5" /> : <VolumeX className="w-2.5 h-2.5" />}
              {mode === 'voice' ? 'Voice ON' : 'Text Mode'}
            </span>
          </div>
          <div className="flex items-center gap-2 mt-1.5">
            <div className="w-28 h-1.5 bg-stone-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${(currentStep / 6) * 100}%` }}
              ></div>
            </div>
            {session && (
              <span className="text-[9px] font-mono text-slate-400">{session.session_id}</span>
            )}
          </div>
        </div>

        <div className="flex flex-col items-end gap-1 shrink-0">
          <button
            onClick={onExit}
            className="text-[11px] text-slate-500 hover:text-slate-800 font-medium"
          >
            Save & Exit
          </button>
          <button
            onClick={() => initSession(true)}
            className="text-[10px] text-emerald-700 hover:underline font-semibold flex items-center gap-0.5"
          >
            <RotateCcw className="w-2.5 h-2.5" /> Restart
          </button>
        </div>
      </div>

      {/* Mode-Differentiated Guide Banner (Steps 2-6) */}
      {!isLoading && currentStep > 1 && (
        mode === 'voice' ? (
          <div className="bg-gradient-to-r from-emerald-900 to-teal-800 text-white rounded-2xl p-3 shadow-md flex items-center gap-3">
            <button
              onClick={() => speakPrompt(activePrompt.hi)}
              className="w-10 h-10 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 flex items-center justify-center shrink-0 active:scale-95 shadow-sm"
              title="Listen again"
            >
              <Play className="w-4 h-4 ml-0.5" />
            </button>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] font-bold text-emerald-200 uppercase tracking-wide">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                <span>Voice Guidance • Speaking Hindi</span>
              </div>
              <p className="text-[11px] leading-snug text-white mt-0.5">
                "{activePrompt.hi}"
              </p>
            </div>
          </div>
        ) : (
          <div className="bg-stone-100 text-slate-600 rounded-xl px-3 py-2 border border-stone-200 flex items-center justify-between text-[10px]">
            <span className="font-semibold flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-slate-500" />
              Text-First Form Mode (Audio on demand)
            </span>
            <button
              onClick={() => speakPrompt(activePrompt.hi)}
              className="text-emerald-700 font-bold hover:underline flex items-center gap-1"
            >
              <Volume2 className="w-3 h-3" /> Read aloud
            </button>
          </div>
        )
      )}

      {/* Backend Error Banner */}
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 text-[11px] px-3 py-2 rounded-xl flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <div className="flex-1">
            <span>{errorMsg}</span>
            {!session && (
              <button
                onClick={() => initSession(false)}
                className="block mt-1 font-bold underline text-rose-900"
              >
                Retry Connection
              </button>
            )}
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="min-h-[320px] flex flex-col items-center justify-center bg-white rounded-2xl border border-stone-200 text-slate-500 text-xs gap-2">
          <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
          <span>Starting live journey session for {customerId}...</span>
        </div>
      ) : (
        <div className="min-h-[360px]">
          {/* STEP 1: LANGUAGE & MODE */}
          {currentStep === 1 && (
            <div className="space-y-3 animate-in fade-in">
              <div className="bg-white p-4 rounded-2xl border border-stone-200 shadow-xs">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold text-base mb-2">
                  🌐
                </div>
                <h3 className="font-extrabold text-sm text-slate-900">
                  Step 1: Preferred Interaction Mode
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Choose whether Paisa Saathi speaks every step aloud or shows a quiet text form.
                </p>

                <div className="space-y-2 mt-4">
                  <label
                    onClick={() => handleSelectMode('voice')}
                    className={`flex items-center justify-between p-3 rounded-xl border-2 cursor-pointer transition-all ${
                      mode === 'voice'
                        ? 'border-emerald-600 bg-emerald-50/60'
                        : 'border-stone-200 bg-white hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="radio"
                        name="commMode"
                        checked={mode === 'voice'}
                        onChange={() => handleSelectMode('voice')}
                        className="text-emerald-600 focus:ring-emerald-500 w-4 h-4"
                      />
                      <div>
                        <span className="text-xs font-bold text-slate-900 block">
                          Voice-First Bilingual (आवाज़ और बोलकर)
                        </span>
                        <span className="text-[10px] text-slate-600">
                          Auto-speaks Hindi guidance on every step
                        </span>
                      </div>
                    </div>
                    <Volume2 className="w-4 h-4 text-emerald-700" />
                  </label>

                  <label
                    onClick={() => handleSelectMode('text')}
                    className={`flex items-center justify-between p-3 rounded-xl border-2 cursor-pointer transition-all ${
                      mode === 'text'
                        ? 'border-slate-700 bg-stone-100/80'
                        : 'border-stone-200 bg-white hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="radio"
                        name="commMode"
                        checked={mode === 'text'}
                        onChange={() => handleSelectMode('text')}
                        className="text-slate-700 focus:ring-slate-500 w-4 h-4"
                      />
                      <div>
                        <span className="text-xs font-bold text-slate-900 block">
                          Text-First (लिखकर पढ़ें)
                        </span>
                        <span className="text-[10px] text-slate-600">
                          Quiet visual forms — tap Read Aloud only when needed
                        </span>
                      </div>
                    </div>
                    <FileText className="w-4 h-4 text-slate-500" />
                  </label>
                </div>

                {/* Live Preview Box changes between Voice and Text mode */}
                {mode === 'voice' ? (
                  <div className="mt-3.5 bg-gradient-to-r from-emerald-900 to-teal-800 text-white p-3 rounded-xl flex items-center gap-2.5 text-xs">
                    <button
                      onClick={() => speakPrompt(activePrompt.hi)}
                      className="w-8 h-8 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 flex items-center justify-center shrink-0 active:scale-95"
                      title="Play Step 1 voice greeting"
                    >
                      <Play className="w-3.5 h-3.5 ml-0.5" />
                    </button>
                    <div className="text-[11px] leading-snug">
                      <span className="font-bold text-emerald-200 block text-[10px]">
                        🔊 Voice Assistant Active (Step 1):
                      </span>
                      "{activePrompt.hi}"
                    </div>
                  </div>
                ) : (
                  <div className="mt-3.5 bg-stone-50 p-2.5 rounded-xl border border-stone-200 flex items-center justify-between text-[11px] text-slate-600">
                    <span className="flex items-center gap-1.5">
                      <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                      Silent form mode active.
                    </span>
                    <button
                      onClick={() => speakPrompt(activePrompt.hi)}
                      className="text-emerald-700 font-bold hover:underline"
                    >
                      Read Aloud
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 2: GRANULAR DPDP CONSENT */}
          {currentStep === 2 && (
            <div className="space-y-3 animate-in fade-in">
              <div className="bg-white p-4 rounded-2xl border border-stone-200 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-teal-800 bg-teal-100 px-2 py-0.5 rounded">
                    DPDP Act 2023 Compliance
                  </span>
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                </div>

                <h3 className="font-extrabold text-sm text-slate-900 mt-2">
                  Step 2: Granular Consent Ledger
                </h3>
                <p className="text-xs text-slate-500 mt-1 leading-normal">
                  {activePrompt.en}
                </p>

                <div className="mt-3 p-2.5 bg-stone-50 rounded-xl border border-stone-200 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-slate-800 block">
                      1. Transaction Rhythm Analysis
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Required to evaluate loan eligibility and repayment timing
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={consentRhythm}
                    onChange={(e) => setConsentRhythm(e.target.checked)}
                    className="w-4 h-4 text-emerald-600 rounded"
                  />
                </div>

                <div className="mt-2 p-2.5 bg-stone-50 rounded-xl border border-stone-200 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-slate-800 block">
                      2. Simulated Identity Verification
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Instant Demo KYC match without physical papers
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={consentKyc}
                    onChange={(e) => setConsentKyc(e.target.checked)}
                    className="w-4 h-4 text-emerald-600 rounded"
                  />
                </div>

                <div className="mt-2 p-2.5 bg-stone-50 rounded-xl border border-stone-200 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-slate-800 block">
                      3. Product Recommendation Matching
                    </span>
                    <span className="text-[10px] text-slate-500">
                      Tailor repayment cycles specifically to irregular income spikes
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={consentOffers}
                    onChange={(e) => setConsentOffers(e.target.checked)}
                    className="w-4 h-4 text-emerald-600 rounded"
                  />
                </div>

                <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-stone-200">
                  <span>
                    Status:{' '}
                    <code className="text-[10px] text-emerald-700 font-mono">
                      {session?.status || 'IN_PROGRESS'}
                    </code>
                  </span>
                  <button
                    onClick={handleWithdrawConsent}
                    disabled={isAdvancing}
                    className="text-rose-700 font-bold hover:underline disabled:opacity-50"
                  >
                    Withdraw Consent
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: SIMULATED IDENTITY (DEMO KYC) */}
          {currentStep === 3 && (
            <div className="space-y-3 animate-in fade-in">
              <div className="bg-white p-4 rounded-2xl border border-stone-200 shadow-xs">
                <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center font-bold text-base mb-2">
                  🪪
                </div>
                <h3 className="font-extrabold text-sm text-slate-900">
                  Step 3: Identity & Vendor Registry
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Verified seamlessly against synthetic identity records.
                </p>

                <div className="mt-3.5 bg-stone-50 p-3.5 rounded-xl border border-stone-200 space-y-2 text-xs">
                  <div className="flex justify-between items-center py-1 border-b border-stone-200/80">
                    <span className="text-slate-500">Full Name</span>
                    <span className="font-bold text-slate-900">{customerName}</span>
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-stone-200/80">
                    <span className="text-slate-500">Synthetic Demo ID</span>
                    <span className="font-mono font-bold text-emerald-800">{syntheticId}</span>
                  </div>
                  <div className="flex justify-between items-center py-1 border-b border-stone-200/80">
                    <span className="text-slate-500">Customer Segment</span>
                    <span className="font-semibold text-slate-800 capitalize">{personaLabel}</span>
                  </div>
                  <div className="flex justify-between items-center py-1">
                    <span className="text-slate-500">KYC Status</span>
                    <span className="bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded text-[10px] flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Verified
                    </span>
                  </div>
                </div>

                <div className="mt-3 bg-emerald-50 text-emerald-900 text-[11px] p-2.5 rounded-xl border border-emerald-200 flex items-center gap-2">
                  <Shield className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    Simulated synthetic environment. No live Aadhaar credentials required.
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: INCOME & CASH-FLOW CONFIRMATION */}
          {currentStep === 4 && (
            <div className="space-y-3 animate-in fade-in">
              <div className="bg-white p-4 rounded-2xl border border-stone-200 shadow-xs">
                <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center font-bold text-base mb-2">
                  📊
                </div>
                <h3 className="font-extrabold text-sm text-slate-900">
                  Step 4: Cash-Flow Rhythm Confirmation
                </h3>
                <p className="text-xs text-slate-500 mt-1">{activePrompt.en}</p>

                <div className="mt-3.5 space-y-2 text-xs">
                  <div className="p-3 bg-stone-50 rounded-xl border border-stone-200 flex justify-between items-center">
                    <div>
                      <span className="text-slate-500 block text-[10px]">Average Daily Inflow</span>
                      <span className="font-extrabold text-sm text-slate-900 font-outfit">
                        ₹{Math.round(dailyIncome).toLocaleString('en-IN')} / day
                      </span>
                    </div>
                    <span className="text-[10px] bg-stone-200 text-slate-700 px-2 py-0.5 rounded font-medium">
                      Backend Verified
                    </span>
                  </div>

                  <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200 flex justify-between items-center">
                    <div>
                      <span className="text-amber-800 block text-[10px] font-semibold">
                        Monthly Estimated Turnover
                      </span>
                      <span className="font-extrabold text-sm text-amber-900">
                        ₹{Math.round(dailyIncome * 30).toLocaleString('en-IN')}
                      </span>
                    </div>
                    <span className="text-[10px] bg-amber-200 text-amber-900 px-2 py-0.5 rounded font-bold capitalize">
                      {personaLabel}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 5: PERSONALIZED OFFER & ANTI-PREDATORY GUARDRAIL */}
          {currentStep === 5 && (
            <div className="space-y-3 animate-in fade-in">
              <div className="bg-white p-4 rounded-2xl border border-stone-200 shadow-xs">
                <div className="flex items-center justify-between">
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${
                      isBlocked
                        ? 'text-amber-900 bg-amber-100'
                        : 'text-emerald-800 bg-emerald-100'
                    }`}
                  >
                    {isBlocked ? 'Stress Guardrail Triggered' : 'Anti-Predatory Guardrail Cleared'}
                  </span>
                  <CheckCircle2
                    className={`w-4 h-4 ${isBlocked ? 'text-amber-600' : 'text-emerald-600'}`}
                  />
                </div>

                <h3 className="font-extrabold text-sm text-slate-900 mt-2">
                  Step 5: Personalized Offer & Terms
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {offer?.reason_hindi || activePrompt.en}
                </p>

                {isBlocked ? (
                  <div className="mt-3 bg-amber-50 border border-amber-300 text-amber-950 p-4 rounded-xl space-y-1.5 text-xs">
                    <div className="font-bold">New Loan Blocked — Supportive Care Offered</div>
                    <p className="text-[11px]">
                      {offer?.emi_restructure_offer?.message ||
                        '10-day zero-penalty EMI date extension available.'}
                    </p>
                  </div>
                ) : isLoan ? (
                  <div className="mt-3 bg-gradient-to-br from-emerald-900 to-teal-900 text-white p-4 rounded-xl shadow-sm">
                    <div className="flex justify-between items-start">
                      <div>
                        <span className="text-[11px] text-emerald-200">Offered Working Capital</span>
                        <div className="text-2xl font-extrabold font-outfit">
                          ₹{loanAmt.toLocaleString('en-IN')}
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="text-[11px] text-emerald-200">Propensity Score</span>
                        <div className="text-sm font-bold">
                          {offer?.propensity_score ? `${Math.round(offer.propensity_score * 100)}%` : 'Approved'}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 pt-3 border-t border-emerald-700/80 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-emerald-300 text-[10px] block">Frequency</span>
                        <span className="font-extrabold text-sm font-outfit text-amber-300 capitalize">
                          {offer?.details?.repayment_frequency || 'weekly'}
                        </span>
                      </div>
                      <div>
                        <span className="text-emerald-300 text-[10px] block">Recommended Day</span>
                        <span className="font-bold text-white">
                          {offer?.details?.recommended_day || 'Friday'}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 bg-gradient-to-br from-teal-900 to-emerald-950 text-white p-4 rounded-xl shadow-sm">
                    <div className="flex justify-between items-start">
                      <div>
                        <span className="text-[11px] text-teal-200">Recommended Recurring Deposit</span>
                        <div className="text-2xl font-extrabold font-outfit">
                          ₹{monthlyRd.toLocaleString('en-IN')}/mo
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="text-[11px] text-teal-200">Interest Rate</span>
                        <div className="text-sm font-bold">{offer?.details?.interest_rate || '6.8%'}</div>
                      </div>
                    </div>
                    <div className="mt-2 text-[11px] text-teal-200">
                      Tenure: {offer?.details?.tenure_months || 12} months • Emergency buffer plan
                    </div>
                  </div>
                )}

                <div className="mt-3 p-2.5 bg-emerald-50 rounded-xl border border-emerald-200 text-xs text-emerald-900 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700" />
                    <span>Zero-Harassment Charter Included</span>
                  </div>
                  <p className="text-[10px] text-emerald-800">
                    Stress-tested against rolling inflow drops. Never pushes new debt during financial distress.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* STEP 6: DIGITAL SIGNATURE & CONTRACT */}
          {currentStep === 6 && (
            <div className="space-y-3 animate-in fade-in">
              <div className="bg-white p-4 rounded-2xl border border-stone-200 shadow-xs">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold text-base mb-2">
                  ✍️
                </div>
                <h3 className="font-extrabold text-sm text-slate-900">
                  Step 6: Digital Signature & Sanction
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Review final terms before submitting confirmation to the backend ledger.
                </p>

                <div className="mt-3 p-3 bg-stone-50 rounded-xl border border-stone-200 text-xs space-y-2">
                  <div className="flex justify-between py-1 border-b border-stone-200">
                    <span className="text-slate-500">Applicant</span>
                    <span className="font-bold text-slate-800">{customerName} ({customerId})</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-stone-200">
                    <span className="text-slate-500">Recommended Product</span>
                    <span className="font-medium text-slate-800">
                      {isLoan ? `Loan ₹${loanAmt.toLocaleString('en-IN')}` : isBlocked ? 'EMI Restructure' : `RD ₹${monthlyRd.toLocaleString('en-IN')}/mo`}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-stone-200">
                    <span className="text-slate-500">Session ID</span>
                    <span className="font-mono text-slate-700">{session?.session_id}</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-slate-500">Sanction Contract ID</span>
                    <span className="font-mono font-bold text-emerald-700">{activeContractId}</span>
                  </div>
                </div>

                <div className="mt-3 bg-stone-50 p-2.5 rounded-xl border border-stone-200 text-[11px] text-slate-600 flex items-center gap-2">
                  <span className="text-base">{mode === 'voice' ? '🎙️' : '✅'}</span>
                  <span>
                    {mode === 'voice' ? (
                      <>
                        Listen to the summary above, then tap <strong>Confirm & Sanction</strong>.
                      </>
                    ) : (
                      <>
                        Review the details above and tap <strong>Confirm & Sanction</strong>.
                      </>
                    )}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Navigation Buttons */}
      <div className="flex items-center justify-between gap-3 pt-2">
        <button
          onClick={handlePrev}
          disabled={currentStep === 1 || isLoading || isAdvancing}
          className="flex-1 bg-stone-100 hover:bg-stone-200 text-slate-700 font-bold py-2.5 px-3 rounded-xl text-xs transition-all disabled:opacity-40"
        >
          Previous
        </button>
        <button
          onClick={handleNext}
          disabled={isLoading || isAdvancing}
          className="flex-1 bg-emerald-700 hover:bg-emerald-800 text-white font-bold py-2.5 px-3 rounded-xl text-xs transition-all flex items-center justify-center gap-1.5 shadow-md shadow-emerald-900/20 active:scale-98 disabled:opacity-50"
        >
          {isAdvancing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : currentStep === 6 ? (
            <>
              <span>Confirm & Sanction</span>
              <Check className="w-3.5 h-3.5" />
            </>
          ) : (
            <>
              <span>Continue</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </>
          )}
        </button>
      </div>
    </div>
  );
};
