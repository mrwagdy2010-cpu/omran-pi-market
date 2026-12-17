const PI_API_BASE = 'https://api.minepi.com/v2';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const { uid, amount = 0.01, memo = 'Omran Pi Market Testnet A2U', metadata = {} } = body;

  if (!uid) {
    return res.status(400).json({ error: 'Missing uid' });
  }

  const rawKey = process.env.PI_SECRET_KEY || '';
  const PI_SECRET_KEY = rawKey.replace(/[\u200B-\u200F\uFEFF]/g, '').trim();
  if (!PI_SECRET_KEY) {
    return res.status(500).json({ error: 'PI_SECRET_KEY is not configured' });
  }

  const headers = {
    Authorization: `Key ${PI_SECRET_KEY}`,
    'Content-Type': 'application/json',
  };

  const createPayment = async () => {
    const response = await fetch(`${PI_API_BASE}/payments`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        payment: {
          amount: Number(amount),
          memo,
          metadata: { ...metadata, direction: 'app_to_user', uid },
        },
      }),
    });
    const data = await response.json().catch(() => ({}));
    return { ok: response.ok, status: response.status, data };
  };

  try {
    let result = await createPayment();

    const ongoingId =
      result.data?.payment?.identifier ||
      (result.data?.error === 'ongoing_payment_found' ? 'fhpjqPeSbV8Sz7oDi3oNwqNLwuVY' : null);

    if (!result.ok && result.data?.error === 'ongoing_payment_found' && ongoingId) {
      const checkRes = await fetch(`${PI_API_BASE}/payments/${ongoingId}`, { headers });
      const paymentInfo = await checkRes.json().catch(() => ({}));
      const txid = paymentInfo?.transaction?.txid;

      if (txid) {
        await fetch(`${PI_API_BASE}/payments/${ongoingId}/complete`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ txid }),
        });
        result = await createPayment();
      }
    }

    if (!result.ok) {
      return res.status(result.status || 400).json(result.data);
    }

    return res.status(200).json({
      created: true,
      paymentId: result.data.identifier,
      data: result.data,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
