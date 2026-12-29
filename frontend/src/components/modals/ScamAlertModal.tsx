import React, { useState, useEffect, useCallback } from 'react';
import { ShieldAlert, Info, Volume2, ShieldCheck, Loader2, Search } from 'lucide-react';
import { checkTransferRisk } from '../../services/api';
import type { FraudCheckResponse } from '../../types';

interface ScamAlertModalProps {
  isOpen: boolean;
  customerId: string;
  onCancel: () => void;
  onProceedAnyway: (result: FraudCheckResponse | null) => void;
  onPlayWarningAudio: (warningText: string) => void;
}

const SAMPLE_PAYEES = [
  { label: 'Mule X000_0', payeeId: 'X000_0', amount: '5000' },
  { label: 'Mule M0000', payeeId: 'M0000', amount: '7000' },
  { label: 'Legit P0000', payeeId: 'P0000', amount: '2000' },
  { label: 'New User', payeeId: 'NEW_USER_1', amount: '500' },
];

export const ScamAlertModal: React.FC<ScamAlertModalProps> = ({
  isOpen,
  customerId,
  onCancel,
  onProceedAnyway,
  onPlayWarningAudio,
}) => {
  const [payeeId, setPayeeId] = useState('X000_0');
  const [amount, setAmount] = useState('5000');
  const [isChecking, setIsChecking] = useState(false);
  const [result, setResult] = useState<FraudCheckResponse | null>(null);

  const runCheck = useCallback(
    async (targetPayee: string, targetAmt: string) => {
      const parsedAmount = Math.max(1, Number(targetAmt) || 0);
      setIsChecking(true);
      const res = await checkTransferRisk(parsedAmount, targetPayee.trim(), customerId);
      setResult(res);
      setIsChecking(false);
    },
    [customerId]
  );

  useEffect(() => {
    if (isOpen) {
      runCheck(payeeId, amount);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, customerId]);

  if (!isOpen) return null;

  const isSuspicious = Boolean(result?.is_suspicious);
  const isOffline = Boolean(result?.isFallback);
  const riskPct = result ? Math.round(result.risk_score * 100) : 0;
  const warningText =
    result?.voice_warning_hindi ||
    'Yeh transfer surakshit lag raha hai. Kripya payee ka naam aur rakam jaanch lein.';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
      <div
        className={`bg-white rounded-3xl max-w-sm w-full overflow-hidden shadow-2xl border-2 animate-in zoom-in-95 duration-200 ${
          isSuspicious ? 'border-rose-400' : 'border-emerald-400'
        }`}
      >
        {/* Dynamic Header */}
        <div
          className={`text-white p-4 ${
            isSuspicious ? 'bg-rose-600' : isOffline ? 'bg-amber-600' : 'bg-emerald-700'
          }`}
        >
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center text-white font-bold">
              {isSuspicious ? (
                <ShieldAlert className="w-5 h-5" />
              ) : (
                <ShieldCheck className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="font-extrabold text-sm">
                {isChecking
                  ? 'Checking Transfer Risk...'
                  : isSuspicious
                  ? '⚠️ High-Risk Payee Detected'
                  : isOffline
                  ? 'Fraud Service Offline'
                  : '✅ Low-Risk Transfer'}
              </h3>
              <span className="text-[10px] text-white/90 font-medium">
                Live Transfer Guard (/api/fraud/check-transfer)
              </span>
            </div>
          </div>
        </div>

        <div className="p-4 space-y-3">
          {/* Interactive Payee & Amount Form */}
          <div className="grid grid-cols-5 gap-2">
            <div className="col-span-3">
              <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Payee ID</label>
              <input
                type="text"
                value={payeeId}
                onChange={(e) => setPayeeId(e.target.value)}
                className="w-full text-xs border border-stone-300 rounded-lg px-2.5 py-1.5 font-mono focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                placeholder="X000_0"
              />
            </div>
            <div className="col-span-2">
              <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Amount (₹)</label>
              <input
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full text-xs border border-stone-300 rounded-lg px-2.5 py-1.5 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                min={1}
              />
            </div>
          </div>

          {/* Quick-Test Payee Chips */}
          <div className="flex flex-wrap gap-1.5">
            {SAMPLE_PAYEES.map((sample) => (
              <button
                key={sample.payeeId}
                type="button"
                onClick={() => {
                  setPayeeId(sample.payeeId);
                  setAmount(sample.amount);
                  runCheck(sample.payeeId, sample.amount);
                }}
                className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold transition-all ${
                  payeeId === sample.payeeId
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-stone-100 text-slate-700 border-stone-200 hover:bg-stone-200'
                }`}
              >
                {sample.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => runCheck(payeeId, amount)}
            disabled={isChecking || !payeeId.trim()}
            className="w-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            {isChecking ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            <span>Check Risk Live</span>
          </button>

          {/* Live Model Result */}
          {result && !isChecking && (
            <>
              <div
                className={`rounded-xl p-3 text-xs border ${
                  isSuspicious
                    ? 'bg-rose-50 border-rose-200 text-rose-950'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>
                    Payee: <code className="font-mono">{result.payee_id}</code>
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                      isSuspicious
                        ? 'bg-rose-600 text-white'
                        : 'bg-emerald-600 text-white'
                    }`}
                  >
                    Risk {riskPct}%
                  </span>
                </div>
                <div className="text-[11px] mt-1">
                  Amount: <strong>₹{result.amount.toLocaleString('en-IN')}</strong> • Action:{' '}
                  <strong className="font-mono">{result.action_required}</strong>
                </div>
              </div>

              <div className="text-xs text-slate-700 bg-stone-50 p-3 rounded-xl border border-stone-200 space-y-1">
                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Info
                    className={`w-4 h-4 ${isSuspicious ? 'text-rose-600' : 'text-emerald-600'}`}
                  />
                  <span>Model Explanation:</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">{result.explanation}</p>
              </div>

              {isSuspicious && (
                <div className="bg-amber-50 p-2.5 rounded-xl border border-amber-200 flex items-center gap-2 text-[11px] text-amber-900">
                  <button
                    onClick={() => onPlayWarningAudio(warningText)}
                    className="w-6 h-6 rounded-full bg-amber-600 text-white flex items-center justify-center shrink-0 active:scale-95"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                  <span>
                    <strong>चेतावनी:</strong> "{warningText}"
                  </span>
                </div>
              )}
            </>
          )}

          {/* Action Buttons */}
          <div className="pt-1 space-y-2">
            <button
              onClick={onCancel}
              className={`w-full font-bold py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-md active:scale-98 transition-all text-white ${
                isSuspicious
                  ? 'bg-rose-700 hover:bg-rose-800 shadow-rose-900/20'
                  : 'bg-slate-700 hover:bg-slate-800'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{isSuspicious ? 'Cancel Transfer (Recommended)' : 'Close'}</span>
            </button>

            <button
              onClick={() => onProceedAnyway(result)}
              className="w-full bg-stone-100 hover:bg-stone-200 text-slate-700 font-semibold py-2 px-4 rounded-xl text-[11px] text-center"
            >
              {isSuspicious
                ? 'Proceed Anyway (Requires Voice Confirmation)'
                : 'Confirm Safe Transfer'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
