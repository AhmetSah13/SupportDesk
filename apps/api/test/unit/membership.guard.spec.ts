import { ForbiddenException, NotFoundException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { OrgMembershipGuard } from '../../src/organizations/membership.guard';
import type { PrismaService } from '../../src/prisma/prisma.service';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const USER = { id: 'user-1', email: 'user@example.test' };

type Membership = { id: string; organizationId: string; userId: string; role: string };

function setup(memberships: Membership[], allowedRoles?: string[]) {
  const findUnique = jest.fn(async ({ where }: { where: { userId_organizationId: { userId: string; organizationId: string } } }) => {
    const { userId, organizationId } = where.userId_organizationId;
    return memberships.find((m) => m.userId === userId && m.organizationId === organizationId) ?? null;
  });
  const prisma = { membership: { findUnique } } as unknown as PrismaService;
  const reflector = { getAllAndOverride: jest.fn(() => allowedRoles) } as unknown as Reflector;
  return { guard: new OrgMembershipGuard(prisma, reflector), findUnique };
}

function httpContext(request: Record<string, unknown>): ExecutionContext {
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({}) }),
    getHandler: () => () => undefined,
    getClass: () => class {},
  } as unknown as ExecutionContext;
}

describe('OrgMembershipGuard (tenant isolation)', () => {
  it('returns 404 for organizations the caller is not a member of, and for malformed ids', async () => {
    const { guard, findUnique } = setup([{ id: 'm-a', organizationId: ORG_A, userId: USER.id, role: 'OWNER' }]);

    await expect(guard.canActivate(httpContext({ user: USER, params: { orgId: ORG_B } }))).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      guard.canActivate(httpContext({ user: USER, params: { orgId: "' OR 1=1 --" } })),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(guard.canActivate(httpContext({ params: { orgId: ORG_A } }))).rejects.toBeInstanceOf(NotFoundException);
    // The lookup is always keyed by the authenticated user, never by client input alone.
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(findUnique.mock.calls[0][0].where.userId_organizationId).toEqual({ userId: USER.id, organizationId: ORG_B });
  });

  it('enforces role restrictions and stores the membership per organization', async () => {
    const customer: Membership = { id: 'm-c', organizationId: ORG_A, userId: USER.id, role: 'CUSTOMER' };
    const request: Record<string, unknown> = { user: USER, params: { orgId: ORG_A } };

    const restricted = setup([customer], ['OWNER', 'ADMIN']);
    await expect(restricted.guard.canActivate(httpContext(request))).rejects.toBeInstanceOf(ForbiddenException);
    expect(request.orgMemberships).toBeUndefined();

    const open = setup([customer]);
    await expect(open.guard.canActivate(httpContext(request))).resolves.toBe(true);
    const stored = request.orgMemberships as Map<string, Membership>;
    expect(stored.get(ORG_A)).toEqual(customer);
    expect(stored.has(ORG_B)).toBe(false);
  });
});
