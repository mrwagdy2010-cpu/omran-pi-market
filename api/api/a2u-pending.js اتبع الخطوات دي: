
import PiNetwork from "pi-backend";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      ok: false,
      error: "Method not allowed"
    });
  }

  try {
    const token = req.headers.authorization?.replace(/^Bearer\s+/i, "");

    if (
      !process.env.A2U_RECOVERY_TOKEN ||
      token !== process.env.A2U_RECOVERY_TOKEN
    ) {
      return res.status(401).json({
        ok: false,
        error: "Unauthorized"
      });
    }

    if (
      !process.env.PI_SECRET_KEY ||
      !process.env.PI_WALLET_PRIVATE_SEED
    ) {
      return res.status(500).json({
        ok: false,
        error: "Missing Pi server credentials"
      });
    }

    const pi = new PiNetwork(
      process.env.PI_SECRET_KEY,
      process.env.PI_WALLET_PRIVATE_SEED
    );

    const result = await pi.getIncompleteServerPayments();

    const payments = Array.isArray(result)
      ? result
      : Array.isArray(result?.payments)
        ? result.payments
        : [];

    return res.status(200).json({
      ok: true,
      count: payments.length,
      payments
    });

  } catch (error) {
    console.error("A2U pending check error:", error);

    return res.status(500).json({
      ok: false,
      error: "Could not retrieve pending payments"
    });
  }
}
