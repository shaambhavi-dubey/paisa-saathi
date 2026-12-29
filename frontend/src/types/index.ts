export type PersonaKey = string;

export interface Persona {
  id: string;
  name: string;
  role: string;
  account: string;
  balance: string;
  dailyAvg: string;
  peakDay: string;
  peakAmount: string;
  loanOffer: string;
  weeklyEmi: string;
  contractId: string;
  initials: string;
  isCustom?: boolean;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  senderName: string;
  time: string;
  hindiText: string;
  englishSubtitle: string;
  audioDuration?: string;
  audioBase64?: string;
  audioFormat?: string;
  ttsProvider?: 'gnani' | 'edge_tts' | 'browser' | 'none';
}

export interface JourneyOffer {
  customer_id?: string;
  action?: string;
  product_recommended?: 'WORKING_CAPITAL_LOAN' | 'RECURRING_DEPOSIT' | null;
  propensity_score?: number;
  guardrail_triggered?: string | null;
  loan_blocked?: boolean;
  details?: {
    amount?: number;
    repayment_frequency?: string;
    recommended_day?: string;
    monthly_deposit?: number;
    tenure_months?: number;
    interest_rate?: string;
  };
  emi_restructure_offer?: {
    current_emi: number;
    suggested_grace_days: number;
    message: string;
  };
  reason_hindi?: string;
}

export interface JourneySessionState {
  session_id: string;
  customer_id: string;
  current_step: number;
  total_steps: number;
  language: string;
  mode: string;
  consent: {
    share_transactions: boolean;
    verify_identity: boolean;
    evaluate_offers: boolean;
    granted_at?: string;
    withdrawn_at?: string;
  };
  identity: {
    synthetic_id?: string;
    verified?: boolean;
    [key: string]: unknown;
  };
  income_business: {
    persona?: string;
    daily_income?: number;
    confirmed?: boolean;
    [key: string]: unknown;
  };
  offer?: JourneyOffer | null;
  confirmation?: {
    contract_id: string;
    agreed_at?: string;
    status: string;
  } | null;
  status: string;
  spoken_prompt_hindi: string;
  spoken_prompt_en: string;
  last_updated?: string;
  isFallback?: boolean;
}

export interface StressQueueItem {
  customer_id: string;
  persona: string;
  tier: number;
  has_loan: boolean;
  current_emi: number;
  inflow_drop_percentage: number;
  lead_days_before_emi: number | null;
  recommended_action: string;
}

export interface StressQueueResponse {
  total_stressed_detected: number;
  queue: StressQueueItem[];
  isFallback?: boolean;
}

export interface CustomerStressResponse {
  customer_id: string;
  is_stressed: boolean;
  inflow_drop_percentage?: number;
  support_action?: {
    type: string;
    message_hindi: string;
    suggested_grace_days?: number;
    current_emi?: number;
  } | null;
  policy_block_new_loans?: boolean;
  isFallback?: boolean;
}

export interface FraudCheckResponse {
  payee_id: string;
  amount: number;
  risk_score: number;
  is_suspicious: boolean;
  action_required: string;
  explanation: string;
  voice_warning_hindi: string | null;
  isFallback?: boolean;
}
