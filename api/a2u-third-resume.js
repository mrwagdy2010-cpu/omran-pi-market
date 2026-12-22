
import PiNetwork from "pi-backend";

const PAYMENT_ID = "QrYz4gTfZJgPLRN1qe5CyWyu922u";
const EXPECTED_UID = "930d288a-2807-43d6-98d4-d65a68fd250a";
const EXPECTED_AMOUNT = 0.01;
const EXPECTED_ADDRESS =
  "GDKCXYNDCDDFM7ETW3WSEH7UJ6EQ3I65Q3SE462GMEXA7KG325U2DIJ7";
const APP_WALLET =
  "GAZQK7XWOY7SXKORIXICWF5X6NLODMJFJDNRECH7BVPPI4Z6ZVWJ7WIP";
const MEMO = "Omran Pi Market Testnet A2U";

let inFlight = false;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "method_not_allowed" });
  }

  const token = req.headers.authorization?.replace(/^Bearer\s+/i, "");

  if (!process.env.A2U_RECOVERY_TOKEN ||
      token !== process.env.A2U_RECOVERY_TOKEN) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }

  if (inFlight) {
    return res.status(409).json({ ok: false, error: "already_processing" });
  }

  if (!process.env.PI_SECRET_KEY || !process.env.PI_WALLET_PRIVATE_SEED) {
    return res.status(500).json({ ok: false, error: "missing_credentials" });
  }

  inFlight = true;

  try {
    const pi = new PiNetwork(
      process.env.PI_SECRET_KEY,
      process.env.PI_WALLET_PRIVATE_SEED
    );

    let payment = await pi.getPayment(PAYMENT_ID);

    // التحقق من هوية المعاملة قبل أي إرسال
    const valid =
      payment.identifier === PAYMENT_ID &&
      payment.user_uid === EXPECTED_UID &&
      Number(payment.amount) === EXPECTED_AMOUNT &&
      payment.to_address === EXPECTED_ADDRESS &&
      payment.from_address === APP_WALLET &&
      payment.network === "Pi Testnet" &&
      payment.direction === "app_to_user" &&
      payment.memo === MEMO &&
      payment.status?.developer_approved === true &&
      payment.status?.cancelled !== true &&
      payment.status?.user_cancelled !== true;

    if (!valid) {
      return res.status(409).json({
        ok: false,
        stage: "validation_failed",
        payment_id: PAYMENT_ID,
        message: "بيانات المعاملة لا تطابق المستلم أو شروط Testnet."
      });
    }

    if (payment.status?.developer_completed === true &&
        payment.status?.transaction_verified === true) {
      return res.status(200).json({
        ok: true,
        stage: "already_completed",
        payment_id: PAYMENT_ID,
        transaction: payment.transaction
      });
    }

    // لا نرسل مرة أخرى إذا كان هناك TXID موجود بالفعل
    let txid = payment.transaction?.txid || null;

    if (!txid) {
      try {
        txid = await pi.submitPayment(PAYMENT_ID);
      } catch (error) {
        payment = await pi.getPayment(PAYMENT_ID);
        txid = payment.transaction?.txid || null;

        if (!txid) {
          return res.status(502).json({
            ok: false,
            stage: "submit_failed",
            payment_id: PAYMENT_ID,
            message: "Pi لم تؤكد إرسال التحويل.",
            details: String(error.message || "Unknown error")
          });
        }
      }
    }

    if (!txid) {
      return res.status(502).json({
        ok: false,
        stage: "txid_missing",
        payment_id: PAYMENT_ID
      });
    }

    // إكمال نفس المعاملة باستخدام TXID
    try {
      await pi.completePayment(PAYMENT_ID, txid);
    } catch (error) {
      // نفحص الحالة النهائية قبل إصدار أي حكم
    }

    const finalPayment = await pi.getPayment(PAYMENT_ID);

    const completed =
      finalPayment.status?.developer_completed === true &&
      finalPayment.status?.transaction_verified === true &&
      !!finalPayment.transaction?.txid;

    return res.status(completed ? 200 : 202).json({
      ok: completed,
      stage: completed ? "completed_and_verified" : "completion_pending",
      payment_id: PAYMENT_ID,
      txid: finalPayment.transaction?.txid || txid,
      status: finalPayment.status,
      transaction: finalPayment.transaction
    });

  } catch (error) {
    return res.status(500).json({
      ok: false,
      stage: "processing_error",
      payment_id: PAYMENT_ID,
      message: String(error.message || "Unknown error")
    });
  } finally {
    inFlight = false;
  }
}
