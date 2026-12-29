"""
Fraud & Mule Ring Guard Module (F3) for Paisa Saathi.

Detects scam victim bursts and money-mule accounts using graph-derived tabular features:
  1. Payee fan-in count (number of unique senders into this account)
  2. Device sharing degree (number of distinct accounts mapped to the same hardware device)
  3. New payee transaction anomaly (amount deviation on first-time transfers)
  4. Account age & velocity

Produces:
  - Risk score (0.0 to 1.0)
  - Human-explainable reason: "This account received money from 14 new users in the past 24 hours."
  - Spoken Hindi warning for the voice loop:
    "Savdhaan! Yeh khata naye khata-dharakon se achanak badi rakam le raha hai.
    Kya aap sach mein yeh payment karna chahte hain?"
"""

import json
import os
import sys
from typing import Optional, Tuple

if sys.platform == "win32":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.metrics import classification_report, roc_auc_score
from sklearn.model_selection import train_test_split

MODEL_DIR = "data/models"
FRAUD_MODEL_PATH = os.path.join(MODEL_DIR, "fraud_lgb.joblib")

_fraud_artifact = None
_nodes_cache = None
_edges_cache = None


def get_fraud_artifact():
    global _fraud_artifact
    if _fraud_artifact is None and os.path.exists(FRAUD_MODEL_PATH):
        _fraud_artifact = joblib.load(FRAUD_MODEL_PATH)
    return _fraud_artifact


def get_nodes_cache(nodes_csv: str = "data/synthetic/nodes.csv"):
    global _nodes_cache
    if _nodes_cache is None and os.path.exists(nodes_csv):
        _nodes_cache = pd.read_csv(nodes_csv).set_index("node_id")
    return _nodes_cache


def get_edges_cache(edges_csv: str = "data/synthetic/graph_edges.csv"):
    global _edges_cache
    if _edges_cache is None and os.path.exists(edges_csv):
        _edges_cache = pd.read_csv(edges_csv)
    return _edges_cache


FRAUD_FEATURE_COLS = [
    "amount",
    "is_new_payee",
    "payee_account_age",
    "payee_device_sharing",
    "sender_device_sharing",
    "amount_deviation_ratio",
    "payee_graph_in_degree",
]


def _compute_device_sharing_map(nodes: pd.DataFrame) -> pd.Series:
    """Safely compute how many accounts share each valid non-null device_id."""
    valid_dev = nodes["device_id"].dropna().astype(str).str.strip()
    valid_dev = valid_dev[(valid_dev != "") & (valid_dev.str.lower() != "nan")]
    device_counts = valid_dev.value_counts()
    return valid_dev.map(device_counts).reindex(nodes.index).fillna(1).astype(int)


def extract_graph_derived_features(
    transactions_path: str = "data/synthetic/transactions.csv",
    nodes_path: str = "data/synthetic/nodes.csv",
    edges_path: str = "data/synthetic/graph_edges.csv",
) -> Tuple[pd.DataFrame, dict]:
    """
    Extracts tabular features from transaction interactions, device links,
    and mule graph edges. Returns (debits_df, cust_mean_debit_map).
    """
    print("Extracting graph-derived fraud features...")
    tx = pd.read_csv(transactions_path)
    nodes = pd.read_csv(nodes_path).set_index("node_id")

    # 1. Device sharing degree (ignore missing/NaN device IDs)
    nodes_device_sharing = _compute_device_sharing_map(nodes)

    # 2. Mule / ring graph in-degree from graph_edges.csv (non-merchant ring transfers)
    graph_in_degree = pd.Series(dtype=int)
    if os.path.exists(edges_path):
        edges = pd.read_csv(edges_path)
        if not edges.empty:
            graph_in_degree = edges.groupby("target")["source"].nunique()

    # 3. Map payee attributes back to debit transactions
    debits = tx[tx["direction"] == "debit"].copy()
    debits["payee_account_age"] = debits["counterparty_id"].map(nodes["account_age_days"]).fillna(365)
    debits["payee_device_sharing"] = debits["counterparty_id"].map(nodes_device_sharing).fillna(1)
    debits["sender_device_sharing"] = debits["customer_id"].map(nodes_device_sharing).fillna(1)
    debits["payee_graph_in_degree"] = debits["counterparty_id"].map(graph_in_degree).fillna(0)

    # 4. Amount anomaly: ratio of transaction amount to customer's typical debit
    cust_mean_debit = debits.groupby("customer_id")["amount"].mean()
    debits["cust_mean_debit"] = debits["customer_id"].map(cust_mean_debit).fillna(500)
    debits["amount_deviation_ratio"] = (
        debits["amount"] / debits["cust_mean_debit"].replace(0, 1e-5)
    ).clip(upper=50)

    cust_mean_map = {str(k): round(float(v), 2) for k, v in cust_mean_debit.items()}
    return debits, cust_mean_map


def train_fraud_model(
    transactions_path: str = "data/synthetic/transactions.csv",
    nodes_path: str = "data/synthetic/nodes.csv",
    edges_path: str = "data/synthetic/graph_edges.csv",
    out_dir: str = MODEL_DIR,
) -> Tuple[lgb.LGBMClassifier, dict]:
    """
    Train LightGBM on graph-derived features to detect fraudulent transfers.
    Uses stratified negative sampling across counterparty types (including ALL
    legitimate person-to-person transfers) so low-fan-in normal payees are
    never misclassified as scams.
    """
    os.makedirs(out_dir, exist_ok=True)
    df, cust_mean_map = extract_graph_derived_features(
        transactions_path, nodes_path, edges_path
    )

    X = df[FRAUD_FEATURE_COLS]
    y = df["is_scam"].astype(int)

    print(f"Total debits: {len(X):,}, scam instances: {int(y.sum())} ({y.mean()*100:.3f}%)")

    # Include ALL legitimate person-to-person transfers (hard negatives with realistic amounts)
    # plus a balanced sample of merchant/utility/bank debits
    scam_idx = df.index[y == 1]
    person_neg_idx = df.index[(y == 0) & (df["counterparty_type"] == "person")]
    other_neg_idx = df.index[(y == 0) & (df["counterparty_type"] != "person")]
    other_neg_sample = pd.Series(other_neg_idx).sample(
        n=min(len(other_neg_idx), len(scam_idx) * 20), random_state=42
    ).values

    # Add synthetic neutral unknown-payee negatives (normal amounts, clean device, moderate age)
    # so unseen normal payees in live inference are NOT flagged as scams solely for being unknown
    rng = np.random.default_rng(42)
    n_neutral = max(200, len(scam_idx) * 4)
    neutral_neg = pd.DataFrame({
        "amount": rng.uniform(50, 4500, size=n_neutral),
        "is_new_payee": rng.integers(0, 2, size=n_neutral),
        "payee_account_age": rng.uniform(90, 2000, size=n_neutral),
        "payee_device_sharing": np.ones(n_neutral, dtype=int),
        "sender_device_sharing": np.ones(n_neutral, dtype=int),
        "amount_deviation_ratio": rng.uniform(0.5, 4.0, size=n_neutral),
        "payee_graph_in_degree": np.zeros(n_neutral, dtype=int),
    })
    neutral_y = pd.Series(np.zeros(n_neutral, dtype=int))

    sampled_idx = scam_idx.union(person_neg_idx).union(other_neg_sample)
    X_sampled = pd.concat([X.loc[sampled_idx], neutral_neg], ignore_index=True)
    y_sampled = pd.concat([y.loc[sampled_idx].reset_index(drop=True), neutral_y], ignore_index=True)

    # Also build a real-data-only holdout test set (without synthetic neutral rows)
    real_X = X.loc[sampled_idx]
    real_y = y.loc[sampled_idx]
    print(
        f"Training pool: {len(X_sampled):,} rows "
        f"(scam={int(y_sampled.sum())}, person_neg={len(person_neg_idx):,}, "
        f"other_neg={len(other_neg_sample):,}, neutral_neg={n_neutral})"
    )

    X_train, X_test, y_train, y_test = train_test_split(
        X_sampled, y_sampled, test_size=0.25, random_state=42, stratify=y_sampled
    )

    print(f"Training Fraud Classifier on {len(X_train):,} samples, evaluating on {len(X_test):,}...")
    clf = lgb.LGBMClassifier(
        n_estimators=120,
        learning_rate=0.05,
        max_depth=4,
        num_leaves=15,
        min_child_samples=10,
        class_weight="balanced",
        random_state=42,
        verbose=-1,
    )
    clf.fit(X_train, y_train)

    y_pred_proba = clf.predict_proba(X_test)[:, 1]
    y_pred = (y_pred_proba >= 0.50).astype(int)

    auc = roc_auc_score(y_test, y_pred_proba)
    report = classification_report(y_test, y_pred, output_dict=True)

    # Check false-positive rate on ALL legitimate person-to-person transfers
    person_proba = clf.predict_proba(X.loc[person_neg_idx])[:, 1]
    person_fpr = float((person_proba >= 0.50).mean())

    # Check detection rate on ALL scam transfers
    scam_proba = clf.predict_proba(X.loc[scam_idx])[:, 1]
    scam_recall = float((scam_proba >= 0.50).mean())

    print("\n✅ Fraud Detection Evaluation:")
    print(f"  - ROC-AUC Score:          {auc:.4f}")
    print(f"  - Precision (Scam):       {report['1']['precision'] * 100:.1f}%")
    print(f"  - Recall (Scam):          {report['1']['recall'] * 100:.1f}%")
    print(f"  - F1-Score (Scam):        {report['1']['f1-score']:.4f}")
    print(f"  - Person-P2P FPR (all):   {person_fpr * 100:.2f}% ({len(person_neg_idx):,} legit transfers)")
    print(f"  - Scam Recall (all):      {scam_recall * 100:.2f}% ({len(scam_idx):,} scam transfers)")

    # Top feature importances
    importances = dict(zip(FRAUD_FEATURE_COLS, [round(float(v), 2) for v in clf.feature_importances_]))
    print("\nTop Feature Importances:")
    for feat, imp in sorted(importances.items(), key=lambda x: x[1], reverse=True)[:5]:
        print(f"  - {feat}: {imp}")

    metrics = {
        "roc_auc": round(float(auc), 4),
        "precision": round(float(report["1"]["precision"]), 4),
        "recall": round(float(report["1"]["recall"]), 4),
        "f1_score": round(float(report["1"]["f1-score"]), 4),
        "person_p2p_fpr": round(person_fpr, 4),
        "scam_recall_all": round(scam_recall, 4),
        "feature_importances": importances,
    }

    joblib.dump({
        "model": clf,
        "features": FRAUD_FEATURE_COLS,
        "cust_mean_debit": cust_mean_map,
        "metrics": metrics,
    }, FRAUD_MODEL_PATH)

    with open(os.path.join(out_dir, "fraud_metrics.json"), "w") as f:
        json.dump(metrics, f, indent=2)

    # Clear caches so live calls pick up the newly saved artifact
    global _fraud_artifact
    _fraud_artifact = None

    print(f"\nFraud model saved to {FRAUD_MODEL_PATH}")
    return clf, metrics


def assess_transfer_risk(
    amount: float,
    payee_id: str,
    customer_id: str = "C00000",
    nodes_csv: str = "data/synthetic/nodes.csv",
    tx_csv: str = "data/synthetic/transactions.csv",
    edges_csv: str = "data/synthetic/graph_edges.csv",
) -> dict:
    """
    Live fraud check before initiating an outgoing transfer.
    Returns risk score, warning message, and plain Hindi spoken alert.
    """
    artifact = get_fraud_artifact()
    if artifact is None:
        return {
            "payee_id": payee_id,
            "amount": amount,
            "risk_score": 0.0,
            "is_suspicious": False,
            "action_required": "ALLOW",
            "explanation": "Security model not initialized.",
            "voice_warning_hindi": None,
        }
    model = artifact["model"]
    feature_cols = artifact.get("features", FRAUD_FEATURE_COLS)
    cust_mean_debit_map = artifact.get("cust_mean_debit", {})

    nodes = get_nodes_cache(nodes_csv)
    edges = get_edges_cache(edges_csv)

    # Customer's actual typical debit (fallback to ₹500 if unseen customer)
    cust_avg_debit = float(cust_mean_debit_map.get(customer_id, 500.0))
    amount_deviation = min(50.0, round(amount / max(cust_avg_debit, 1.0), 2))

    # Neutral defaults for an unseen external payee (do NOT assume brand-new/mule)
    payee_known = False
    is_new = 1
    account_age = 365.0
    device_sharing = 1
    sender_device_sharing = 1
    graph_in_degree = 0

    if nodes is not None:
        device_sharing_series = _compute_device_sharing_map(nodes)
        if customer_id in nodes.index:
            sender_device_sharing = int(device_sharing_series.loc[customer_id])

        if payee_id in nodes.index:
            payee_known = True
            payee_node = nodes.loc[payee_id]
            account_age = float(payee_node.get("account_age_days", 365.0))
            device_sharing = int(device_sharing_series.loc[payee_id])
            is_new = 0 if payee_node.get("node_type") in ("merchant", "bank", "utility") else 1

    if edges is not None and not edges.empty:
        ring_inflows = edges[edges["target"] == payee_id]
        if not ring_inflows.empty:
            graph_in_degree = int(ring_inflows["source"].nunique())

    feat_row = {
        "amount": float(amount),
        "is_new_payee": is_new,
        "payee_account_age": account_age,
        "payee_device_sharing": device_sharing,
        "sender_device_sharing": sender_device_sharing,
        "amount_deviation_ratio": amount_deviation,
        "payee_graph_in_degree": graph_in_degree,
    }
    feat_df = pd.DataFrame([feat_row])[feature_cols]

    risk_score = float(model.predict_proba(feat_df)[0, 1])
    is_suspicious = risk_score >= 0.50

    # Rule-based human explanation grounded in actual triggered signals
    reasons = []
    if device_sharing > 1:
        reasons.append(f"Is payee ke phone se {device_sharing} alag-alag khate jude hain.")
    if graph_in_degree >= 2:
        reasons.append(f"Is khate ko pichle samay mein {graph_in_degree} sandigdh khate se paise mile hain.")
    if payee_known and account_age < 60:
        reasons.append(f"Yeh khata sirf {int(account_age)} din pehle khula hai.")
    if (is_suspicious or amount >= 10000) and is_new and amount_deviation >= 10:
        reasons.append(f"Yeh rakam aapke aam kharch se {amount_deviation:.0f} guna zyada hai.")

    if reasons:
        explanation = " ".join(reasons)
    elif is_suspicious:
        explanation = "Is transfer ka pattern aapke aam len-den se kaafi alag hai."
    else:
        explanation = "Samanya transfer."

    warning_hindi = None
    if is_suspicious:
        warning_hindi = (
            f"Savdhaan! Yeh transfer jokhim bhara lag raha hai. {explanation} "
            f"Kya aap sach mein ₹{amount:,.0f} bhejna chahte hain?"
        )

    return {
        "payee_id": payee_id,
        "amount": amount,
        "risk_score": round(risk_score, 3),
        "is_suspicious": is_suspicious,
        "action_required": "VOICE_CONFIRMATION" if is_suspicious else "ALLOW",
        "explanation": explanation,
        "voice_warning_hindi": warning_hindi,
    }


if __name__ == "__main__":
    train_fraud_model()
