import type { Request } from 'express';
import { query } from '../db';
import { paypal } from '../payments/paypal';
import { PLANS } from '../payments/plans';
import { HttpError } from '../validate';
import { requireRole, requireVerifiedUser, type SessionUser } from './session';

// Who may see and change marketplace records.
//
//  retailer  their own shops, catalogs, briefs, and the proposals sent to them
//  designer  open briefs (verified + subscribed), and their own proposals
//  admin     read everything

/**
 * Designers need an active subscription to use the brief board. While the
 * payment gateway isn't configured (local development) nobody could pay, so
 * the requirement is off unless DESIGNER_SUBSCRIPTION_REQUIRED=true.
 */
export function subscriptionRequired(): boolean {
  const env = process.env.DESIGNER_SUBSCRIPTION_REQUIRED;
  if (env === 'true') return true;
  if (env === 'false') return false;
  return paypal.configured;
}

/** SQL condition on alias `s` (designer_subscriptions): paid up, with 3 days' grace after the period ends. */
export const LIVE_SUBSCRIPTION = `s.status IN ('active', 'trialing')
  AND (s.current_period_end IS NULL OR s.current_period_end > now() - interval '3 days')`;

/** Plan keys whose proposals are listed first on a retailer's brief. */
export const PRIORITY_PLANS = PLANS.filter((p) => p.priorityListing).map((p) => p.key);

export interface DesignerStanding {
  approved: boolean;
  subscribed: boolean;
  subscriptionRequired: boolean;
  canWork: boolean;
  reason: string | null;
}

export async function designerStanding(userId: string): Promise<DesignerStanding> {
  const { rows } = await query(
    `SELECT dp.verification_status,
            EXISTS (SELECT 1 FROM designer_subscriptions s
                     WHERE s.designer_id = dp.user_id AND ${LIVE_SUBSCRIPTION}) AS subscribed
       FROM designer_profiles dp WHERE dp.user_id = $1`,
    [userId]
  );
  const approved = rows[0]?.verification_status === 'approved';
  const subscribed = rows[0]?.subscribed === true;
  const required = subscriptionRequired();
  const reason = !approved
    ? 'Your designer account must be verified before you can see retailer briefs.'
    : required && !subscribed
      ? 'Choose a plan to see retailer briefs and send proposals.'
      : null;
  return { approved, subscribed, subscriptionRequired: required, canWork: reason === null, reason };
}

/** Verified, subscribed designer — throws a 403 that tells them what's missing. */
export async function requireWorkingDesigner(req: Request): Promise<SessionUser> {
  const user = requireRole(req, 'designer');
  const standing = await designerStanding(user.id);
  if (!standing.canWork) throw new HttpError(403, standing.reason!);
  return user;
}

/** The shop row, if the caller owns it (or is an admin). 404 otherwise, so ids can't be probed. */
export async function requireShopOwner(req: Request, shopId: string) {
  const user = requireRole(req, 'retailer', 'admin');
  const { rows } = await query(`SELECT * FROM shops WHERE id = $1`, [shopId]);
  const shop = rows[0];
  if (!shop || (user.role !== 'admin' && shop.owner_id !== user.id)) throw new HttpError(404, 'Shop not found');
  return { user, shop };
}

export type BriefViewer = 'owner' | 'designer' | 'admin';

/**
 * Loads a brief the caller may see:
 *  - the retailer who owns the shop (any status)
 *  - a working designer, if the brief is open or they already sent a proposal
 *  - an admin
 */
export async function loadBriefFor(req: Request, briefId: string) {
  const user = requireVerifiedUser(req);
  const { rows } = await query(
    `SELECT b.*, s.owner_id, s.name AS shop_name, s.shop_type, s.area_sqm, s.address
       FROM briefs b JOIN shops s ON s.id = b.shop_id WHERE b.id = $1`,
    [briefId]
  );
  const brief = rows[0];
  if (!brief) throw new HttpError(404, 'Brief not found');

  if (user.role === 'admin') return { user, brief, as: 'admin' as BriefViewer, myProposalId: null };
  if (user.role === 'retailer') {
    if (brief.owner_id !== user.id) throw new HttpError(404, 'Brief not found');
    return { user, brief, as: 'owner' as BriefViewer, myProposalId: null };
  }
  await requireWorkingDesigner(req);
  const mine = await query(`SELECT id, status FROM proposals WHERE brief_id = $1 AND designer_id = $2`, [briefId, user.id]);
  const myProposalId: string | null = mine.rows[0]?.id ?? null;
  if (brief.status !== 'open' && !myProposalId) throw new HttpError(404, 'Brief not found');
  // The street address is only shared with the designer whose proposal was accepted.
  const { address, owner_id: _owner, ...publicBrief } = brief;
  const visible = mine.rows[0]?.status === 'accepted' ? { ...publicBrief, address } : publicBrief;
  return { user, brief: visible, as: 'designer' as BriefViewer, myProposalId };
}

/**
 * Starter plans allow a fixed number of new proposals per calendar month (UTC).
 * Withdrawn proposals still count, so the limit can't be dodged. No limit
 * while subscriptions aren't required (local development).
 */
export async function requireProposalAllowance(userId: string): Promise<void> {
  if (!subscriptionRequired()) return;
  const { rows } = await query<{ plan: string }>(
    `SELECT s.plan FROM designer_subscriptions s WHERE s.designer_id = $1 AND ${LIVE_SUBSCRIPTION}`,
    [userId]
  );
  // An unknown plan key counts as no allowance; any unlimited plan lifts the cap.
  const limits = rows.map((r) => {
    const plan = PLANS.find((p) => p.key === r.plan);
    return plan ? plan.monthlyProposals : 0;
  });
  if (limits.some((l) => l === null)) return;
  const limit = Math.max(0, ...(limits as number[]));
  const used = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM proposals
      WHERE designer_id = $1 AND created_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
    [userId]
  );
  if (used.rows[0].n >= limit) {
    throw new HttpError(403, `Your plan includes ${limit} new proposals a month and you've used them all. Upgrade to Pro for unlimited proposals, or wait until next month.`);
  }
}
