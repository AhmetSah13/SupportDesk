import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { isUUID } from 'class-validator';
import type { Request } from 'express';
import type { Role } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/strategies';
import { getHttpPair, getOrgIdArg } from '../common/request-context';

/**
 * Tenant context for a request. organizationId always comes from the
 * membership row loaded for the authenticated user, never from client input.
 */
export interface MembershipContext {
  id: string;
  organizationId: string;
  userId: string;
  role: Role;
}

const ROLES_KEY = 'orgRoles';
/** Restricts an organization-scoped route to the given membership roles. */
export const OrgRoles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/**
 * Memberships resolved for this request, keyed by organization id. A single
 * GraphQL document may query several organizations in parallel resolvers, so a
 * single shared `req.membership` slot could hand one field another field's tenant.
 */
type TenantRequest = Request & { user?: AuthUser; orgMemberships?: Map<string, MembershipContext> };

/**
 * Resolves the caller's membership for the :orgId route parameter (REST) or the
 * orgId argument (GraphQL). Non-members get 404 so organization existence is not
 * disclosed to outsiders.
 */
@Injectable()
export class OrgMembershipGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = getHttpPair(context).req as TenantRequest;
    const user = request.user;
    const orgId = getOrgIdArg(context);
    if (!user || typeof orgId !== 'string' || !isUUID(orgId)) {
      throw new NotFoundException('Organization not found');
    }

    const membership = await this.prisma.membership.findUnique({
      where: { userId_organizationId: { userId: user.id, organizationId: orgId } },
      select: { id: true, organizationId: true, userId: true, role: true },
    });
    if (!membership) throw new NotFoundException('Organization not found');

    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (allowed && !allowed.includes(membership.role)) {
      throw new ForbiddenException('Insufficient role for this action');
    }

    (request.orgMemberships ??= new Map()).set(orgId, membership satisfies MembershipContext);
    return true;
  }
}

export const CurrentMembership = createParamDecorator((_data: unknown, ctx: ExecutionContext): MembershipContext => {
  const orgId = getOrgIdArg(ctx);
  const membership =
    typeof orgId === 'string' ? (getHttpPair(ctx).req as TenantRequest).orgMemberships?.get(orgId) : undefined;
  // Fails closed if a handler uses the decorator without OrgMembershipGuard.
  if (!membership) throw new NotFoundException('Organization not found');
  return membership;
});
