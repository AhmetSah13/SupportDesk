import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { MemberDto, MembershipDto } from '@supportdesk/shared';
import { Role } from '../generated/prisma/enums';
import { memberSelect } from '../common/selects';
import { PrismaService } from '../prisma/prisma.service';
import { AddMemberDto, CreateOrganizationDto } from './dto/organization.dto';
import type { MembershipContext } from './membership.guard';

const organizationSelect = { id: true, name: true, slug: true } as const;
const SLUG_MAX_BASE_LENGTH = 40;

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX_BASE_LENGTH);
  return `${base || 'org'}-${randomBytes(3).toString('hex')}`;
}

@Injectable()
export class OrganizationsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateOrganizationDto): Promise<MembershipDto> {
    const organization = await this.prisma.organization.create({
      data: {
        name: dto.name.trim(),
        slug: slugify(dto.name),
        memberships: { create: { userId, role: Role.OWNER } },
      },
      select: { ...organizationSelect, memberships: { where: { userId }, select: { id: true, role: true } } },
    });
    const [membership] = organization.memberships;
    return { id: membership.id, role: membership.role, organization: { id: organization.id, name: organization.name, slug: organization.slug } };
  }

  listForUser(userId: string): Promise<MembershipDto[]> {
    return this.prisma.membership.findMany({
      where: { userId },
      select: { id: true, role: true, organization: { select: organizationSelect } },
      orderBy: { organization: { name: 'asc' } },
    });
  }

  listMembers(ctx: MembershipContext): Promise<MemberDto[]> {
    return this.prisma.membership.findMany({
      where: { organizationId: ctx.organizationId },
      select: memberSelect,
      orderBy: { createdAt: 'asc' },
    });
  }

  async addMember(ctx: MembershipContext, dto: AddMemberDto): Promise<MemberDto> {
    this.assertCanGrant(ctx, dto.role);
    const user = await this.prisma.user.findUnique({ where: { email: dto.email }, select: { id: true } });
    if (!user) throw new NotFoundException('No registered user with this email');

    const existing = await this.prisma.membership.findUnique({
      where: { userId_organizationId: { userId: user.id, organizationId: ctx.organizationId } },
    });
    if (existing) throw new ConflictException('User is already a member');

    return this.prisma.membership.create({
      data: { userId: user.id, organizationId: ctx.organizationId, role: dto.role },
      select: memberSelect,
    });
  }

  async updateRole(ctx: MembershipContext, membershipId: string, role: Role): Promise<MemberDto> {
    const target = await this.findMemberInOrg(ctx, membershipId);
    this.assertCanManage(ctx, target.role);
    this.assertCanGrant(ctx, role);

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.membership.update({ where: { id: target.id }, data: { role }, select: memberSelect });
      await this.assertOwnerRemains(tx, ctx.organizationId);
      return updated;
    });
  }

  async removeMember(ctx: MembershipContext, membershipId: string): Promise<void> {
    const target = await this.findMemberInOrg(ctx, membershipId);
    this.assertCanManage(ctx, target.role);

    await this.prisma.$transaction(async (tx) => {
      await tx.ticket.updateMany({
        where: { organizationId: ctx.organizationId, assigneeMembershipId: target.id },
        data: { assigneeMembershipId: null },
      });
      // Requested tickets/messages keep a RESTRICT FK: such members are rejected
      // with 409 by the Prisma exception filter; change their role instead.
      await tx.membership.delete({ where: { id: target.id } });
      await this.assertOwnerRemains(tx, ctx.organizationId);
    });
  }

  private async findMemberInOrg(ctx: MembershipContext, membershipId: string) {
    const member = await this.prisma.membership.findFirst({
      where: { id: membershipId, organizationId: ctx.organizationId },
      select: { id: true, role: true },
    });
    if (!member) throw new NotFoundException('Member not found');
    return member;
  }

  /** Only owners may grant the OWNER role. */
  private assertCanGrant(ctx: MembershipContext, role: Role): void {
    if (role === Role.OWNER && ctx.role !== Role.OWNER) {
      throw new ForbiddenException('Only owners can grant the OWNER role');
    }
  }

  /** Admins cannot modify owners. */
  private assertCanManage(ctx: MembershipContext, targetRole: Role): void {
    if (targetRole === Role.OWNER && ctx.role !== Role.OWNER) {
      throw new ForbiddenException('Only owners can manage owners');
    }
  }

  private async assertOwnerRemains(
    tx: Pick<PrismaService, 'membership'>,
    organizationId: string,
  ): Promise<void> {
    const owners = await tx.membership.count({ where: { organizationId, role: Role.OWNER } });
    if (owners === 0) throw new BadRequestException('An organization must keep at least one owner');
  }
}
