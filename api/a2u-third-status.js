
import PiNetwork from "pi-backend";

const PAYMENT_ID = "QrYz4gTfZJgPLRN1qe5CyWyu922u";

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

    const pi = new PiNetwork(
      process.env.PI_SECRET_KEY,
      process.env.PI_WALLET_PRIVATE_SEED
    );

    const payment = await pi.getPayment(PAYMENT_ID);

    return res.status(200).json({
      ok: true,
      payment_id: payment.identifier,
      amount: payment.amount,
      user_uid: payment.Pioneer_uid,
      to_address: payment.to_address,
      status: payment.status,
      transaction: payment.transaction
    });

  } catch (error) {
    console.error("Third payment status error:", error);

    return res.status(500).json({
      ok: false,
      error: "Could not retrieve payment status"
    });
  }
}
