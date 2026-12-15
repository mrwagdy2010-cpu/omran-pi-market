// Vercel Serverless Function — App to User (Testnet)
// Route: POST /api/a2u-payout
// Env: PI_SECRET_KEY (Testnet Pi app secret)

const PI_API_BASE = 'https://api.minepi.com/v2';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
  const { uid, amount = 0.01, memo = 'Omran Pi Market Testnet A2U', metadata = {} } = body;

  if (!uid) {
    return res.status(400).json({ error: 'Missing recipient uid' });
  }

  const PI_SECRET_KEY = (process.env.PI_SECRET_KEY || '').replace(/[^\x20-\x7E]/g, '').trim();
  if (!PI_SECRET_KEY) {
    return res.status(500).json({ error: 'PI_SECRET_KEY is not configured' });
  }

  try {
    const response = await fetch(`${PI_API_BASE}/payments`, {
      method: 'POST',
      headers: {
        Authorization: `Key ${PI_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        payment: {
          amount: Number(amount),
          memo,
          metadata: { ...metadata, direction: 'app_to_user', network: 'testnet' },
          uid,
        },
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(response.status).json({ error: data });
    }

    return res.status(200).json({
      created: true,
      paymentId: data.identifier,
      data,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
