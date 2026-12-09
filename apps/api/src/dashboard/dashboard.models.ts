import { Field, Int, ObjectType } from '@nestjs/graphql';

@ObjectType({ description: 'Number of tickets in one status or priority bucket' })
export class CountBucket {
  @Field()
  key: string;

  @Field(() => Int)
  count: number;
}

@ObjectType({ description: "Ticket totals visible to the caller's membership" })
export class DashboardSummary {
  @Field(() => Int)
  total: number;

  @Field(() => Int, { description: 'OPEN + IN_PROGRESS' })
  open: number;

  @Field(() => Int, { description: 'Open tickets without an assignee' })
  unassigned: number;

  @Field(() => [CountBucket])
  byStatus: CountBucket[];

  @Field(() => [CountBucket])
  byPriority: CountBucket[];
}

@ObjectType()
export class TicketTrendPoint {
  @Field({ description: 'UTC day, YYYY-MM-DD' })
  date: string;

  @Field(() => Int)
  created: number;

  @Field(() => Int)
  resolved: number;
}

@ObjectType({ description: 'Open workload of one staff member' })
export class AgentWorkload {
  @Field()
  membershipId: string;

  @Field()
  name: string;

  @Field(() => Int)
  open: number;

  @Field(() => Int)
  inProgress: number;
}
