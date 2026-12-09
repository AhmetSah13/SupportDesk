import type { Prisma } from '../generated/prisma/client';
import { Role } from '../generated/prisma/enums';
import type { MembershipContext } from '../organizations/membership.guard';

/**
 * Base ticket visibility for a membership, shared by REST and GraphQL so both
 * enforce the same tenant and role rules: organizationId always comes from the
 * caller's membership, and customers only see tickets they requested.
 */
export function visibleTicketsWhere(ctx: MembershipContext): Prisma.TicketWhereInput {
  return ctx.role === Role.CUSTOMER
    ? { organizationId: ctx.organizationId, requesterMembershipId: ctx.id }
    : { organizationId: ctx.organizationId };
}
