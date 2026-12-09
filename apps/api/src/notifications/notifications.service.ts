import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NotificationKind } from '@supportdesk/shared';
import { Queue, Worker, type ConnectionOptions } from 'bullmq';
import type { AppEnv } from '../config/env';
import { Role, TicketPriority, TicketStatus } from '../generated/prisma/enums';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { MailService } from './mail.service';

export interface TicketEmailJob {
  organizationId: string;
  ticketId: string;
  kind: NotificationKind;
  /** Membership that caused the event; never emailed about their own action. */
  actorMembershipId?: string;
}

const EMAIL_QUEUE = 'ticket-email';
const SLA_QUEUE = 'sla-check';
const SLA_SCHEDULER_ID = 'sla-check-every-interval';
const SLA_BATCH_SIZE = 100;
const HOUR_MS = 60 * 60 * 1000;

/** Time to resolution allowed per priority, measured from ticket creation. */
export const SLA_HOURS: Record<TicketPriority, number> = {
  [TicketPriority.URGENT]: 4,
  [TicketPriority.HIGH]: 24,
  [TicketPriority.MEDIUM]: 72,
  [TicketPriority.LOW]: 168,
};

const MANAGER_ROLES: Role[] = [Role.OWNER, Role.ADMIN];
const SUBJECTS: Record<NotificationKind, string> = {
  ticket_created: 'New ticket',
  ticket_message: 'New reply on ticket',
  sla_breached: 'SLA deadline passed for ticket',
};

/**
 * BullMQ producer and in-process workers for:
 * - `ticket-email`: one notification email per recipient (retried with backoff);
 * - `sla-check`: repeatable job that marks open tickets past their SLA deadline.
 * Workers run inside the API process; a separate worker process is a later scaling step.
 */
@Injectable()
export class NotificationsService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly connection: ConnectionOptions;
  private readonly emailQueue: Queue<TicketEmailJob>;
  private readonly slaQueue: Queue;
  private readonly workers: Worker[] = [];

  constructor(
    private readonly config: ConfigService<AppEnv, true>,
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly realtime: RealtimeGateway,
  ) {
    // BullMQ requires maxRetriesPerRequest: null for its blocking connections.
    this.connection = { url: config.get('REDIS_URL', { infer: true }), maxRetriesPerRequest: null };
    this.emailQueue = new Queue<TicketEmailJob>(EMAIL_QUEUE, {
      connection: this.connection,
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: 'exponential', delay: 5_000 },
        removeOnComplete: 1000,
        removeOnFail: 1000,
      },
    });
    this.slaQueue = new Queue(SLA_QUEUE, { connection: this.connection });
  }

  async onModuleInit(): Promise<void> {
    this.workers.push(
      new Worker<TicketEmailJob>(EMAIL_QUEUE, (job) => this.sendTicketEmail(job.data), { connection: this.connection }),
      new Worker(SLA_QUEUE, () => this.checkSla(), { connection: this.connection, concurrency: 1 }),
    );
    for (const worker of this.workers) {
      worker.on('failed', (job, error) => this.logger.warn(`Job ${job?.queueName}/${job?.id} failed: ${error.message}`));
      worker.on('error', (error) => this.logger.warn(`Worker error: ${error.message}`));
    }
    const everyMs = this.config.get('SLA_CHECK_INTERVAL_SECONDS', { infer: true }) * 1000;
    await this.slaQueue.upsertJobScheduler(SLA_SCHEDULER_ID, { every: everyMs }, { name: 'check' });
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.allSettled([...this.workers.map((w) => w.close()), this.emailQueue.close(), this.slaQueue.close()]);
  }

  /** Enqueues an email notification; failures to enqueue never fail the user's request. */
  async enqueueTicketEmail(job: TicketEmailJob): Promise<void> {
    try {
      await this.emailQueue.add(job.kind, job);
    } catch (error) {
      this.logger.warn(`Could not enqueue ${job.kind} email: ${(error as Error).message}`);
    }
  }

  /** Recipients are resolved inside the ticket's organization only. */
  private async sendTicketEmail({ organizationId, ticketId, kind, actorMembershipId }: TicketEmailJob): Promise<void> {
    const ticket = await this.prisma.ticket.findFirst({
      where: { id: ticketId, organizationId },
      select: {
        number: true,
        title: true,
        organization: { select: { name: true } },
        requester: { select: { id: true, user: { select: { email: true } } } },
        assignee: { select: { id: true, user: { select: { email: true } } } },
      },
    });
    if (!ticket) return; // Deleted meanwhile: nothing to notify.

    // Rules: messages go to requester + assignee; SLA breaches to the assignee;
    // owners/admins get new tickets and anything on an unassigned ticket.
    const recipients = new Map<string, string>(); // membershipId -> email
    if (kind === 'ticket_message') recipients.set(ticket.requester.id, ticket.requester.user.email);
    if (kind !== 'ticket_created' && ticket.assignee) recipients.set(ticket.assignee.id, ticket.assignee.user.email);
    if (kind === 'ticket_created' || !ticket.assignee) {
      const managers = await this.prisma.membership.findMany({
        where: { organizationId, role: { in: MANAGER_ROLES } },
        select: { id: true, user: { select: { email: true } } },
      });
      for (const m of managers) recipients.set(m.id, m.user.email);
    }
    if (actorMembershipId) recipients.delete(actorMembershipId);

    const link = `${this.config.get('WEB_ORIGIN', { infer: true })}/orgs/${organizationId}/tickets/${ticketId}`;
    const subject = `[${ticket.organization.name}] ${SUBJECTS[kind]} #${ticket.number}: ${ticket.title}`;
    const text = `${SUBJECTS[kind]} #${ticket.number} "${ticket.title}" in ${ticket.organization.name}.\n\nOpen it: ${link}\n`;
    // One email per recipient so addresses are never disclosed to each other.
    for (const email of new Set(recipients.values())) await this.mail.send(email, subject, text);
  }

  /** Marks open tickets past their deadline once, then notifies staff live and by email. */
  async checkSla(): Promise<number> {
    const now = Date.now();
    const overdue = await this.prisma.ticket.findMany({
      where: {
        slaBreachedAt: null,
        status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] },
        OR: Object.entries(SLA_HOURS).map(([priority, hours]) => ({
          priority: priority as TicketPriority,
          createdAt: { lt: new Date(now - hours * HOUR_MS) },
        })),
      },
      select: { id: true, organizationId: true, number: true, title: true },
      orderBy: { createdAt: 'asc' },
      take: SLA_BATCH_SIZE,
    });

    let marked = 0;
    for (const ticket of overdue) {
      // Conditional update makes the mark idempotent if two checks overlap.
      const { count } = await this.prisma.ticket.updateMany({
        where: { id: ticket.id, organizationId: ticket.organizationId, slaBreachedAt: null },
        data: { slaBreachedAt: new Date(now) },
      });
      if (count === 0) continue;
      marked++;
      await this.realtime.notifyStaff({
        organizationId: ticket.organizationId,
        ticketId: ticket.id,
        ticketNumber: ticket.number,
        kind: 'sla_breached',
        title: ticket.title,
      });
      await this.enqueueTicketEmail({ organizationId: ticket.organizationId, ticketId: ticket.id, kind: 'sla_breached' });
    }
    if (marked > 0) this.logger.log(`SLA check marked ${marked} ticket(s) as breached`);
    return marked;
  }
}
