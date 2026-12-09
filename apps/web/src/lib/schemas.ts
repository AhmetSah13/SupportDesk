import { z } from 'zod';
import { ARTICLE_STATUSES, ROLES, TICKET_PRIORITIES } from '@supportdesk/shared';

// Client-side validation mirrors the API DTO limits; the API stays authoritative.

export const loginSchema = z.object({
  email: z.email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required').max(128),
});

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.email('Enter a valid email address').max(254),
  password: z.string().min(8, 'Use at least 8 characters').max(128),
});

export const ticketSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(200),
  description: z.string().trim().min(1, 'Describe the issue').max(10000),
  priority: z.enum(TICKET_PRIORITIES),
});

export const messageSchema = z.object({
  body: z.string().trim().min(1, 'Write a message').max(5000),
});

export const organizationSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
});

export const memberSchema = z.object({
  email: z.email('Enter a valid email address'),
  role: z.enum(ROLES),
});

export const articleSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(200),
  body: z.string().trim().min(1, 'Write the article').max(50000),
  /** Comma-separated; at most 10 tags of up to 30 characters. */
  tags: z
    .string()
    .max(400)
    .refine((v) => {
      const tags = v.split(',').map((t) => t.trim()).filter(Boolean);
      return tags.length <= 10 && tags.every((t) => t.length <= 30);
    }, 'Use at most 10 tags of up to 30 characters'),
  status: z.enum(ARTICLE_STATUSES),
});

export type ArticleValues = z.infer<typeof articleSchema>;
export type LoginValues = z.infer<typeof loginSchema>;
export type RegisterValues = z.infer<typeof registerSchema>;
export type TicketValues = z.infer<typeof ticketSchema>;
export type MessageValues = z.infer<typeof messageSchema>;
export type OrganizationValues = z.infer<typeof organizationSchema>;
export type MemberValues = z.infer<typeof memberSchema>;
