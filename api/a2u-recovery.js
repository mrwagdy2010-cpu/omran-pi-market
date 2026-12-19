
const crypto = require("crypto");

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({
      ok: false,
      message: "POST method required"
    });
  }

  const expected = String(
    process.env.A2U_RECOVERY_TOKEN || ""
  ).trim();

  const provided = String(
    req.headers["x-recovery-token"] || ""
  ).trim();

  if (!expected || !provided) {
    return res.status(401).json({
      ok: false,
      message: "Recovery authorization required"
    });
  }

  const a = Buffer.from(expected);
  const b = Buffer.from(provided);

  if (
    a.length !== b.length ||
    !crypto.timingSafeEqual(a, b)
  ) {
    return res.status(401).json({
      ok: false,
      message: "Unauthorized"
    });
  }

  const apiKey = process.env.PI_SECRET_KEY;

  if (!apiKey) {
    return res.status(500).json({
      ok: false,
      message: "PI_SECRET_KEY is missing"
    });
  }

  try {
    const response = await fetch(
      "https://api.minepi.com/v2/payments/incomplete_server_payments",
      {
        method: "GET",
        headers: {
          Authorization: `Key ${apiKey}`,
          "Content-Type": "application/json"
        }
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        ok: false,
        message: "Pi API request failed",
        details: data
      });
    }

    const payments =
      data.incomplete_server_payments || [];

    return res.status(200).json({
      ok: true,
      count: payments.length,
      payments: payments.map((p) => ({
        payment_id: p.identifier,
        user_uid: p.user_uid,
        amount: p.amount,
        memo: p.memo,
        network: p.network,
        direction: p.direction,
        from_address: p.from_address,
        to_address: p.to_address,
        created_at: p.created_at,
        metadata: p.metadata,
        status: p.status,
        transaction: p.transaction
          ? {
              txid: p.transaction.txid,
              verified: p.transaction.verified
            }
          : null
      }))
    });

  } catch (error) {
    return res.status(500).json({
      ok: false,
      message: "Recovery check failed",
      error: error.message
    });
  }
};
