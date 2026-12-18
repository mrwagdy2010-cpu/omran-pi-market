// api/a2u-payout.js
const PI_API_BASE = "https://api.minepi.com/v2";

function cleanSecretKey(raw) {
  return String(raw || "")
    .replace(/[\u200B-\u200F\uFEFF]/g, "")
    .trim();
}

function parseJsonBody(req) {
  if (!req.body) return {};
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return req.body;
}

async function piRequest(secretKey, path, { method = "GET", body } = {}) {
  const res = await fetch(`${PI_API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Key ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }

  return { ok: res.ok, status: res.status, data };
}

export default async function handler(req, res) {
  const secretKey = cleanSecretKey(process.env.PI_SECRET_KEY);
  if (!secretKey) {
    return res.status(500).json({ error: "missing_pi_secret_key" });
  }

  // 1) فحص دفعة مباشرة: GET /api/a2u-payout?paymentId=...
  if (req.method === "GET") {
    const paymentId = String(req.query?.paymentId || "").trim();
    if (!paymentId) {
      return res.status(400).json({ error: "paymentId_required" });
    }
    const check = await piRequest(secretKey, `/payments/${paymentId}`);
    return res.status(check.status).json(check.data);
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "method_not_allowed" });
  }

  const body = parseJsonBody(req);
  const {
    action = "payout",
    paymentId: rawPaymentId,
    uid,
    amount = "0.01",
    memo = "Omran Pi Market Testnet A2U",
    txid: rawTxid,
  } = body;

  const paymentId = String(rawPaymentId || "").trim();
  const txid = String(rawTxid || "").trim();

  // 2) فحص أو إكمال دفعة محددة: action = "inspect" | "complete"
  if (action === "inspect" || action === "complete") {
    if (!paymentId) {
      return res.status(400).json({ error: "paymentId_required" });
    }

    const current = await piRequest(secretKey, `/payments/${paymentId}`);
    if (!current.ok) {
      return res.status(current.status).json({
        error: "inspect_failed",
        details: current.data,
      });
    }

    const existingTxid = String(current.data?.transaction?.txid || "").trim();
    const isCompleted = Boolean(current.data?.status?.developer_completed);

    if (isCompleted) {
      return res.status(200).json({
        status: "already_completed",
        identifier: paymentId,
        txid: existingTxid || null,
        payment: current.data,
      });
    }

    if (action === "inspect") {
      return res.status(200).json({
        status: "inspected",
        identifier: paymentId,
        txid: existingTxid || null,
        payment: current.data,
      });
    }

    const finalTxid = existingTxid || txid;
    if (!finalTxid) {
      return res.status(409).json({
        error: "stuck_without_txid",
        message: "الدفعة بدون txid؛ أتمم إرسالها على Testnet أولاً ثم مرّر txid.",
        payment: current.data,
      });
    }

    const completed = await piRequest(secretKey, `/payments/${paymentId}/complete`, {
      method: "POST",
      body: { txid: finalTxid },
    });

    return res.status(completed.status).json({
      status: completed.ok ? "completed" : "complete_failed",
      identifier: paymentId,
      txid: finalTxid,
      details: completed.data,
    });
  }

  // 3) إنشاء دفعة A2U جديدة
  const cleanUid = String(uid || "").trim();
  if (!cleanUid) {
    return res.status(400).json({ error: "uid_required" });
  }

  const created = await piRequest(secretKey, "/payments", {
    method: "POST",
    body: {
      payment: {
        amount: String(amount),
        memo,
        metadata: { direction: "app_to_user", uid: cleanUid },
      },
    },
  });

  if (created.ok) {
    return res.status(200).json({
      status: "created",
      payment: created.data,
    });
  }

  const ongoingId =
    created.data?.payment?.identifier ||
    created.data?.identifier ||
    paymentId ||
    null;

  let inspectedData = null;
  if (ongoingId) {
    const inspected = await piRequest(secretKey, `/payments/${ongoingId}`);
    if (inspected.ok) {
      inspectedData = inspected.data;
    }
  }

  const ongoingTxid = String(inspectedData?.transaction?.txid || "").trim();
  if (created.data?.error === "ongoing_payment_found" && ongoingId && ongoingTxid) {
    const completed = await piRequest(secretKey, `/payments/${ongoingId}/complete`, {
      method: "POST",
      body: { txid: ongoingTxid },
    });

    if (completed.ok) {
      return res.status(200).json({
        status: "recovered_previous_payment",
        recovered_identifier: ongoingId,
        txid: ongoingTxid,
        message: "تم إغلاق الدفعة السابقة؛ أعد إرسال الدفعة الجديدة مرة واحدة.",
      });
    }
  }

  if (created.data?.error === "ongoing_payment_found") {
    return res.status(409).json({
      error: "ongoing_payment_found",
      identifier: ongoingId,
      transaction: inspectedData?.transaction ?? null,
      status_flags: inspectedData?.status ?? null,
      message: "توجد دفعة عالقة بدون txid؛ أوقف الإرسال المتكرر.",
    });
  }

  return res.status(created.status).json(created.data);
}
