// api/a2u-complete.js
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "method_not_allowed", message: "Use POST" });
  }

  const secretKey = process.env.PI_SECRET_KEY;
  if (!secretKey) {
    return res.status(500).json({
      ok: false,
      error: "missing_secret_key",
      message: "PI_SECRET_KEY is not configured in Vercel Environment Variables."
    });
  }

  let body = {};
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  } catch {
    return res.status(400).json({ ok: false, error: "invalid_json", message: "Invalid JSON body." });
  }

  const paymentId = String(
    body.paymentId ?? body.payment_id ?? body.paymentID ?? body.id ?? ""
  ).trim();

  const txid = String(
    body.txid ?? body.txId ?? body.tx_id ?? ""
  ).trim();

  if (!paymentId || !txid) {
    return res.status(400).json({
      ok: false,
      error: "missing_params",
      message: "Provide paymentId (or payment_id) and txid.",
      received_keys: Object.keys(body)
    });
  }

  const headers = {
    Authorization: `Key ${secretKey}`,
    "Content-Type": "application/json"
  };

  try {
    // 1) فحص حالة الدفعة قبل الإتمام
    const checkRes = await fetch(
      `https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId)}`,
      { method: "GET", headers }
    );

    const checkText = await checkRes.text();
    let paymentData;
    try {
      paymentData = JSON.parse(checkText);
    } catch {
      paymentData = { raw: checkText };
    }

    if (!checkRes.ok) {
      return res.status(checkRes.status).json({
        ok: false,
        stage: "fetch_payment_failed",
        payment_id: paymentId,
        pi_response: paymentData
      });
    }

    // 2) إتمام الدفعة بعد توفر txid
    const completeRes = await fetch(
      `https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId)}/complete`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ txid })
      }
    );

    const completeText = await completeRes.text();
    let completeData;
    try {
      completeData = JSON.parse(completeText);
    } catch {
      completeData = { raw: completeText };
    }

    return res.status(completeRes.status).json({
      ok: completeRes.ok,
      stage: completeRes.ok ? "completed" : "complete_failed",
      payment_id: paymentId,
      txid,
      direction: paymentData?.direction ?? null,
      network: paymentData?.network ?? null,
      pi_response: completeData
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      stage: "handler_exception",
      error: "a2u_complete_exception",
      message: err?.message || "Unexpected server error."
    });
  }
}
