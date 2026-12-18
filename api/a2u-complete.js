// api/a2u-complete.js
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
  const paymentId = typeof body.paymentId === "string" ? body.paymentId.trim() : "";
  const txid = typeof body.txid === "string" ? body.txid.trim() : "";

  if (!paymentId || !txid) {
    return res.status(400).json({
      error: "missing_params",
      message: "Both paymentId and txid are required to complete A2U."
    });
  }

  try {
    const response = await fetch(
      `https://api.minepi.com/v2/payments/${encodeURIComponent(paymentId)}/complete`,
      {
        method: "POST",
        headers: {
          "Authorization": `Key ${secretKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ txid })
      }
    );

    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }

    return res.status(response.status).json({
      ok: response.ok,
      payment_id: paymentId,
      txid,
      pi_response: data
    });
  } catch (err) {
    return res.status(500).json({
      error: "complete_handler_exception",
      message: err?.message || "Unexpected server error during complete."
    });
  }
}
