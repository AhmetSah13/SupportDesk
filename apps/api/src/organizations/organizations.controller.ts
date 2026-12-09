import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { MemberDto, MembershipDto } from '@supportdesk/shared';
import { Role } from '../generated/prisma/enums';
import { CurrentUser } from '../auth/guards';
import type { AuthUser } from '../auth/strategies';
import { AddMemberDto, CreateOrganizationDto, UpdateMemberRoleDto } from './dto/organization.dto';
import { CurrentMembership, MembershipContext, OrgMembershipGuard, OrgRoles } from './membership.guard';
import { OrganizationsService } from './organizations.service';

@ApiTags('organizations')
@ApiBearerAuth()
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  /** Creates an organization; the caller becomes its OWNER. */
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateOrganizationDto): Promise<MembershipDto> {
    return this.organizations.create(user.id, dto);
  }

  /** Organizations the caller belongs to, with the caller's role in each. */
  @Get()
  listMine(@CurrentUser() user: AuthUser): Promise<MembershipDto[]> {
    return this.organizations.listForUser(user.id);
  }

  @Get(':orgId/members')
  @UseGuards(OrgMembershipGuard)
  @OrgRoles(Role.OWNER, Role.ADMIN, Role.AGENT)
  listMembers(@Param('orgId') _orgId: string, @CurrentMembership() ctx: MembershipContext): Promise<MemberDto[]> {
    return this.organizations.listMembers(ctx);
  }

  @Post(':orgId/members')
  @UseGuards(OrgMembershipGuard)
  @OrgRoles(Role.OWNER, Role.ADMIN)
  addMember(
    @Param('orgId') _orgId: string,
    @CurrentMembership() ctx: MembershipContext,
    @Body() dto: AddMemberDto,
  ): Promise<MemberDto> {
    return this.organizations.addMember(ctx, dto);
  }

  @Patch(':orgId/members/:membershipId')
  @UseGuards(OrgMembershipGuard)
  @OrgRoles(Role.OWNER, Role.ADMIN)
  updateRole(
    @Param('orgId') _orgId: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
    @CurrentMembership() ctx: MembershipContext,
    @Body() dto: UpdateMemberRoleDto,
  ): Promise<MemberDto> {
    return this.organizations.updateRole(ctx, membershipId, dto.role);
  }

  @Delete(':orgId/members/:membershipId')
  @HttpCode(204)
  @UseGuards(OrgMembershipGuard)
  @OrgRoles(Role.OWNER, Role.ADMIN)
  removeMember(
    @Param('orgId') _orgId: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
    @CurrentMembership() ctx: MembershipContext,
  ): Promise<void> {
    return this.organizations.removeMember(ctx, membershipId);
  }
}
