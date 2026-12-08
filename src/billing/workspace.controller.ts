import { BadRequestException, Controller, Get, Post, Req } from '@nestjs/common';
import Stripe from 'stripe';
import { DbService } from '../db/db.service';
import { MinRole } from '../common/auth.types';

@Controller('api/v1')
export class WorkspaceController {
  private stripe = new Stripe(process.env.STRIPE_SECRET_KEY || 'sk_test_placeholder');
  constructor(private db: DbService) {}

  /** Current workspace (RLS returns only the caller's tenant row). */
  @Get('workspace') @MinRole('viewer')
  async workspace() {
    const r = await this.db.q(`SELECT id, name, plan, subscription_status FROM tenants`);
    return r.rows[0];
  }

  @Post('billing/checkout') @MinRole('owner')
  async checkout(@Req() req: any) {
    const price = process.env.STRIPE_PRICE_ID;
    const origin = process.env.APP_ORIGIN || 'http://localhost:3001';
    if (!price) throw new BadRequestException('Billing is not configured: set STRIPE_PRICE_ID');
    const s = await this.stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price, quantity: 1 }],
      client_reference_id: req.user.tenantId,
      subscription_data: { metadata: { tenant_id: req.user.tenantId } },
      success_url: `${origin}/billing?status=success`,
      cancel_url: `${origin}/billing?status=cancelled`,
    });
    return { url: s.url };
  }
}
