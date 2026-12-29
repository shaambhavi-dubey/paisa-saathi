import React, { useState, useEffect, useCallback } from 'react';
import {
  Volume2,
  FileText,
  Play,
  ShieldCheck,
  CheckCircle2,
  Shield,
  ArrowRight,
  Check,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import {
  startLoanJourneySession,
  advanceLoanJourney,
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
}

export const LoanJourneyStepper: React.FC<LoanJourneyStepperProps> = ({
  onExit,
  onSuccess,
  showToast,
  customerId,
  customerName,
  contractId,
  onPlayText,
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

  const stepNames = [
    'Language & Mode',
    'Granular DPDP Consent',
    'Identity & Mandi Registry',
    'Cash-Flow Rhythm',
    'Personalized Offer & Guardrails',
    'Digital Contract Sanction',
  ];

  const initSession = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const state = await startLoanJourneySession(customerId);
      setSession(state);
      const nextStep = state.status === 'COMPLETED' ? 1 : state.current_step;
      setCurrentStep(nextStep);
      setMode(state.mode === 'text' ? 'text' : 'voice');
      setConsentRhythm(Boolean(state.consent?.share_transactions ?? true));
      setConsentKyc(Boolean(state.consent?.verify_identity ?? true));
      setConsentOffers(Boolean(state.consent?.evaluate_offers ?? true));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(`Could not start backend journey session (${msg}).`);
      showToast(`⚠️ Journey API error: ${msg}`);
    } finally {
      setIsLoading(false);
    }
  }, [customerId, showToast]);

  useEffect(() => {
    initSession();
  }, [initSession]);

  const handleNext = async () => {
    if (!session) {
      await initSession();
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

  const handlePrev = () => {
    if (currentStep > 1) {
      setErrorMsg(null);
      setCurrentStep(currentStep - 1);
    }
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

  const offer = session?.offer;
  const isBlocked = Boolean(offer?.loan_blocked);
  const isLoan = offer?.product_recommended === 'WORKING_CAPITAL_LOAN';
  const loanAmt = offer?.details?.amount ?? 20000;
  const monthlyRd = offer?.details?.monthly_deposit ?? 500;
  const dailyIncome = session?.income_business?.daily_income ?? 1100;
  const personaLabel = session?.income_business?.persona ?? 'vendor';
  const syntheticId = session?.identity?.synthetic_id ?? `DEMO-${customerId}`;
  const activeContractId = session?.confirmation?.contract_id || contractId;
  const spokenPromptHi =
    session?.spoken_prompt_hindi || 'नमस्ते! लोन आवेदन में आपका स्वागत है।';

  return (
    <div className="space-y-3.5 animate-in fade-in">
      {/* Sticky Progress & Back Header */}
      <div className="bg-white rounded-xl p-3 border border-stone-200 shadow-2xs flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-emerald-800">
              Step {currentStep} of 6
            </span>
            <span className="text-[10px] bg-emerald-100 text-emerald-800 font-semibold px-2 py-0.5 rounded-full">
              {stepNames[currentStep - 1]}
            </span>
          </div>
          <div className="flex items-center gap-2 mt-1.5">
            <div className="w-32 h-1.5 bg-stone-100 rounded-full overflow-hidden">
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

        <button
          onClick={onExit}
          className="text-[11px] text-slate-500 hover:text-slate-800 font-medium"
        >
          Save & Exit
        </button>
      </div>

      {/* Backend Error Banner */}
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 text-[11px] px-3 py-2 rounded-xl flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <div className="flex-1">
            <span>{errorMsg}</span>
            {!session && (
              <button
                onClick={initSession}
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
        <div className="min-h-[380px]">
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
                  Select how you'd like Paisa Saathi to converse with you throughout this application.
                </p>

                <div className="space-y-2 mt-4">
                  <label
                    onClick={() => setMode('voice')}
                    className={`flex items-center justify-between p-3 rounded-xl border-2 cursor-pointer transition-all ${
                      mode === 'voice'
                        ? 'border-emerald-600 bg-emerald-50/50'
                        : 'border-stone-200 bg-white hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="radio"
                        name="commMode"
                        checked={mode === 'voice'}
                        onChange={() => setMode('voice')}
                        className="text-emerald-600 focus:ring-emerald-500 w-4 h-4"
                      />
                      <div>
                        <span className="text-xs font-bold text-slate-900 block">
                          Voice-First Bilingual (आवाज़ और बोलकर)
                        </span>
                        <span className="text-[10px] text-slate-600">
                          Spoken Hindi/English audio guidance at every step
                        </span>
                      </div>
                    </div>
                    <Volume2 className="w-4 h-4 text-emerald-700" />
                  </label>

                  <label
                    onClick={() => setMode('text')}
                    className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-all ${
                      mode === 'text'
                        ? 'border-emerald-600 bg-emerald-50/50'
                        : 'border-stone-200 bg-white hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="radio"
                        name="commMode"
                        checked={mode === 'text'}
                        onChange={() => setMode('text')}
                        className="text-emerald-600 focus:ring-emerald-500 w-4 h-4"
                      />
                      <div>
                        <span className="text-xs font-bold text-slate-900 block">
                          Text-First (लिखकर पढ़ें)
                        </span>
                        <span className="text-[10px] text-slate-600">
                          Standard visual forms with audio on-demand
                        </span>
                      </div>
                    </div>
                    <FileText className="w-4 h-4 text-slate-400" />
                  </label>
                </div>

                {/* Live Spoken Prompt from Backend */}
                <div className="mt-3.5 bg-stone-50 p-2.5 rounded-xl border border-stone-200 flex items-center gap-2 text-xs">
                  <button
                    onClick={() => {
                      if (onPlayText) onPlayText(spokenPromptHi);
                      else showToast(`🔊 ${spokenPromptHi}`);
                    }}
                    className="w-7 h-7 rounded-full bg-emerald-700 text-white flex items-center justify-center shrink-0 active:scale-95"
                  >
                    <Play className="w-3.5 h-3.5 ml-0.5" />
                  </button>
                  <div className="text-[11px] text-slate-600">
                    <span className="font-bold text-slate-800">Voice Assistant:</span> "{spokenPromptHi}"
                  </div>
                </div>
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
                  {session?.spoken_prompt_en ||
                    'Your financial rhythm is only analyzed with explicit consent. You can toggle or withdraw permissions anytime.'}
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
                <p className="text-xs text-slate-500 mt-1">
                  {session?.spoken_prompt_en ||
                    'Pre-filled from backend cash-flow rhythm features.'}
                </p>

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

                  <div className="p-2.5 bg-stone-50 rounded-xl border border-stone-200 text-[11px] text-slate-600">
                    <span className="font-bold text-slate-800">Hindi Prompt:</span> {spokenPromptHi}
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
                  {offer?.reason_hindi || session?.spoken_prompt_en}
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
                  <span className="text-base">🎙️</span>
                  <span>Speak <em>"हाँ, मुझे मंज़ूर है"</em> or tap Confirm to finalize.</span>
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
