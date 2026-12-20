
import PiNetwork from "pi-backend";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      ok: false,
      error: "method_not_allowed"
    });
  }

  const expectedToken = process.env.A2U_RECOVERY_TOKEN;
  const providedToken = String(
    req.headers["x-recovery-token"] || ""
  ).trim();

  if (!expectedToken || providedToken !== expectedToken.trim()) {
    return res.status(401).json({
      ok: false,
      error: "unauthorized"
    });
  }

  const apiKey = process.env.PI_SECRET_KEY;
  const walletSeed = process.env.PI_WALLET_PRIVATE_SEED;

  if (!apiKey || !walletSeed) {
    return res.status(500).json({
      ok: false,
      error: "missing_wallet_configuration"
    });
  }

  const paymentId = "UZVbirdqWiLrh0lE5mgt2937hqDJ";

  try {
    const pi = new PiNetwork(apiKey, walletSeed);
    const payment = await pi.getPayment(paymentId);

    return res.status(200).json({
      ok: true,
      check_only: true,
      payment: {
        identifier: payment.identifier,
        user_uid: payment.user_uid,
        amount: payment.amount,
        network: payment.network,
        direction: payment.direction,
        from_address: payment.from_address,
        to_address: payment.to_address,
        status: payment.status,
        transaction: payment.transaction
      }
    });
  } catch (error) {
    return res.status(500).json({
      ok: false,
      error: "sdk_check_failed",
      message: error.message || "Unknown SDK error"
    });
  }
}
