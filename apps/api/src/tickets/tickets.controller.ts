import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { MessageDto, PaginatedResponse, TicketDto } from '@supportdesk/shared';
import { Role } from '../generated/prisma/enums';
import { CurrentMembership, MembershipContext, OrgMembershipGuard, OrgRoles } from '../organizations/membership.guard';
import {
  AssignTicketDto,
  CreateMessageDto,
  CreateTicketDto,
  ListTicketsQueryDto,
  UpdateTicketDto,
} from './dto/ticket.dto';
import { TicketsService } from './tickets.service';

@ApiTags('tickets')
@ApiBearerAuth()
@UseGuards(OrgMembershipGuard)
@Controller('organizations/:orgId/tickets')
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  /** Staff see all organization tickets; customers see only their own. */
  @Get()
  list(
    @Param('orgId') _orgId: string,
    @CurrentMembership() ctx: MembershipContext,
    @Query() query: ListTicketsQueryDto,
  ): Promise<PaginatedResponse<TicketDto>> {
    return this.tickets.list(ctx, query);
  }

  @Post()
  create(
    @Param('orgId') _orgId: string,
    @CurrentMembership() ctx: MembershipContext,
    @Body() dto: CreateTicketDto,
  ): Promise<TicketDto> {
    return this.tickets.create(ctx, dto);
  }

  @Get(':ticketId')
  findOne(
    @Param('orgId') _orgId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentMembership() ctx: MembershipContext,
  ): Promise<TicketDto> {
    return this.tickets.findOne(ctx, ticketId);
  }

  /** Update status/priority. Owners/admins: any ticket. Agents: assigned tickets only. */
  @Patch(':ticketId')
  @OrgRoles(Role.OWNER, Role.ADMIN, Role.AGENT)
  update(
    @Param('orgId') _orgId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentMembership() ctx: MembershipContext,
    @Body() dto: UpdateTicketDto,
  ): Promise<TicketDto> {
    return this.tickets.update(ctx, ticketId, dto);
  }

  @Patch(':ticketId/assignee')
  @OrgRoles(Role.OWNER, Role.ADMIN)
  assign(
    @Param('orgId') _orgId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentMembership() ctx: MembershipContext,
    @Body() dto: AssignTicketDto,
  ): Promise<TicketDto> {
    return this.tickets.assign(ctx, ticketId, dto);
  }

  @Get(':ticketId/messages')
  listMessages(
    @Param('orgId') _orgId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentMembership() ctx: MembershipContext,
  ): Promise<MessageDto[]> {
    return this.tickets.listMessages(ctx, ticketId);
  }

  @Post(':ticketId/messages')
  addMessage(
    @Param('orgId') _orgId: string,
    @Param('ticketId', ParseUUIDPipe) ticketId: string,
    @CurrentMembership() ctx: MembershipContext,
    @Body() dto: CreateMessageDto,
  ): Promise<MessageDto> {
    return this.tickets.addMessage(ctx, ticketId, dto.body);
  }
}
