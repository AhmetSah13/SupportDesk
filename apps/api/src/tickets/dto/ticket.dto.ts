import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SORT_ORDERS,
  TICKET_SORT_FIELDS,
  type SortOrder,
  type TicketSortField,
} from '@supportdesk/shared';
import { TicketPriority, TicketStatus } from '../../generated/prisma/enums';

export class CreateTicketDto {
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title: string;

  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  description: string;

  @IsOptional()
  @IsEnum(TicketPriority)
  priority?: TicketPriority;
}

export class UpdateTicketDto {
  @IsOptional()
  @IsEnum(TicketStatus)
  status?: TicketStatus;

  @IsOptional()
  @IsEnum(TicketPriority)
  priority?: TicketPriority;
}

export class AssignTicketDto {
  /** Membership id of a staff member in the same organization, or null to unassign. */
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  assigneeMembershipId: string | null;
}

const ASSIGNEE_FILTER_PATTERN = /^(me|unassigned|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export class ListTicketsQueryDto {
  /** Case-insensitive match on title/description, or an exact ticket number. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;

  @IsOptional()
  @IsEnum(TicketStatus)
  status?: TicketStatus;

  @IsOptional()
  @IsEnum(TicketPriority)
  priority?: TicketPriority;

  /** 'me', 'unassigned' or a membership id. Ignored for customers. */
  @IsOptional()
  @Matches(ASSIGNEE_FILTER_PATTERN, { message: "assignee must be 'me', 'unassigned' or a membership id" })
  assignee?: string;

  @IsOptional()
  @IsIn(TICKET_SORT_FIELDS)
  sort?: TicketSortField;

  @IsOptional()
  @IsIn(SORT_ORDERS)
  order?: SortOrder;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  pageSize: number = DEFAULT_PAGE_SIZE;
}

export class CreateMessageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  body: string;
}
