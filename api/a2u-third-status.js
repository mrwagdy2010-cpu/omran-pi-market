
import PiNetwork from "pi-backend";

const PAYMENT_ID = "QrYz4gTfZJgPLRN1qe5CyWyu922u";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false });
  }

  const token = req.headers.authorization?.replace(/^Bearer\s+/i, "");

  if (!process.env.A2U_RECOVERY_TOKEN ||
      token !== process.env.A2U_RECOVERY_TOKEN) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }

  try {
    const pi = new PiNetwork(
      process.env.PI_SECRET_KEY,
      process.env.PI_WALLET_PRIVATE_SEED
    );

    const p = await pi.getPayment(PAYMENT_ID);

    return res.status(200).json({
      ok: true,
      payment_id: p.identifier,
      user_uid: p.user_uid,
      amount: p.amount,
      memo: p.memo,
      metadata: p.metadata,
      network: p.network,
      direction: p.direction,
      from_address: p.from_address,
      to_address: p.to_address,
      status: p.status,
      transaction: p.transaction
    });
  } catch (error) {
    return res.status(500).json({
      ok: false,
      error: "payment_lookup_failed"
    });
  }
}
