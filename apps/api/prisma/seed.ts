/**
 * Synthetic development seed: two organizations to demonstrate tenant
 * isolation. WARNING: clears all application tables first — local dev only.
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import type { Role, TicketPriority, TicketStatus } from '../src/generated/prisma/enums';
import { hashPassword } from '../src/auth/password';

const SEED_PASSWORD = 'Password123!';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

const users = [
  { key: 'acmeOwner', email: 'owner@acme.test', name: 'Olivia Owner' },
  { key: 'alex', email: 'alex@demo.test', name: 'Alex Multi-Org' },
  { key: 'acmeAgent', email: 'agent@acme.test', name: 'Aaron Agent' },
  { key: 'acmeCustomer1', email: 'customer1@acme.test', name: 'Cara Customer' },
  { key: 'acmeCustomer2', email: 'customer2@acme.test', name: 'Carl Customer' },
  { key: 'globexOwner', email: 'owner@globex.test', name: 'Gina Owner' },
  { key: 'globexAgent', email: 'agent@globex.test', name: 'Gary Agent' },
  { key: 'globexCustomer', email: 'customer@globex.test', name: 'Grace Customer' },
] as const;
type UserKey = (typeof users)[number]['key'];

const organizations: { name: string; slug: string; members: [UserKey, Role][] }[] = [
  {
    name: 'Acme Support',
    slug: 'acme',
    members: [
      ['acmeOwner', 'OWNER'],
      ['alex', 'ADMIN'],
      ['acmeAgent', 'AGENT'],
      ['acmeCustomer1', 'CUSTOMER'],
      ['acmeCustomer2', 'CUSTOMER'],
    ],
  },
  {
    name: 'Globex Help',
    slug: 'globex',
    members: [
      ['globexOwner', 'OWNER'],
      ['alex', 'AGENT'],
      ['globexAgent', 'AGENT'],
      ['globexCustomer', 'CUSTOMER'],
    ],
  },
];

interface SeedTicket {
  org: string;
  requester: UserKey;
  assignee?: UserKey;
  title: string;
  description: string;
  status?: TicketStatus;
  priority?: TicketPriority;
  messages: [UserKey, string][];
}

const tickets: SeedTicket[] = [
  {
    org: 'acme',
    requester: 'acmeCustomer1',
    assignee: 'acmeAgent',
    title: 'Cannot reset my password',
    description: 'The reset email never arrives.',
    status: 'IN_PROGRESS',
    priority: 'HIGH',
    messages: [
      ['acmeCustomer1', 'I tried three times today.'],
      ['acmeAgent', 'Thanks, I am checking the mail logs now.'],
    ],
  },
  {
    org: 'acme',
    requester: 'acmeCustomer2',
    title: 'Invoice shows wrong company name',
    description: 'Our March invoice lists an old company name.',
    messages: [['acmeCustomer2', 'Please update it to Carl Industries.']],
  },
  {
    org: 'acme',
    requester: 'acmeCustomer1',
    title: 'Feature request: dark mode',
    description: 'Would love a dark theme.',
    priority: 'LOW',
    messages: [],
  },
  {
    org: 'globex',
    requester: 'globexCustomer',
    assignee: 'globexAgent',
    title: 'API rate limit questions',
    description: 'What are the limits on the Pro plan?',
    messages: [['globexCustomer', 'We hit 429 errors yesterday.']],
  },
];

const HISTORY_DAYS = 28;
const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY_SUBJECTS = [
  'Login loop after password change',
  'Export to CSV times out',
  'Billing address cannot be saved',
  'Webhook deliveries delayed',
  'Two-factor code not accepted',
  'Dashboard loads slowly',
  'Question about seat pricing',
  'Attachment upload fails',
  'Email notifications missing',
  'Wrong timezone in reports',
];
const HISTORY_PLAN: { org: string; count: number; requesters: UserKey[]; assignees: (UserKey | null)[] }[] = [
  { org: 'acme', count: 36, requesters: ['acmeCustomer1', 'acmeCustomer2'], assignees: ['acmeAgent', 'alex', null] },
  { org: 'globex', count: 12, requesters: ['globexCustomer'], assignees: ['globexAgent', 'alex', null] },
];
const HISTORY_PRIORITIES: TicketPriority[] = ['LOW', 'MEDIUM', 'MEDIUM', 'HIGH', 'URGENT'];

/** Small deterministic PRNG (mulberry32) so every seed run produces the same data. */
function prng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function seedHistory(
  orgIds: Record<string, string>,
  membershipIds: Record<string, Partial<Record<UserKey, string>>>,
): Promise<void> {
  const random = prng(42);
  const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)]!;
  const now = Date.now();

  for (const plan of HISTORY_PLAN) {
    const members = membershipIds[plan.org];
    for (let i = 0; i < plan.count; i++) {
      const createdAt = new Date(now - (1 + random() * (HISTORY_DAYS - 1)) * DAY_MS);
      const ageDays = (now - createdAt.getTime()) / DAY_MS;
      const assignee = pick(plan.assignees);
      // Older tickets are more likely to be finished; unassigned ones stay open.
      const roll = random();
      let status: TicketStatus = 'OPEN';
      if (assignee) {
        if (roll < Math.min(0.85, 0.3 + ageDays / 10)) status = roll < 0.2 ? 'CLOSED' : 'RESOLVED';
        else if (roll < 0.95) status = 'IN_PROGRESS';
      }
      const resolvedAt =
        status === 'RESOLVED' || status === 'CLOSED'
          ? new Date(Math.min(now, createdAt.getTime() + (0.2 + random() * 4) * DAY_MS))
          : null;

      const { ticketSeq } = await prisma.organization.update({
        where: { id: orgIds[plan.org] },
        data: { ticketSeq: { increment: 1 } },
      });
      await prisma.ticket.create({
        data: {
          organizationId: orgIds[plan.org],
          number: ticketSeq,
          title: pick(HISTORY_SUBJECTS),
          description: 'Synthetic ticket generated by the seed script.',
          status,
          priority: pick(HISTORY_PRIORITIES),
          requesterMembershipId: members[pick(plan.requesters)]!,
          assigneeMembershipId: assignee ? members[assignee]! : null,
          createdAt,
          resolvedAt,
          updatedAt: resolvedAt ?? createdAt,
        },
      });
    }
  }
}

async function main(): Promise<void> {
  await prisma.$transaction([
    prisma.message.deleteMany(),
    prisma.ticket.deleteMany(),
    prisma.membership.deleteMany(),
    prisma.refreshToken.deleteMany(),
    prisma.organization.deleteMany(),
    prisma.user.deleteMany(),
  ]);

  const passwordHash = await hashPassword(SEED_PASSWORD);
  const userIds = {} as Record<UserKey, string>;
  for (const u of users) {
    const created = await prisma.user.create({ data: { email: u.email, name: u.name, passwordHash } });
    userIds[u.key] = created.id;
  }

  // membershipIds[orgSlug][userKey]
  const orgIds: Record<string, string> = {};
  const membershipIds: Record<string, Partial<Record<UserKey, string>>> = {};
  for (const org of organizations) {
    const created = await prisma.organization.create({ data: { name: org.name, slug: org.slug } });
    orgIds[org.slug] = created.id;
    membershipIds[org.slug] = {};
    for (const [key, role] of org.members) {
      const m = await prisma.membership.create({
        data: { userId: userIds[key], organizationId: created.id, role },
      });
      membershipIds[org.slug][key] = m.id;
    }
  }

  // Synthetic history so dashboard charts have data: deterministic tickets spread
  // over the past weeks. Created before the hand-written tickets above so those
  // remain the newest (the smoke tests look them up by recency).
  await seedHistory(orgIds, membershipIds);

  for (const t of tickets) {
    const members = membershipIds[t.org];
    const { ticketSeq } = await prisma.organization.update({
      where: { id: orgIds[t.org] },
      data: { ticketSeq: { increment: 1 } },
    });
    const ticket = await prisma.ticket.create({
      data: {
        organizationId: orgIds[t.org],
        number: ticketSeq,
        title: t.title,
        description: t.description,
        status: t.status,
        priority: t.priority,
        requesterMembershipId: members[t.requester]!,
        assigneeMembershipId: t.assignee ? members[t.assignee]! : null,
      },
    });
    for (const [author, body] of t.messages) {
      await prisma.message.create({
        data: { organizationId: orgIds[t.org], ticketId: ticket.id, authorMembershipId: members[author]!, body },
      });
    }
  }

  console.log(
    `Seeded ${users.length} users, ${organizations.length} organizations, ${tickets.length} tickets plus synthetic history.`,
  );
  console.log(`All seed users share the synthetic password: ${SEED_PASSWORD}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
