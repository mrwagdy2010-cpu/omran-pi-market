// api/a2u-payout.js
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "method_not_allowed", message: "Use POST" });
  }

  const secretKey = process.env.PI_SECRET_KEY;
  if (!secretKey) {
    return res.status(500).json({
      error: "missing_secret_key",
      message: "PI_SECRET_KEY is not configured in Vercel Environment Variables."
    });
  }

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const uid = typeof body.uid === "string" ? body.uid.trim() : "";
  const amount = Number(body.amount ?? 0.01);
  const memo = typeof body.memo === "string" && body.memo.trim()
    ? body.memo.trim()
    : "Omran Pi Market Testnet A2U";

  if (!uid) {
    return res.status(400).json({
      error: "missing_uid",
      message: "uid is required for A2U payout."
    });
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({
      error: "invalid_amount",
      message: "amount must be a positive number."
    });
  }

  try {
    // الخطوة 1: إنشاء طلب A2U لدى Pi Platform API
    const createResponse = await fetch("https://api.minepi.com/v2/payments", {
      method: "POST",
      headers: {
        "Authorization": `Key ${secretKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        payment: {
          amount,
          memo,
          metadata: {
            uid,
            flow: "a2u_testnet_verification",
            source: "omran-pi-market-testnet"
          },
          uid
        }
      })
    });

    const rawText = await createResponse.text();
    let piData;
    try {
      piData = JSON.parse(rawText);
    } catch {
      piData = { raw: rawText };
    }

    if (!createResponse.ok) {
      return res.status(createResponse.status).json({
        error: piData?.error || "pi_api_error",
        error_message: piData?.error_message || "Pi API rejected A2U payment creation.",
        status: createResponse.status,
        sent_uid: uid,
        pi_response: piData
      });
    }

    // الخطوة 2: تنبيه صريح بأن توقيع/إرسال معاملة App Wallet على Testnet مطلوب قبل complete
    const paymentId = piData?.identifier;
    return res.status(200).json({
      ok: false,
      stage: "awaiting_app_wallet_tx_and_complete",
      payment_id: paymentId,
      uid,
      message:
        "Payment created on Pi API. Next required server steps: build/sign/submit Testnet App Wallet transaction with txid, then call /v2/payments/{id}/complete.",
      pi_response: piData
    });
  } catch (err) {
    return res.status(500).json({
      error: "payout_handler_exception",
      message: err?.message || "Unexpected server error while calling Pi API."
    });
  }
}
