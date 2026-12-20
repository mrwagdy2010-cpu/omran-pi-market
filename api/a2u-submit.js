
import PiNetwork from "pi-backend";

const EXPECTED_AMOUNT = 0.01;
const EXPECTED_FROM =
  "GAZQK7XWOY7SXKORIXICWF5X6NLODMJFJDNRECH7BVPPI4Z6ZVWJ7WIP";

const EXPECTED_MEMO = "Omran Pi Market Testnet A2U";
const EXPECTED_FLOW = "a2u_testnet_verification";
const EXPECTED_SOURCE = "omran-pi-market-testnet";

let inFlight = false;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      ok: false,
      error: "method_not_allowed"
    });
  }

  const expectedToken = String(
    process.env.A2U_RECOVERY_TOKEN || ""
  ).trim();

  const providedToken = String(
    req.headers["x-recovery-token"] || ""
  ).trim();

  if (!expectedToken || providedToken !== expectedToken) {
    return res.status(401).json({
      ok: false,
      error: "unauthorized"
    });
  }

  let body = {};

  try {
    body = typeof req.body === "string"
      ? JSON.parse(req.body || "{}")
      : (req.body || {});
  } catch {
    return res.status(400).json({
      ok: false,
      error: "invalid_json"
    });
  }

  const paymentId = String(body.payment_id || "").trim();
  const expectedUid = String(body.user_uid || "").trim();
  const expectedTo = String(body.to_address || "").trim();

  if (
    !paymentId ||
    !expectedUid ||
    !expectedTo ||
    body.confirm !== "SEND_TESTNET_0_01"
  ) {
    return res.status(400).json({
      ok: false,
      error: "payment_details_and_confirmation_required"
    });
  }

  if (inFlight) {
    return res.status(409).json({
      ok: false,
      error: "payment_already_processing"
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

  inFlight = true;

  let txid = null;

  try {
    const pi = new PiNetwork(apiKey, walletSeed);

    // قراءة الطلب الموجود
    const payment = await pi.getPayment(paymentId);

    // التحقق من بيانات الطلب والشبكة
    if (
      payment.identifier !== paymentId ||
      payment.user_uid !== expectedUid ||
      payment.amount !== EXPECTED_AMOUNT &&
        Number(payment.amount) !== EXPECTED_AMOUNT ||
      payment.network !== "Pi Testnet" ||
      payment.direction !== "app_to_user" ||
      payment.from_address !== EXPECTED_FROM ||
      payment.to_address !== expectedTo ||
      payment.memo !== EXPECTED_MEMO ||
      payment.metadata?.uid !== expectedUid ||
      payment.metadata?.flow !== EXPECTED_FLOW ||
      payment.metadata?.source !== EXPECTED_SOURCE ||
      payment.status?.developer_approved !== true
    ) {
      return res.status(409).json({
        ok: false,
        stage: "payment_validation_failed",
        message: "Payment details do not match the approved Testnet payment."
      });
    }

    if (
      payment.status?.cancelled ||
      payment.status?.user_cancelled
    ) {
      return res.status(409).json({
        ok: false,
        stage: "payment_cancelled"
      });
    }

    if (payment.status?.developer_completed) {
      return res.status(200).json({
        ok: true,
        stage: "already_completed",
        payment_id: paymentId,
        transaction: payment.transaction
      });
    }

    // لا نرسل مرة ثانية إذا كان TXID موجودًا
    txid = payment.transaction?.txid || null;

    if (!txid) {
      try {
        txid = await pi.submitPayment(paymentId);
      } catch (submitError) {
        // إعادة القراءة للتحقق من نتيجة الإرسال
        let latestPayment;

        try {
          latestPayment = await pi.getPayment(paymentId);
        } catch {
          latestPayment = null;
        }

        txid = latestPayment?.transaction?.txid || null;

        if (!txid) {
          return res.status(502).json({
            ok: false,
            stage: "submission_uncertain",
            payment_id: paymentId,
            message: "Check payment status before retrying."
          });
        }
      }
    }

    // إكمال الطلب باستخدام TXID
    try {
      const completedPayment = await pi.completePayment(
        paymentId,
        txid
      );

      return res.status(200).json({
        ok: true,
        stage: "completion_response_received",
        payment_id: paymentId,
        txid,
        network: completedPayment.network,
        status: completedPayment.status,
        transaction: completedPayment.transaction
      });

    } catch (completeError) {
      return res.status(502).json({
        ok: false,
        stage: "submitted_completion_pending",
        payment_id: paymentId,
        txid,
        message: "Transaction submitted. Do not submit again; check completion status."
      });
    }

  } catch (error) {
    return res.status(500).json({
      ok: false,
      stage: "payment_processing_error",
      payment_id: paymentId,
      txid,
      message: "Check payment status before retrying."
    });

  } finally {
    inFlight = false;
  }
}
