import { BadRequestException, Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import Stripe from 'stripe';
import { DbService } from '../db/db.service';
import { Public } from '../common/auth.types';

@Public()
@Controller('api/v1/billing')
export class BillingController {
  private stripe = new Stripe(process.env.STRIPE_SECRET_KEY || 'sk_test_placeholder');
  constructor(private db: DbService) {}

  @Post('webhook') @HttpCode(200)
  async webhook(@Req() req: any, @Headers('stripe-signature') sig: string) {
    let evt: Stripe.Event;
    try { evt = this.stripe.webhooks.constructEvent(req.rawBody, sig, process.env.STRIPE_WEBHOOK_SECRET!); }
    catch { throw new BadRequestException('Invalid signature'); }

    // Claim the event atomically. New -> PROCESSING. Existing FAILED -> re-claim for retry. Otherwise duplicate.
    const claim = await this.db.admin(
      `INSERT INTO stripe_processed_events(event_id,type,status) VALUES ($1,$2,'PROCESSING')
       ON CONFLICT (event_id) DO UPDATE SET status='PROCESSING', updated_at=now(), error=NULL
         WHERE stripe_processed_events.status='FAILED'
       RETURNING event_id`, [evt.id, evt.type]);
    if (claim.rowCount === 0) return { received: true, duplicate: true };

    try {
      await this.apply(evt);
      await this.db.admin(`UPDATE stripe_processed_events SET status='PROCESSED', updated_at=now() WHERE event_id=$1`, [evt.id]);
    } catch (e: any) {
      await this.db.admin(`UPDATE stripe_processed_events SET status='FAILED', error=$2, updated_at=now() WHERE event_id=$1`, [evt.id, String(e.message)]);
      throw e; // non-2xx -> Stripe retries
    }
    return { received: true };
  }

  private async apply(evt: Stripe.Event) {
    if (!evt.type.startsWith('customer.subscription.')) return;
    const s = evt.data.object as Stripe.Subscription;
    const status = evt.type.endsWith('.deleted') ? 'canceled' : s.status;
    const plan = evt.type.endsWith('.deleted') ? 'free' : (s.items.data[0]?.price?.lookup_key ?? 'pro');
    const customer = typeof s.customer === 'string' ? s.customer : s.customer.id;
    const tenantId = s.metadata?.tenant_id;
    // Out-of-order safety: only the tenant bound via metadata or an already-linked customer is updated.
    await this.db.admin(
      `UPDATE tenants SET stripe_customer_id=$1, subscription_status=$2, plan=$3
       WHERE ($4::uuid IS NOT NULL AND id=$4::uuid) OR stripe_customer_id=$1`,
      [customer, status, plan, tenantId ?? null]);
  }
}
