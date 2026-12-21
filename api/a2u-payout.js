
import PiNetwork from "pi-backend";

const AMOUNT = 0.01;
const MEMO = "Omran Pi Market Testnet A2U";
const FLOW = "a2u_testnet_verification";
const SOURCE = "omran-pi-market-testnet";

const APP_WALLET =
  "GAZQK7XWOY7SXKORIXICWF5X6NLODMJFJDNRECH7BVPPI4Z6ZVWJ7WIP";

let inFlight = false;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      ok: false,
      error: "method_not_allowed"
    });
  }

  if (inFlight) {
    return res.status(409).json({
      ok: false,
      error: "payment_already_processing",
      message: "هناك عملية تحويل قيد التنفيذ. انتظر نتيجتها."
    });
  }

  const apiKey = process.env.PI_SECRET_KEY;
  const walletSeed = process.env.PI_WALLET_PRIVATE_SEED;
  const adminUid = String(process.env.A2U_ADMIN_UID || "").trim();

  if (!apiKey || !walletSeed || !adminUid) {
    return res.status(500).json({
      ok: false,
      error: "missing_server_configuration",
      message: "تأكد من إعداد PI_SECRET_KEY و PI_WALLET_PRIVATE_SEED و A2U_ADMIN_UID."
    });
  }

  const authorization = String(req.headers.authorization || "");
  const accessToken = authorization.startsWith("Bearer ")
    ? authorization.slice(7).trim()
    : "";

  if (!accessToken) {
    return res.status(401).json({
      ok: false,
      error: "missing_pi_login",
      message: "يجب تسجيل الدخول إلى Pi أولًا."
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

  const uid = typeof body.uid === "string" ? body.uid.trim() : "";

  if (!uid) {
    return res.status(400).json({
      ok: false,
      error: "missing_uid",
      message: "أدخل UID المستلم."
    });
  }

  if (uid === adminUid) {
    return res.status(400).json({
      ok: false,
      error: "self_payment_not_allowed",
      message: "لا يمكن إرسال التحويل إلى حساب صاحب المتجر نفسه."
    });
  }

  inFlight = true;
  let paymentId = null;
  let txid = null;

  try {
    // التحقق من هوية صاحب المتجر عن طريق جلسة Pi
    const meResponse = await fetch("https://api.minepi.com/v2/me", {
      headers: {
        Authorization: `Bearer ${accessToken}`
      }
    });

    if (!meResponse.ok) {
      return res.status(401).json({
        ok: false,
        error: "pi_authentication_failed",
        message: "تعذر التحقق من حساب Pi. سجّل الدخول مرة أخرى."
      });
    }

    const me = await meResponse.json();

    if (String(me.uid || "").trim() !== adminUid) {
      return res.status(403).json({
        ok: false,
        error: "not_store_owner",
        message: "هذا الإجراء مخصص لصاحب المتجر فقط."
      });
    }

    const pi = new PiNetwork(apiKey, walletSeed);

    // فحص أي معاملة معلقة قبل إنشاء معاملة جديدة
    const incomplete = await pi.getIncompleteServerPayments();
    const pendingPayments = Array.isArray(incomplete) ? incomplete : [];

    if (pendingPayments.length > 1) {
      return res.status(409).json({
        ok: false,
        error: "multiple_pending_payments",
        message: "توجد أكثر من معاملة معلقة. يجب مراجعتها قبل أي تحويل جديد."
      });
    }

    if (pendingPayments.length === 1) {
      const pending = pendingPayments[0];

      if (String(pending.user_uid || "").trim() !== uid) {
        return res.status(409).json({
          ok: false,
          error: "pending_payment_exists",
          payment_id: pending.identifier,
          pending_uid: pending.user_uid,
          message: "توجد معاملة معلقة لمستلم سابق. أدخل UID هذا المستلم لاستكمالها أولًا."
        });
      }

      paymentId = pending.identifier;
    } else {
      // إنشاء تحويل جديد باستخدام UID مباشرة
      paymentId = await pi.createPayment({
        amount: AMOUNT,
        memo: MEMO,
        metadata: {
          uid,
          flow: FLOW,
          source: SOURCE
        },
        uid
      });
    }

    if (!paymentId) {
      return res.status(502).json({
        ok: false,
        error: "payment_id_missing",
        message: "لم يتم الحصول على رقم طلب التحويل من Pi."
      });
    }

    let payment = await pi.getPayment(paymentId);

    // التأكد من أن الطلب يخص التحويل الصحيح وعلى Testnet
    const valid =
      payment.identifier === paymentId &&
      String(payment.user_uid || "").trim() === uid &&
      Number(payment.amount) === AMOUNT &&
      payment.network === "Pi Testnet" &&
      payment.direction === "app_to_user" &&
      payment.from_address === APP_WALLET &&
      payment.memo === MEMO &&
      payment.metadata?.uid === uid &&
      payment.metadata?.flow === FLOW &&
      payment.metadata?.source === SOURCE &&
      payment.status?.developer_approved === true &&
      !payment.status?.cancelled &&
      !payment.status?.user_cancelled;

    if (!valid) {
      return res.status(409).json({
        ok: false,
        stage: "payment_validation_failed",
        payment_id: paymentId,
        message: "بيانات التحويل لا تطابق شروط تحويل Testnet الآمن."
      });
    }

    if (
      payment.status?.developer_completed === true &&
      payment.status?.transaction_verified === true
    ) {
      return res.status(200).json({
        ok: true,
        stage: "already_completed",
        payment_id: paymentId,
        transaction: payment.transaction,
        message: "هذه المعاملة مكتملة بالفعل."
      });
    }

    // لا نعيد إرسال معاملة لها TXID بالفعل
    txid = payment.transaction?.txid || null;

    if (!txid) {
      try {
        txid = await pi.submitPayment(paymentId);
      } catch (submitError) {
        // قد يكون الإرسال تم رغم حدوث خطأ في الاستجابة
        payment = await pi.getPayment(paymentId);
        txid = payment.transaction?.txid || null;

        if (!txid) {
          return res.status(202).json({
            ok: false,
            stage: "submission_uncertain",
            payment_id: paymentId,
            message: "نتيجة الإرسال غير مؤكدة. لا تضغط إرسال مرة أخرى؛ يجب فحص حالة المعاملة."
          });
        }
      }
    }

    // إكمال التحويل
    try {
      await pi.completePayment(paymentId, txid);
    } catch (completeError) {
      // نعيد الفحص بدل تكرار إرسال التحويل
    }

    const finalPayment = await pi.getPayment(paymentId);

    if (
      finalPayment.status?.developer_completed === true &&
      finalPayment.status?.transaction_verified === true &&
      finalPayment.transaction?.txid
    ) {
      return res.status(200).json({
        ok: true,
        stage: "completed_and_verified",
        payment_id: paymentId,
        txid: finalPayment.transaction.txid,
        network: finalPayment.network,
        status: finalPayment.status,
        message: "تم التحويل والتحقق منه بنجاح على Pi Testnet."
      });
    }

    return res.status(202).json({
      ok: false,
      stage: "completion_pending",
      payment_id: paymentId,
      txid: finalPayment.transaction?.txid || txid,
      status: finalPayment.status,
      message: "التحويل لم يكتمل التحقق منه بعد. لا تنشئ تحويلًا جديدًا."
    });

  } catch (error) {
    return res.status(500).json({
      ok: false,
      error: "a2u_processing_error",
      payment_id: paymentId,
      txid,
      message: "حدث خطأ أثناء معالجة التحويل. افحص حالة المعاملة قبل إعادة المحاولة."
    });
  } finally {
    inFlight = false;
  }
}
