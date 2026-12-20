
import PiNetwork from "pi-backend";

const PAYMENT_ID = "UZVbirdqWiLrh0lE5mgt2937hqDJ";
const EXPECTED_UID = "9e4c9425-c113-4b87-bdfd-cf9b663cdd51";
const EXPECTED_AMOUNT = 0.01;

const EXPECTED_FROM =
  "GAZQK7XWOY7SXKORIXICWF5X6NLODMJFJDNRECH7BVPPI4Z6ZVWJ7WIP";

const EXPECTED_TO =
  "GB6YYH3WMYXU4C5EYRBX5EODJMYI2PELOZEABIAZ2ZSDTJ62Q7IHD5FL";

let inFlight = false;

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

  if (
    !expectedToken ||
    providedToken !== expectedToken.trim()
  ) {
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

  if (body.confirm !== "SEND_TESTNET_0_01") {
    return res.status(400).json({
      ok: false,
      error: "confirmation_required"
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

  let pi;
  let txid = null;

  try {
    pi = new PiNetwork(apiKey, walletSeed);

    // 1. قراءة الطلب الموجود فقط
    const payment = await pi.getPayment(PAYMENT_ID);

    // 2. التحقق من جميع بيانات التحويل
    if (
      payment.identifier !== PAYMENT_ID ||
      payment.user_uid !== EXPECTED_UID ||
      Number(payment.amount) !== EXPECTED_AMOUNT ||
      payment.network !== "Pi Testnet" ||
      payment.direction !== "app_to_user" ||
      payment.from_address !== EXPECTED_FROM ||
      payment.to_address !== EXPECTED_TO ||
      payment.memo !== "Omran Pi Market Testnet A2U" ||
      payment.metadata?.flow !== "a2u_testnet_verification" ||
      payment.status?.developer_approved !== true
    ) {
      return res.status(409).json({
        ok: false,
        stage: "payment_validation_failed",
        message: "Payment details do not match the approved test payment."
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

    // 3. إذا كان مكتملًا بالفعل، لا نعيد الإرسال
    if (payment.status?.developer_completed) {
      return res.status(200).json({
        ok: true,
        stage: "already_completed",
        payment_id: PAYMENT_ID,
        transaction: payment.transaction
      });
    }

    // 4. استخدام TXID موجود إن كانت المعاملة أُرسلت سابقًا
    txid = payment.transaction?.txid || null;

    // 5. إرسال المعاملة مرة واحدة عند عدم وجود TXID
    if (!txid) {
      try {
        txid = await pi.submitPayment(PAYMENT_ID);
      } catch (submitError) {
        // إعادة القراءة فقط لمعرفة هل أُرسلت المعاملة رغم الخطأ
        let latestPayment = null;

        try {
          latestPayment = await pi.getPayment(PAYMENT_ID);
        } catch {}

        txid = latestPayment?.transaction?.txid || null;

        if (!txid) {
          return res.status(502).json({
            ok: false,
            stage: "submission_uncertain",
            payment_id: PAYMENT_ID,
            message:
              "Submission was not confirmed. Check the payment status before retrying."
          });
        }
      }
    }

    // 6. إكمال الطلب باستخدام TXID
    let completedPayment;

    try {
      completedPayment = await pi.completePayment(
        PAYMENT_ID,
        txid
      );
    } catch (completeError) {
      return res.status(502).json({
        ok: false,
        stage: "submitted_completion_pending",
        payment_id: PAYMENT_ID,
        txid,
        message:
          "Transaction submission returned a TXID, but server completion is pending. Do not submit again."
      });
    }

    return res.status(200).json({
      ok: true,
      stage: "completion_response_received",
      payment_id: PAYMENT_ID,
      txid,
      network: completedPayment.network,
      status: completedPayment.status,
      transaction: completedPayment.transaction
    });

  } catch (error) {
    return res.status(500).json({
      ok: false,
      stage: "payment_processing_error",
      payment_id: PAYMENT_ID,
      txid,
      message:
        "Payment processing failed. Check the payment status before retrying."
    });

  } finally {
    inFlight = false;
  }
}
