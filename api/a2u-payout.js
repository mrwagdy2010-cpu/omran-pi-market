// api/a2u-payout.js
const PI_API_BASE = "https://api.minepi.com/v2";

async function piRequest(path, { method = "GET", body, secretKey } = {}) {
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
  const secretKey = process.env.PI_SECRET_KEY;
  if (!secretKey) {
    return res.status(500).json({ error: "missing_pi_secret_key" });
  }

  // 1) فحص دفعة مباشرة: GET /api/a2u-payout?paymentId=fhpjqPeSbV8Sz7oDi3oNwqNLwuVY
  if (req.method === "GET") {
    const paymentId = req.query?.paymentId;
    if (!paymentId) {
      return res.status(400).json({ error: "paymentId_required" });
    }
    const check = await piRequest(`/payments/${encodeURIComponent(paymentId)}`);
    return res.status(check.status).json(check.data);
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "method_not_allowed" });
  }

  const { action = "payout", uid, amount = "0.01", memo = "Omran Pi Market Testnet A2U", paymentId } = req.body || {};

  // 2) فحص أو محاولة إكمال دفعة محددة
  if (action === "inspect" || action === "complete_existing") {
    if (!paymentId) {
      return res.status(400).json({ error: "paymentId_required" });
    }

    const current = await piRequest(`/payments/${encodeURIComponent(paymentId)}`);
    if (!current.ok) {
      return res.status(current.status).json({ error: "inspect_failed", details: current.data });
    }

    const txid = current.data?.transaction?.txid || null;
    const isCompleted = Boolean(current.data?.status?.developer_completed);

    if (isCompleted) {
      return res.status(200).json({ status: "already_completed", payment: current.data });
    }

    if (!txid) {
      return res.status(409).json({
        error: "stuck_without_txid",
        message: "الدفعة عالقة بدون txid على خوادم Pi؛ لا يمكن إغلاقها بـ /complete من الكود.",
        payment: current.data,
      });
    }

    const completed = await piRequest(`/payments/${encodeURIComponent(paymentId)}/complete`, {
      method: "POST",
      body: { txid },
      secretKey,
    });

    return res.status(completed.status).json({
      status: completed.ok ? "completed" : "complete_failed",
      txid,
      details: completed.data,
    });
  }

  // 3) إنشاء دفعة A2U جديدة مع معالجة ongoing_payment_found
  if (!uid) {
    return res.status(400).json({ error: "uid_required" });
  }

  const created = await piRequest("/payments", {
    method: "POST",
    body: {
      payment: {
        amount: String(amount),
        memo,
        metadata: { direction: "app_to_user", network: "testnet" },
        uid,
      },
    },
    secretKey,
  });

  if (created.ok) {
    return res.status(200).json({ status: "created", payment: created.data });
  }

  const ongoingPayment = created.data?.payment;
  const ongoingId = ongoingPayment?.identifier;

  if (created.data?.error === "ongoing_payment_found" && ongoingId) {
    const inspected = await piRequest(`/payments/${encodeURIComponent(ongoingId)}`);
    const txid = inspected.data?.transaction?.txid || null;

    if (txid) {
      const completed = await piRequest(`/payments/${encodeURIComponent(ongoingId)}/complete`, {
        method: "POST",
        body: { txid },
        secretKey,
      });
      if (completed.ok) {
        return res.status(200).json({
          status: "recovered_previous_payment",
          recovered_identifier: ongoingId,
          message: "تم إكمال الدفعة السابقة؛ أعد إرسال الدفعة الجديدة مرة واحدة.",
        });
      }
    }

    return res.status(409).json({
      error: "ongoing_payment_found",
      identifier: ongoingId,
      transaction: inspected.data?.transaction ?? null,
      status_flags: inspected.data?.status ?? null,
      message: "توجد دفعة عالقة بدون txid؛ أوقف الإرسال المتكرر واطلب فك قفلها من دعم Pi.",
    });
  }

  return res.status(created.status).json(created.data);
}
