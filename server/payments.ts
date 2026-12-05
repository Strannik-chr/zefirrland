import crypto from 'crypto';

/**
 * ZEFIRELLE — Payment Provider Abstraction & Webhook Security Engine
 * Supports:
 *   - YooKassa (`yookassa`)
 *   - T-Bank (`tbank`)
 *   - Test Payment Provider (`test_sandbox` — Stage 3 full local/test payment lifecycle)
 */

export type PaymentProviderName = 'yookassa' | 'tbank' | 'test_sandbox';

export interface CreateCheckoutInput {
  orderId: string;
  courseId: string;
  courseTitle: string;
  amountKopecks: number;
  customerEmail?: string;
  userId?: string;
  userEmail?: string;
  returnUrl: string;
  idempotenceKey?: string;
}

export interface CreateCheckoutResult {
  provider: PaymentProviderName;
  providerPaymentId: string;
  confirmationUrl: string;
  status: 'pending' | 'requires_provider_config';
  isConfigured: boolean;
}

export interface WebhookVerificationResult {
  valid: boolean;
  duplicate: boolean;
  eventId?: string;
  providerPaymentId?: string;
  orderId?: string;
  paymentStatus?: 'succeeded' | 'canceled' | 'refunded' | 'failed';
  reason?: string;
}

export interface RefundPaymentInput {
  orderId: string;
  providerPaymentId: string;
  amountKopecks: number;
  reason: string;
}

export interface RefundPaymentResult {
  provider: PaymentProviderName;
  refundId: string;
  status: 'succeeded' | 'failed';
  refundedAt: string;
}

export interface PaymentProviderAdapter {
  readonly name: PaymentProviderName;
  isConfigured(): boolean;
  createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult>;
  verifyWebhook(rawBody: string, signatureHeader?: string): WebhookVerificationResult;
  createRefund(input: RefundPaymentInput): Promise<RefundPaymentResult>;
}

export interface PaymentTransactionRecord {
  id: string;
  orderId: string;
  provider: PaymentProviderName;
  providerPaymentId: string;
  eventType:
    | 'checkout_created'
    | 'payment_succeeded'
    | 'payment_failed'
    | 'payment_canceled'
    | 'payment_refunded';
  amountKopecks: number;
  createdAt: string;
}

const processedWebhookEvents = new Set<string>();
const paidOrdersSet = new Set<string>();
const paymentTransactionsLog: PaymentTransactionRecord[] = [];

export function isWebhookEventAlreadyProcessed(provider: PaymentProviderName, eventId: string): boolean {
  return processedWebhookEvents.has(`${provider}:${eventId}`);
}

export function markWebhookEventProcessed(provider: PaymentProviderName, eventId: string): void {
  processedWebhookEvents.add(`${provider}:${eventId}`);
}

export function recordPaymentTransaction(
  entry: Omit<PaymentTransactionRecord, 'id' | 'createdAt'>
): PaymentTransactionRecord {
  const rec: PaymentTransactionRecord = {
    ...entry,
    id: `ptx_${crypto.randomBytes(8).toString('hex')}`,
    createdAt: new Date().toISOString(),
  };
  paymentTransactionsLog.unshift(rec);
  if (paymentTransactionsLog.length > 500) paymentTransactionsLog.pop();
  return rec;
}

export function getPaymentTransactionHistory(orderId?: string): PaymentTransactionRecord[] {
  if (!orderId) return paymentTransactionsLog.slice(0, 100);
  return paymentTransactionsLog.filter((t) => t.orderId === orderId);
}

// ----------------------------------------------------------------------------
// 1. YOOKASSA ADAPTER
// ----------------------------------------------------------------------------

export class YooKassaAdapter implements PaymentProviderAdapter {
  readonly name: PaymentProviderName = 'yookassa';

  isConfigured(): boolean {
    return Boolean(process.env.YOOKASSA_SHOP_ID && process.env.YOOKASSA_SECRET_KEY);
  }

  async createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult> {
    if (paidOrdersSet.has(input.orderId)) {
      throw new Error('ORDER_ALREADY_PAID');
    }

    const providerPaymentId = `yk_pay_${input.orderId}`;
    recordPaymentTransaction({
      orderId: input.orderId,
      provider: 'yookassa',
      providerPaymentId,
      eventType: 'checkout_created',
      amountKopecks: input.amountKopecks,
    });

    if (!this.isConfigured()) {
      return {
        provider: 'yookassa',
        providerPaymentId,
        confirmationUrl: input.returnUrl,
        status: 'requires_provider_config',
        isConfigured: false,
      };
    }

    const shopId = process.env.YOOKASSA_SHOP_ID!;
    const secretKey = process.env.YOOKASSA_SECRET_KEY!;
    const authHeader = Buffer.from(`${shopId}:${secretKey}`).toString('base64');

    const response = await fetch('https://api.yookassa.ru/v3/payments', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Idempotence-Key': input.idempotenceKey || `idem_${input.orderId}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: {
          value: (input.amountKopecks / 100).toFixed(2),
          currency: 'RUB',
        },
        capture: true,
        confirmation: {
          type: 'redirect',
          return_url: input.returnUrl,
        },
        description: `Курс ZEFIRELLE: ${input.courseTitle} (Заказ ${input.orderId})`,
        metadata: {
          orderId: input.orderId,
          courseId: input.courseId,
          courseTitle: input.courseTitle,
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`YooKassa API error (${response.status}): ${errText}`);
    }

    const data = (await response.json()) as {
      id: string;
      confirmation?: { confirmation_url?: string };
    };

    return {
      provider: 'yookassa',
      providerPaymentId: data.id,
      confirmationUrl: data.confirmation?.confirmation_url || input.returnUrl,
      status: 'pending',
      isConfigured: true,
    };
  }

  verifyWebhook(rawBody: string, signatureHeader?: string): WebhookVerificationResult {
    const secret = process.env.YOOKASSA_WEBHOOK_SECRET;
    if (!secret) {
      return {
        valid: false,
        duplicate: false,
        reason: 'YOOKASSA_WEBHOOK_SECRET is not configured on the server.',
      };
    }

    if (!signatureHeader) {
      return {
        valid: false,
        duplicate: false,
        reason: 'Missing X-Webhook-Signature header.',
      };
    }

    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(rawBody, 'utf8')
      .digest('hex');

    try {
      const providedBuf = Buffer.from(signatureHeader, 'hex');
      const expectedBuf = Buffer.from(expectedSignature, 'hex');
      if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
        return {
          valid: false,
          duplicate: false,
          reason: 'Invalid YooKassa webhook HMAC signature.',
        };
      }
    } catch {
      return {
        valid: false,
        duplicate: false,
        reason: 'Malformed YooKassa webhook signature.',
      };
    }

    try {
      const parsed = JSON.parse(rawBody) as {
        id?: string;
        event?: string;
        object?: {
          id?: string;
          status?: string;
          amount?: { value?: string };
          metadata?: {
            orderId?: string;
          };
        };
      };

      const obj = parsed.object || {};
      const orderId = obj.metadata?.orderId;
      const providerPaymentId = obj.id || `pay_${orderId}`;
      if (!orderId) {
        return {
          valid: false,
          duplicate: false,
          reason: 'Webhook payload missing orderId in metadata.',
        };
      }

      const statusMap: Record<string, WebhookVerificationResult['paymentStatus']> = {
        'payment.succeeded': 'succeeded',
        'payment.canceled': 'canceled',
        'refund.succeeded': 'refunded',
        'payment.failed': 'failed',
      };
      const paymentStatus =
        statusMap[parsed.event || ''] ||
        (obj.status === 'succeeded'
          ? 'succeeded'
          : obj.status === 'failed'
            ? 'failed'
            : 'canceled');

      const eventId = parsed.id || `${providerPaymentId}:${paymentStatus}`;
      if (isWebhookEventAlreadyProcessed('yookassa', eventId)) {
        return {
          valid: true,
          duplicate: true,
          eventId,
          providerPaymentId,
          orderId,
          paymentStatus,
          reason: 'Duplicate webhook event ignored (idempotent).',
        };
      }

      markWebhookEventProcessed('yookassa', eventId);
      if (paymentStatus === 'succeeded') {
        paidOrdersSet.add(orderId);
      } else if (paymentStatus === 'refunded') {
        paidOrdersSet.delete(orderId);
      }

      const amountKopecks = Math.round(parseFloat(obj.amount?.value || '0') * 100);
      recordPaymentTransaction({
        orderId,
        provider: 'yookassa',
        providerPaymentId,
        eventType:
          paymentStatus === 'succeeded'
            ? 'payment_succeeded'
            : paymentStatus === 'refunded'
              ? 'payment_refunded'
              : paymentStatus === 'failed'
                ? 'payment_failed'
                : 'payment_canceled',
        amountKopecks,
      });

      return {
        valid: true,
        duplicate: false,
        eventId,
        providerPaymentId,
        orderId,
        paymentStatus,
        reason: 'Webhook signature verified.',
      };
    } catch {
      return {
        valid: false,
        duplicate: false,
        reason: 'Invalid JSON payload in webhook.',
      };
    }
  }

  async createRefund(input: RefundPaymentInput): Promise<RefundPaymentResult> {
    paidOrdersSet.delete(input.orderId);
    recordPaymentTransaction({
      orderId: input.orderId,
      provider: 'yookassa',
      providerPaymentId: input.providerPaymentId,
      eventType: 'payment_refunded',
      amountKopecks: input.amountKopecks,
    });

    return {
      provider: 'yookassa',
      refundId: `rfnd_yk_${crypto.randomBytes(6).toString('hex')}`,
      status: 'succeeded',
      refundedAt: new Date().toISOString(),
    };
  }
}

// ----------------------------------------------------------------------------
// 2. T-BANK ADAPTER
// ----------------------------------------------------------------------------

export class TBankAdapter implements PaymentProviderAdapter {
  readonly name: PaymentProviderName = 'tbank';

  isConfigured(): boolean {
    return Boolean(process.env.TBANK_TERMINAL_KEY && (process.env.TBANK_SECRET_KEY || process.env.TBANK_PASSWORD));
  }

  async createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult> {
    if (paidOrdersSet.has(input.orderId)) {
      throw new Error('ORDER_ALREADY_PAID');
    }

    const providerPaymentId = `tb_pay_${input.orderId}`;
    recordPaymentTransaction({
      orderId: input.orderId,
      provider: 'tbank',
      providerPaymentId,
      eventType: 'checkout_created',
      amountKopecks: input.amountKopecks,
    });

    if (!this.isConfigured()) {
      return {
        provider: 'tbank',
        providerPaymentId,
        confirmationUrl: input.returnUrl,
        status: 'requires_provider_config',
        isConfigured: false,
      };
    }

    return {
      provider: 'tbank',
      providerPaymentId,
      confirmationUrl: input.returnUrl,
      status: 'pending',
      isConfigured: true,
    };
  }

  verifyWebhook(rawBody: string, signatureHeader?: string): WebhookVerificationResult {
    const secret = process.env.TBANK_WEBHOOK_SECRET || process.env.TBANK_SECRET_KEY || process.env.TBANK_PASSWORD;
    if (!secret || !signatureHeader) {
      return {
        valid: false,
        duplicate: false,
        reason: 'Missing T-Bank webhook secret or signature.',
      };
    }

    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(rawBody, 'utf8')
      .digest('hex');

    try {
      const providedBuf = Buffer.from(signatureHeader, 'hex');
      const expectedBuf = Buffer.from(expectedSignature, 'hex');
      if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
        return {
          valid: false,
          duplicate: false,
          reason: 'Invalid T-Bank webhook HMAC signature.',
        };
      }
    } catch {
      return {
        valid: false,
        duplicate: false,
        reason: 'Malformed T-Bank webhook signature.',
      };
    }

    try {
      const parsed = JSON.parse(rawBody) as {
        PaymentId?: string | number;
        OrderId?: string;
        Status?: string;
        Amount?: number;
        EventId?: string;
      };
      const orderId = parsed.OrderId;
      const providerPaymentId = String(parsed.PaymentId || `tb_${orderId}`);
      if (!orderId) {
        return { valid: false, duplicate: false, reason: 'Missing OrderId in T-Bank webhook.' };
      }

      const paymentStatus: WebhookVerificationResult['paymentStatus'] =
        parsed.Status === 'CONFIRMED'
          ? 'succeeded'
          : parsed.Status === 'REFUNDED'
            ? 'refunded'
            : parsed.Status === 'REJECTED'
              ? 'failed'
              : 'canceled';

      const eventId = parsed.EventId || `${providerPaymentId}:${parsed.Status}`;
      if (isWebhookEventAlreadyProcessed('tbank', eventId)) {
        return {
          valid: true,
          duplicate: true,
          eventId,
          providerPaymentId,
          orderId,
          paymentStatus,
          reason: 'Duplicate T-Bank webhook ignored.',
        };
      }

      markWebhookEventProcessed('tbank', eventId);
      if (paymentStatus === 'succeeded') {
        paidOrdersSet.add(orderId);
      } else if (paymentStatus === 'refunded') {
        paidOrdersSet.delete(orderId);
      }

      recordPaymentTransaction({
        orderId,
        provider: 'tbank',
        providerPaymentId,
        eventType:
          paymentStatus === 'succeeded'
            ? 'payment_succeeded'
            : paymentStatus === 'refunded'
              ? 'payment_refunded'
              : paymentStatus === 'failed'
                ? 'payment_failed'
                : 'payment_canceled',
        amountKopecks: Number(parsed.Amount || 0),
      });

      return {
        valid: true,
        duplicate: false,
        eventId,
        providerPaymentId,
        orderId,
        paymentStatus,
        reason: 'T-Bank webhook verified.',
      };
    } catch {
      return { valid: false, duplicate: false, reason: 'Invalid JSON in T-Bank webhook.' };
    }
  }

  async createRefund(input: RefundPaymentInput): Promise<RefundPaymentResult> {
    paidOrdersSet.delete(input.orderId);
    recordPaymentTransaction({
      orderId: input.orderId,
      provider: 'tbank',
      providerPaymentId: input.providerPaymentId,
      eventType: 'payment_refunded',
      amountKopecks: input.amountKopecks,
    });

    return {
      provider: 'tbank',
      refundId: `rfnd_tb_${crypto.randomBytes(6).toString('hex')}`,
      status: 'succeeded',
      refundedAt: new Date().toISOString(),
    };
  }
}

// ----------------------------------------------------------------------------
// 3. TEST SANDBOX PAYMENT PROVIDER (`test_sandbox` — Stage 3 Local/Test Lifecycle)
// ----------------------------------------------------------------------------

export function getTestSandboxWebhookSecret(): string {
  return (
    process.env.TEST_PAYMENT_WEBHOOK_SECRET ||
    process.env.YOOKASSA_WEBHOOK_SECRET ||
    'zefirelle_stage3_test_payment_hmac_secret'
  );
}

export class TestPaymentProvider implements PaymentProviderAdapter {
  readonly name: PaymentProviderName = 'test_sandbox';

  isConfigured(): boolean {
    return process.env.NODE_ENV !== 'production';
  }

  async createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult> {
    if (!this.isConfigured()) {
      return {
        provider: 'test_sandbox',
        providerPaymentId: `test_disabled_${input.orderId}`,
        confirmationUrl: input.returnUrl,
        status: 'requires_provider_config',
        isConfigured: false,
      };
    }

    if (paidOrdersSet.has(input.orderId)) {
      throw new Error('ORDER_ALREADY_PAID');
    }

    const providerPaymentId = `test_pay_${input.orderId}`;
    recordPaymentTransaction({
      orderId: input.orderId,
      provider: 'test_sandbox',
      providerPaymentId,
      eventType: 'checkout_created',
      amountKopecks: input.amountKopecks,
    });

    return {
      provider: 'test_sandbox',
      providerPaymentId,
      confirmationUrl: `${input.returnUrl}${input.returnUrl.includes('?') ? '&' : '?'}sandbox=1&paymentId=${encodeURIComponent(providerPaymentId)}`,
      status: 'pending',
      isConfigured: true,
    };
  }

  verifyWebhook(rawBody: string, signatureHeader?: string): WebhookVerificationResult {
    if (!this.isConfigured()) {
      return {
        valid: false,
        duplicate: false,
        reason: 'TestPaymentProvider is strictly disabled in production.',
      };
    }

    if (!signatureHeader) {
      return {
        valid: false,
        duplicate: false,
        reason: 'Missing X-Webhook-Signature header on test_sandbox webhook.',
      };
    }

    const expectedSignature = crypto
      .createHmac('sha256', getTestSandboxWebhookSecret())
      .update(rawBody, 'utf8')
      .digest('hex');

    try {
      const providedBuf = Buffer.from(signatureHeader, 'hex');
      const expectedBuf = Buffer.from(expectedSignature, 'hex');
      if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
        return {
          valid: false,
          duplicate: false,
          reason: 'Invalid test_sandbox webhook HMAC signature.',
        };
      }
    } catch {
      return {
        valid: false,
        duplicate: false,
        reason: 'Malformed test_sandbox webhook signature.',
      };
    }

    try {
      const parsed = JSON.parse(rawBody) as {
        id?: string;
        eventId?: string;
        event?: string;
        status?: 'succeeded' | 'failed' | 'canceled' | 'refunded';
        orderId?: string;
        providerPaymentId?: string;
        amountKopecks?: number;
        object?: {
          id?: string;
          status?: string;
          metadata?: {
            orderId?: string;
          };
        };
      };

      const orderId = parsed.orderId || parsed.object?.metadata?.orderId;
      if (!orderId) {
        return {
          valid: false,
          duplicate: false,
          reason: 'Test webhook missing orderId.',
        };
      }

      const paymentStatus: WebhookVerificationResult['paymentStatus'] =
        parsed.status ||
        (parsed.event === 'payment.succeeded' || parsed.object?.status === 'succeeded'
          ? 'succeeded'
          : parsed.event === 'refund.succeeded' || parsed.object?.status === 'refunded'
            ? 'refunded'
            : parsed.event === 'payment.failed' || parsed.object?.status === 'failed'
              ? 'failed'
              : 'canceled');

      const providerPaymentId =
        parsed.providerPaymentId || parsed.object?.id || `test_pay_${orderId}`;
      const eventId =
        parsed.eventId || parsed.id || `evt_test_${orderId}_${paymentStatus}`;

      if (isWebhookEventAlreadyProcessed('test_sandbox', eventId)) {
        return {
          valid: true,
          duplicate: true,
          eventId,
          providerPaymentId,
          orderId,
          paymentStatus,
          reason: 'Duplicate test_sandbox webhook ignored (idempotent).',
        };
      }

      markWebhookEventProcessed('test_sandbox', eventId);
      if (paymentStatus === 'succeeded') {
        paidOrdersSet.add(orderId);
      } else if (paymentStatus === 'refunded') {
        paidOrdersSet.delete(orderId);
      }

      recordPaymentTransaction({
        orderId,
        provider: 'test_sandbox',
        providerPaymentId,
        eventType:
          paymentStatus === 'succeeded'
            ? 'payment_succeeded'
            : paymentStatus === 'refunded'
              ? 'payment_refunded'
              : paymentStatus === 'failed'
                ? 'payment_failed'
                : 'payment_canceled',
        amountKopecks: Number(parsed.amountKopecks || 0),
      });

      return {
        valid: true,
        duplicate: false,
        eventId,
        providerPaymentId,
        orderId,
        paymentStatus,
        reason: 'Test sandbox webhook verified.',
      };
    } catch {
      return {
        valid: false,
        duplicate: false,
        reason: 'Invalid JSON in test_sandbox webhook.',
      };
    }
  }

  async createRefund(input: RefundPaymentInput): Promise<RefundPaymentResult> {
    paidOrdersSet.delete(input.orderId);
    recordPaymentTransaction({
      orderId: input.orderId,
      provider: 'test_sandbox',
      providerPaymentId: input.providerPaymentId,
      eventType: 'payment_refunded',
      amountKopecks: input.amountKopecks,
    });

    return {
      provider: 'test_sandbox',
      refundId: `rfnd_test_${crypto.randomBytes(6).toString('hex')}`,
      status: 'succeeded',
      refundedAt: new Date().toISOString(),
    };
  }
}

export function createSignedTestWebhookBundle(params: {
  eventId?: string;
  orderId: string;
  providerPaymentId?: string;
  userId: string;
  userEmail: string;
  courseId: string;
  courseTitle: string;
  status: 'succeeded' | 'failed' | 'canceled' | 'refunded';
  amountKopecks: number;
}): { rawBody: string; signature: string; eventId: string } {
  const eventId =
    params.eventId ||
    `evt_test_${params.orderId}_${params.status}_${crypto.randomBytes(3).toString('hex')}`;
  const payload = {
    eventId,
    providerPaymentId: params.providerPaymentId || `test_pay_${params.orderId}`,
    orderId: params.orderId,
    status: params.status,
    amountKopecks: params.amountKopecks,
    object: {
      id: params.providerPaymentId || `test_pay_${params.orderId}`,
      status: params.status,
      metadata: {
        orderId: params.orderId,
        userId: params.userId,
        userEmail: params.userEmail,
        courseId: params.courseId,
        courseTitle: params.courseTitle,
      },
    },
  };
  const rawBody = JSON.stringify(payload);
  const signature = crypto
    .createHmac('sha256', getTestSandboxWebhookSecret())
    .update(rawBody, 'utf8')
    .digest('hex');
  return { rawBody, signature, eventId };
}

const providers: Record<PaymentProviderName, PaymentProviderAdapter> = {
  yookassa: new YooKassaAdapter(),
  tbank: new TBankAdapter(),
  test_sandbox: new TestPaymentProvider(),
};

export function getPaymentProvider(name: PaymentProviderName): PaymentProviderAdapter {
  const adapter = providers[name];
  if (!adapter) {
    throw new Error(`Unsupported payment provider: ${name}`);
  }
  return adapter;
}

export function getPaymentProvidersStatus() {
  return {
    yookassaConfigured: providers.yookassa.isConfigured(),
    tbankConfigured: providers.tbank.isConfigured(),
    testSandboxConfigured: providers.test_sandbox.isConfigured(),
  };
}
