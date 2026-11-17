import type { Request } from 'express';
import { query } from '../db';
import { paypal } from '../payments/paypal';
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
                     WHERE s.designer_id = dp.user_id AND s.status IN ('active', 'trialing')
                       AND (s.current_period_end IS NULL OR s.current_period_end > now() - interval '3 days')) AS subscribed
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
