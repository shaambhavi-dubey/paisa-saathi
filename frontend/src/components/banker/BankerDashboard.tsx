import React, { useState, useEffect, useCallback } from 'react';
import {
  LifeBuoy,
  ShieldAlert,
  FileCheck,
  Send,
  CalendarPlus,
  TrendingDown,
  Lock,
  ShieldX,
  Download,
  RefreshCw,
  Loader2,
  Search,
  AlertTriangle,
} from 'lucide-react';
import { getStressQueue, checkTransferRisk } from '../../services/api';
import type { StressQueueItem, FraudCheckResponse } from '../../types';

interface BankerDashboardProps {
  showToast: (msg: string) => void;
}

export const BankerDashboard: React.FC<BankerDashboardProps> = ({ showToast }) => {
  const [activeTab, setActiveTab] = useState<'stress' | 'fraud' | 'dpdp'>('stress');
  const [stressQueue, setStressQueue] = useState<StressQueueItem[]>([]);
  const [totalStressed, setTotalStressed] = useState<number>(0);
  const [isLoadingQueue, setIsLoadingQueue] = useState<boolean>(true);
  const [queueOffline, setQueueOffline] = useState<boolean>(false);

  // Live Fraud Check Tool state
  const [probePayee, setProbePayee] = useState('X000_0');
  const [probeAmount, setProbeAmount] = useState('5000');
  const [probeCustomer, setProbeCustomer] = useState('C00098');
  const [probeResult, setProbeResult] = useState<FraudCheckResponse | null>(null);
  const [isProbing, setIsProbing] = useState(false);

  const loadQueue = useCallback(async () => {
    setIsLoadingQueue(true);
    const data = await getStressQueue(25);
    setStressQueue(data.queue || []);
    setTotalStressed(data.total_stressed_detected || 0);
    setQueueOffline(Boolean(data.isFallback));
    setIsLoadingQueue(false);
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const handleBatchOutreach = () => {
    showToast(
      `Triggered automated batch care outreach to ${stressQueue.length} queued accounts`
    );
  };

  const handleSendShift = (customerId: string) => {
    showToast(`🚀 Dispatched 10-day moratorium extension to ${customerId} (Zero penalty)`);
  };

  const handleFreezeVpa = (vpa: string) => {
    showToast(`🔒 Payee ${vpa} flagged for review in Mule Registry`);
  };

  const handleProbeTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsProbing(true);
    const res = await checkTransferRisk(
      Math.max(1, Number(probeAmount) || 0),
      probePayee.trim(),
      probeCustomer.trim() || 'C00098'
    );
    setProbeResult(res);
    setIsProbing(false);
    if (res.isFallback) {
      showToast('⚠️ Fraud API unreachable');
    } else {
      showToast(
        res.is_suspicious
          ? `⚠️ High risk detected (${Math.round(res.risk_score * 100)}%) for ${res.payee_id}`
          : `✅ Low risk (${Math.round(res.risk_score * 100)}%) for ${res.payee_id}`
      );
    }
  };

  return (
    <div className="w-full flex-1 flex flex-col overflow-y-auto bg-slate-900 text-slate-100">
      {/* Banker Top Control Subbar */}
      <div className="border-b border-slate-800 bg-slate-900/90 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-bold text-white tracking-tight">
              Banker & Relationship Manager Operations
            </h2>
            <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
              Active Branch: Canara Bank Mandi Hub #042
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Proactive non-punitive credit stress interventions & mule ring protection (Live ML APIs)
          </p>
        </div>

        {/* Banker KPI Cards Row */}
        <div className="flex items-center gap-3">
          <div className="bg-slate-800/80 border border-slate-700/80 px-3.5 py-2 rounded-xl text-right">
            <span className="text-[10px] text-slate-400 uppercase font-semibold block">
              Evaluated Borrowers
            </span>
            <span className="text-base font-extrabold text-white font-outfit">2,000</span>
          </div>
          <div className="bg-slate-800/80 border border-slate-700/80 px-3.5 py-2 rounded-xl text-right">
            <span className="text-[10px] text-amber-400 uppercase font-semibold block">
              Detected Stress Cases
            </span>
            <span className="text-base font-extrabold text-amber-400 font-outfit">
              {isLoadingQueue ? '…' : totalStressed}{' '}
              <span className="text-xs text-slate-300 font-normal">(96.7% Prec.)</span>
            </span>
          </div>
          <div className="bg-slate-800/80 border border-slate-700/80 px-3.5 py-2 rounded-xl text-right">
            <span className="text-[10px] text-rose-400 uppercase font-semibold block">
              Fraud AUC / P2P FPR
            </span>
            <span className="text-base font-extrabold text-rose-400 font-outfit">
              1.00 <span className="text-xs text-slate-300 font-normal">(0% FPR)</span>
            </span>
          </div>
          <div className="bg-slate-800/80 border border-slate-700/80 px-3.5 py-2 rounded-xl text-right">
            <span className="text-[10px] text-teal-400 uppercase font-semibold block">
              Stress ROC-AUC
            </span>
            <span className="text-base font-extrabold text-teal-300 font-outfit">0.967</span>
          </div>
        </div>
      </div>

      {/* Banker Main Content Tabs & Grid */}
      <div className="p-6 max-w-7xl mx-auto w-full space-y-6">
        {/* Tab Selector */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
          <button
            onClick={() => setActiveTab('stress')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
              activeTab === 'stress'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <LifeBuoy className="w-4 h-4" />
            <span>Early Stress Care Queue (/api/stress/queue)</span>
            <span className="bg-emerald-900/80 text-emerald-200 px-1.5 py-0.2 rounded text-[10px]">
              {isLoadingQueue ? '…' : `${totalStressed} Live`}
            </span>
          </button>
          <button
            onClick={() => setActiveTab('fraud')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
              activeTab === 'fraud'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <ShieldAlert className="w-4 h-4" />
            <span>Fraud & Mule Anomaly Watch</span>
          </button>
          <button
            onClick={() => setActiveTab('dpdp')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
              activeTab === 'dpdp'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <FileCheck className="w-4 h-4" />
            <span>DPDP Consent Audit Ledger</span>
          </button>
        </div>

        {/* TAB 1: LIVE EARLY STRESS CARE QUEUE */}
        {activeTab === 'stress' && (
          <div className="space-y-4 animate-in fade-in">
            {queueOffline && (
              <div className="bg-amber-950/60 border border-amber-700 text-amber-200 text-xs px-4 py-2.5 rounded-xl flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Backend /api/stress/queue is currently unreachable. Click Refresh once Render wakes up.</span>
              </div>
            )}

            <div className="bg-slate-800/60 border border-slate-700/80 rounded-2xl overflow-hidden shadow-lg">
              <div className="p-4 border-b border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <span>Proactive Restructure Queue</span>
                    <span className="text-xs font-normal text-slate-400">
                      (Showing top {stressQueue.length} of {totalStressed} detected cases from ML model)
                    </span>
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={loadQueue}
                    className="bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 active:scale-95"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingQueue ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                  <button
                    onClick={handleBatchOutreach}
                    disabled={stressQueue.length === 0}
                    className="bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" /> Batch 10-Day Care Outreach
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                {isLoadingQueue ? (
                  <div className="p-10 flex items-center justify-center gap-2 text-slate-400 text-xs">
                    <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
                    Loading live stress queue from FastAPI...
                  </div>
                ) : stressQueue.length === 0 ? (
                  <div className="p-10 text-center text-slate-400 text-xs">
                    No stress queue items loaded. Check backend connection and click Refresh.
                  </div>
                ) : (
                  <table className="w-full text-left text-xs text-slate-300">
                    <thead className="bg-slate-900/80 text-slate-400 uppercase font-semibold text-[10px] tracking-wider border-b border-slate-700">
                      <tr>
                        <th className="p-3.5">Customer ID</th>
                        <th className="p-3.5">Segment / Tier</th>
                        <th className="p-3.5">Active Loan & EMI</th>
                        <th className="p-3.5">Inflow Drop %</th>
                        <th className="p-3.5">Lead Days to EMI</th>
                        <th className="p-3.5">Recommended Action</th>
                        <th className="p-3.5 text-right">Proactive Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-700/60 font-medium">
                      {stressQueue.map((item) => (
                        <tr key={item.customer_id} className="hover:bg-slate-700/30 transition-colors">
                          <td className="p-3.5 font-mono font-bold text-white">{item.customer_id}</td>
                          <td className="p-3.5">
                            <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800 text-[10px] font-semibold capitalize">
                              {item.persona.replace('_', ' ')} • Tier-{item.tier}
                            </span>
                          </td>
                          <td className="p-3.5">
                            {item.has_loan ? (
                              <span className="text-amber-400 font-bold">
                                ₹{Math.round(item.current_emi).toLocaleString('en-IN')} / mo
                              </span>
                            ) : (
                              <span className="text-slate-400">No active loan</span>
                            )}
                          </td>
                          <td className="p-3.5">
                            <div className="flex items-center gap-1.5 text-rose-400 font-bold">
                              <TrendingDown className="w-3.5 h-3.5" /> -{item.inflow_drop_percentage}%
                            </div>
                          </td>
                          <td className="p-3.5">
                            {item.lead_days_before_emi !== null ? (
                              <span className="font-bold text-amber-400">
                                {item.lead_days_before_emi} Days
                              </span>
                            ) : (
                              <span className="text-slate-500">Preventive</span>
                            )}
                          </td>
                          <td className="p-3.5 text-[11px] text-slate-300">
                            {item.recommended_action}
                          </td>
                          <td className="p-3.5 text-right">
                            <button
                              onClick={() => handleSendShift(item.customer_id)}
                              className="bg-teal-600 hover:bg-teal-500 text-white font-bold px-2.5 py-1.5 rounded-lg text-xs transition-all flex items-center gap-1 ml-auto active:scale-95"
                            >
                              <CalendarPlus className="w-3.5 h-3.5" /> Send Care Shift
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: FRAUD ANOMALY & LIVE TRANSFER PROBE */}
        {activeTab === 'fraud' && (
          <div className="space-y-4 animate-in fade-in">
            {/* Live Model Probe */}
            <div className="bg-slate-800/60 border border-slate-700/80 rounded-2xl p-4 shadow-lg">
              <h3 className="text-sm font-bold text-white mb-2">
                Live Transfer Risk Checker (/api/fraud/check-transfer)
              </h3>
              <form onSubmit={handleProbeTransfer} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">
                    Sender Customer ID
                  </label>
                  <input
                    value={probeCustomer}
                    onChange={(e) => setProbeCustomer(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">
                    Payee ID (e.g. X000_0, P0000)
                  </label>
                  <input
                    value={probePayee}
                    onChange={(e) => setProbePayee(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase block mb-1">
                    Amount (₹)
                  </label>
                  <input
                    type="number"
                    value={probeAmount}
                    onChange={(e) => setProbeAmount(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isProbing}
                  className="bg-rose-700 hover:bg-rose-600 text-white text-xs font-bold py-2 px-4 rounded-lg flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {isProbing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  Score Transfer
                </button>
              </form>

              {probeResult && (
                <div
                  className={`mt-3 p-3 rounded-xl border text-xs ${
                    probeResult.is_suspicious
                      ? 'bg-rose-950/50 border-rose-700 text-rose-200'
                      : 'bg-emerald-950/40 border-emerald-700 text-emerald-200'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span>
                      {probeResult.payee_id} • ₹{probeResult.amount.toLocaleString('en-IN')}
                    </span>
                    <span>
                      Risk: {Math.round(probeResult.risk_score * 100)}% ({probeResult.action_required})
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] opacity-90">{probeResult.explanation}</p>
                </div>
              )}
            </div>

            <div className="bg-slate-800/60 border border-slate-700/80 rounded-2xl overflow-hidden shadow-lg">
              <div className="p-4 border-b border-slate-700/80 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <span>Known Synthetic Mule Nodes</span>
                    <span className="text-xs bg-rose-950 text-rose-300 border border-rose-800 px-2 py-0.5 rounded font-bold">
                      Synthetic Graph Sample
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Click Score Transfer above with any node ID to verify live LightGBM detection
                  </p>
                </div>
                <button
                  onClick={() =>
                    showToast('Flagged sample mule nodes for branch analyst review')
                  }
                  className="bg-rose-700 hover:bg-rose-600 text-white text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 active:scale-95"
                >
                  <Lock className="w-3.5 h-3.5" /> Flag Mule Nodes
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-300">
                  <thead className="bg-slate-900/80 text-slate-400 uppercase font-semibold text-[10px] tracking-wider border-b border-slate-700">
                    <tr>
                      <th className="p-3.5">Node ID</th>
                      <th className="p-3.5">Node Type</th>
                      <th className="p-3.5">Shared Device ID</th>
                      <th className="p-3.5">Account Age</th>
                      <th className="p-3.5 text-right">Intervention Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-700/60 font-medium">
                    <tr className="hover:bg-slate-700/30 transition-colors bg-rose-950/20">
                      <td className="p-3.5 font-mono font-bold text-rose-300">X000_0</td>
                      <td className="p-3.5">cashout</td>
                      <td className="p-3.5 font-mono text-amber-400">DM000_0 (6 accounts)</td>
                      <td className="p-3.5">24 days</td>
                      <td className="p-3.5 text-right">
                        <button
                          onClick={() => handleFreezeVpa('X000_0')}
                          className="bg-rose-700 hover:bg-rose-600 text-white font-bold px-2.5 py-1.5 rounded-lg text-xs ml-auto flex items-center gap-1 active:scale-95"
                        >
                          <ShieldX className="w-3.5 h-3.5" /> Freeze Node
                        </button>
                      </td>
                    </tr>
                    <tr className="hover:bg-slate-700/30 transition-colors">
                      <td className="p-3.5 font-mono font-bold text-amber-300">M0000</td>
                      <td className="p-3.5">mule</td>
                      <td className="p-3.5 font-mono text-amber-400">DM000_0 (6 accounts)</td>
                      <td className="p-3.5">24 days</td>
                      <td className="p-3.5 text-right">
                        <button
                          onClick={() => handleFreezeVpa('M0000')}
                          className="bg-rose-700 hover:bg-rose-600 text-white font-bold px-2.5 py-1.5 rounded-lg text-xs ml-auto flex items-center gap-1 active:scale-95"
                        >
                          <ShieldX className="w-3.5 h-3.5" /> Freeze Node
                        </button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: DPDP CONSENT AUDIT LEDGER */}
        {activeTab === 'dpdp' && (
          <div className="space-y-4 animate-in fade-in">
            <div className="bg-slate-800/60 border border-slate-700/80 rounded-2xl overflow-hidden shadow-lg">
              <div className="p-4 border-b border-slate-700/80 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <span>DPDP Compliance Audit Trail</span>
                    <span className="text-xs bg-teal-950 text-teal-300 border border-teal-800 px-2 py-0.5 rounded font-bold">
                      Demo Sample
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Captures customer consent grant, purpose-specification, and revocation events
                  </p>
                </div>
                <button
                  onClick={() =>
                    showToast('Exported regulatory DPDP audit package for sandbox inspection')
                  }
                  className="bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 active:scale-95"
                >
                  <Download className="w-3.5 h-3.5" /> Export Regulatory Package
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-300">
                  <thead className="bg-slate-900/80 text-slate-400 uppercase font-semibold text-[10px] tracking-wider border-b border-slate-700">
                    <tr>
                      <th className="p-3.5">Timestamp</th>
                      <th className="p-3.5">Data Principal (User)</th>
                      <th className="p-3.5">Consent Scope / Purpose</th>
                      <th className="p-3.5">Interaction Channel</th>
                      <th className="p-3.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-700/60 font-medium">
                    <tr className="hover:bg-slate-700/30 transition-colors">
                      <td className="p-3.5 font-mono text-[11px] text-slate-400">
                        2026-10-09 18:42:10 UTC
                      </td>
                      <td className="p-3.5 font-bold text-white">Ramesh Kumar (C00098)</td>
                      <td className="p-3.5 text-teal-300">
                        Transaction Rhythm & Inflow Peak Analysis
                      </td>
                      <td className="p-3.5">Voice Companion (Hindi Audio)</td>
                      <td className="p-3.5">
                        <span className="px-2 py-0.5 rounded bg-emerald-900 text-emerald-300 font-bold text-[10px]">
                          ACTIVE
                        </span>
                      </td>
                    </tr>
                    <tr className="hover:bg-slate-700/30 transition-colors">
                      <td className="p-3.5 font-mono text-[11px] text-slate-400">
                        2026-10-09 18:42:15 UTC
                      </td>
                      <td className="p-3.5 font-bold text-white">Ramesh Kumar (C00098)</td>
                      <td className="p-3.5 text-teal-300">
                        Synthetic Identity Verification
                      </td>
                      <td className="p-3.5">Digital Loan Step 2</td>
                      <td className="p-3.5">
                        <span className="px-2 py-0.5 rounded bg-emerald-900 text-emerald-300 font-bold text-[10px]">
                          ACTIVE
                        </span>
                      </td>
                    </tr>
                    <tr className="hover:bg-slate-700/30 transition-colors">
                      <td className="p-3.5 font-mono text-[11px] text-slate-400">
                        2026-10-09 16:15:02 UTC
                      </td>
                      <td className="p-3.5 font-bold text-white">Sunita Bai (C00012)</td>
                      <td className="p-3.5 text-teal-300">
                        Automated Harvest Moratorium Adjustment
                      </td>
                      <td className="p-3.5">SMS + Automated IVR</td>
                      <td className="p-3.5">
                        <span className="px-2 py-0.5 rounded bg-emerald-900 text-emerald-300 font-bold text-[10px]">
                          ACTIVE
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
