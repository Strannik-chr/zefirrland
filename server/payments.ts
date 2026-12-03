import crypto from 'crypto';

export type PaymentProviderName = 'yookassa' | 'tbank';

export interface CreateCheckoutInput {
  orderId: string;
  courseId: string;
  courseTitle: string;
  amountKopecks: number;
  customerEmail: string;
  returnUrl: string;
}

export interface CheckoutSessionResult {
  provider: PaymentProviderName;
  configured: boolean;
  idempotencyKey: string;
  providerPaymentId: string | null;
  checkoutUrl: string | null;
  status: 'awaiting_provider_credentials' | 'redirect_ready';
  message: string;
  amountKopecks: number;
  currency: 'RUB';
}

export interface WebhookVerificationResult {
  valid: boolean;
  duplicate: boolean;
  eventId: string | null;
  orderId: string | null;
  paymentStatus: 'succeeded' | 'canceled' | 'refunded' | 'unknown';
  reason: string;
}

export interface PaymentProvider {
  readonly name: PaymentProviderName;
  isConfigured(): boolean;
  createCheckout(input: CreateCheckoutInput): Promise<CheckoutSessionResult>;
  verifyWebhook(rawBody: string, signatureHeader: string | undefined): WebhookVerificationResult;
}

// Replay-attack protection cache (eventId -> timestamp)
const processedWebhookEvents = new Map<string, number>();

function registerWebhookEvent(eventId: string): boolean {
  const now = Date.now();
  // Prune events older than 24h
  for (const [id, ts] of processedWebhookEvents.entries()) {
    if (now - ts > 24 * 60 * 60 * 1000) processedWebhookEvents.delete(id);
  }
  if (processedWebhookEvents.has(eventId)) return false;
  processedWebhookEvents.set(eventId, now);
  return true;
}

function safeCompareHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a.toLowerCase(), 'utf8');
  const bufB = Buffer.from(b.toLowerCase(), 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

class YooKassaAdapter implements PaymentProvider {
  readonly name: PaymentProviderName = 'yookassa';

  isConfigured(): boolean {
    return Boolean(process.env.YOOKASSA_SHOP_ID && process.env.YOOKASSA_SECRET_KEY);
  }

  async createCheckout(input: CreateCheckoutInput): Promise<CheckoutSessionResult> {
    const idempotencyKey = crypto
      .createHash('sha256')
      .update(`yookassa:${input.orderId}:${input.amountKopecks}`)
      .digest('hex')
      .slice(0, 36);

    if (!this.isConfigured()) {
      return {
        provider: this.name,
        configured: false,
        idempotencyKey,
        providerPaymentId: null,
        checkoutUrl: null,
        status: 'awaiting_provider_credentials',
        message:
          'Заказ зарегистрирован в статусе pending. Для автоматического перехода на hosted checkout ЮKassa укажите YOOKASSA_SHOP_ID и YOOKASSA_SECRET_KEY в переменных окружения сервера. Доступ к курсу выдаётся исключительно после подтверждения оплаты.',
        amountKopecks: input.amountKopecks,
        currency: 'RUB',
      };
    }

    const rublesValue = (input.amountKopecks / 100).toFixed(2);
    const authToken = Buffer.from(
      `${process.env.YOOKASSA_SHOP_ID}:${process.env.YOOKASSA_SECRET_KEY}`
    ).toString('base64');

    const response = await fetch('https://api.yookassa.ru/v3/payments', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authToken}`,
        'Idempotence-Key': idempotencyKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: { value: rublesValue, currency: 'RUB' },
        capture: true,
        confirmation: { type: 'redirect', return_url: input.returnUrl },
        description: `ZEFIRELLE — ${input.courseTitle} (Заказ ${input.orderId})`,
        metadata: { order_id: input.orderId, course_id: input.courseId },
        receipt: {
          customer: { email: input.customerEmail },
          items: [
            {
              description: input.courseTitle.slice(0, 128),
              quantity: '1.00',
              amount: { value: rublesValue, currency: 'RUB' },
              vat_code: 1,
              payment_mode: 'full_payment',
              payment_subject: 'service',
            },
          ],
        },
      }),
    });

    if (!response.ok) {
      throw new Error(`YooKassa API rejected request with status ${response.status}`);
    }

    const data = (await response.json()) as {
      id: string;
      confirmation?: { confirmation_url?: string };
    };

    return {
      provider: this.name,
      configured: true,
      idempotencyKey,
      providerPaymentId: data.id,
      checkoutUrl: data.confirmation?.confirmation_url || null,
      status: 'redirect_ready',
      message: 'Сессия оплаты ЮKassa создана.',
      amountKopecks: input.amountKopecks,
      currency: 'RUB',
    };
  }

  verifyWebhook(rawBody: string, signatureHeader: string | undefined): WebhookVerificationResult {
    const secret = process.env.YOOKASSA_WEBHOOK_SECRET;
    if (!secret) {
      return {
        valid: false,
        duplicate: false,
        eventId: null,
        orderId: null,
        paymentStatus: 'unknown',
        reason: 'YOOKASSA_WEBHOOK_SECRET is not configured on server; webhook rejected by default.',
      };
    }

    if (!signatureHeader) {
      return {
        valid: false,
        duplicate: false,
        eventId: null,
        orderId: null,
        paymentStatus: 'unknown',
        reason: 'Missing webhook HMAC signature header.',
      };
    }

    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    if (!safeCompareHex(signatureHeader, expected)) {
      return {
        valid: false,
        duplicate: false,
        eventId: null,
        orderId: null,
        paymentStatus: 'unknown',
        reason: 'Invalid HMAC-SHA256 webhook signature.',
      };
    }

    try {
      const parsed = JSON.parse(rawBody) as {
        event?: string;
        object?: { id?: string; metadata?: { order_id?: string } };
      };
      const eventId = `${parsed.event || 'evt'}:${parsed.object?.id || ''}`;
      if (!parsed.object?.id) {
        return { valid: false, duplicate: false, eventId: null, orderId: null, paymentStatus: 'unknown', reason: 'Missing payment object ID.' };
      }
      if (!registerWebhookEvent(eventId)) {
        return {
          valid: true,
          duplicate: true,
          eventId,
          orderId: parsed.object.metadata?.order_id || null,
          paymentStatus: 'unknown',
          reason: 'Idempotent replay ignored.',
        };
      }
      const status =
        parsed.event === 'payment.succeeded'
          ? 'succeeded'
          : parsed.event === 'payment.canceled'
            ? 'canceled'
            : parsed.event === 'refund.succeeded'
              ? 'refunded'
              : 'unknown';

      return {
        valid: true,
        duplicate: false,
        eventId,
        orderId: parsed.object.metadata?.order_id || null,
        paymentStatus: status,
        reason: 'Webhook cryptographically verified.',
      };
    } catch {
      return { valid: false, duplicate: false, eventId: null, orderId: null, paymentStatus: 'unknown', reason: 'Malformed JSON body.' };
    }
  }
}

class TBankAdapter implements PaymentProvider {
  readonly name: PaymentProviderName = 'tbank';

  isConfigured(): boolean {
    return Boolean(process.env.TBANK_TERMINAL_KEY && process.env.TBANK_PASSWORD);
  }

  async createCheckout(input: CreateCheckoutInput): Promise<CheckoutSessionResult> {
    const idempotencyKey = crypto
      .createHash('sha256')
      .update(`tbank:${input.orderId}:${input.amountKopecks}`)
      .digest('hex')
      .slice(0, 36);

    if (!this.isConfigured()) {
      return {
        provider: this.name,
        configured: false,
        idempotencyKey,
        providerPaymentId: null,
        checkoutUrl: null,
        status: 'awaiting_provider_credentials',
        message:
          'Заказ создан в статусе pending. Для hosted checkout Т-Банк укажите TBANK_TERMINAL_KEY и TBANK_PASSWORD на сервере. Доступ открывается только после серверного подтверждения платежа.',
        amountKopecks: input.amountKopecks,
        currency: 'RUB',
      };
    }

    const params: Record<string, string | number> = {
      Amount: input.amountKopecks,
      Description: `ZEFIRELLE — ${input.courseTitle}`.slice(0, 140),
      OrderId: input.orderId,
      Password: process.env.TBANK_PASSWORD!,
      SuccessURL: input.returnUrl,
      TerminalKey: process.env.TBANK_TERMINAL_KEY!,
    };

    const tokenSource = Object.keys(params)
      .sort()
      .map((k) => String(params[k]))
      .join('');
    const token = crypto.createHash('sha256').update(tokenSource).digest('hex');

    const { Password: _omit, ...bodyWithoutPassword } = params;
    const response = await fetch('https://securepay.tinkoff.ru/v2/Init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...bodyWithoutPassword, Token: token }),
    });

    if (!response.ok) {
      throw new Error(`T-Bank API rejected request with status ${response.status}`);
    }

    const data = (await response.json()) as {
      Success: boolean;
      PaymentId?: string;
      PaymentURL?: string;
      Message?: string;
    };

    if (!data.Success) {
      throw new Error(data.Message || 'T-Bank Init failed');
    }

    return {
      provider: this.name,
      configured: true,
      idempotencyKey,
      providerPaymentId: data.PaymentId || null,
      checkoutUrl: data.PaymentURL || null,
      status: 'redirect_ready',
      message: 'Сессия оплаты Т-Банк создана.',
      amountKopecks: input.amountKopecks,
      currency: 'RUB',
    };
  }

  verifyWebhook(rawBody: string): WebhookVerificationResult {
    const password = process.env.TBANK_PASSWORD;
    if (!password) {
      return {
        valid: false,
        duplicate: false,
        eventId: null,
        orderId: null,
        paymentStatus: 'unknown',
        reason: 'TBANK_PASSWORD is not configured on server; webhook rejected by default.',
      };
    }
    try {
      const payload = JSON.parse(rawBody) as Record<string, unknown>;
      const incomingToken = String(payload.Token || '');
      const signFields: Record<string, string> = { Password: password };
      for (const [k, v] of Object.entries(payload)) {
        if (k === 'Token' || v === null || typeof v === 'object') continue;
        signFields[k] = String(v);
      }
      const concat = Object.keys(signFields)
        .sort()
        .map((k) => signFields[k])
        .join('');
      const expected = crypto.createHash('sha256').update(concat).digest('hex');

      if (!incomingToken || !safeCompareHex(incomingToken, expected)) {
        return { valid: false, duplicate: false, eventId: null, orderId: null, paymentStatus: 'unknown', reason: 'Invalid T-Bank SHA-256 Token.' };
      }

      const eventId = `tbank:${payload.PaymentId || ''}:${payload.Status || ''}`;
      if (!registerWebhookEvent(eventId)) {
        return {
          valid: true,
          duplicate: true,
          eventId,
          orderId: String(payload.OrderId || ''),
          paymentStatus: 'unknown',
          reason: 'Idempotent replay ignored.',
        };
      }

      const status =
        payload.Status === 'CONFIRMED'
          ? 'succeeded'
          : payload.Status === 'REFUNDED'
            ? 'refunded'
            : payload.Status === 'REJECTED' || payload.Status === 'CANCELED'
              ? 'canceled'
              : 'unknown';

      return {
        valid: true,
        duplicate: false,
        eventId,
        orderId: String(payload.OrderId || ''),
        paymentStatus: status,
        reason: 'T-Bank notification token verified.',
      };
    } catch {
      return { valid: false, duplicate: false, eventId: null, orderId: null, paymentStatus: 'unknown', reason: 'Malformed JSON body.' };
    }
  }
}

const adapters: Record<PaymentProviderName, PaymentProvider> = {
  yookassa: new YooKassaAdapter(),
  tbank: new TBankAdapter(),
};

export function getPaymentProvider(name: PaymentProviderName): PaymentProvider {
  return adapters[name] || adapters.yookassa;
}

export function getPaymentProvidersStatus() {
  return {
    yookassa: { configured: adapters.yookassa.isConfigured() },
    tbank: { configured: adapters.tbank.isConfigured() },
  };
}
