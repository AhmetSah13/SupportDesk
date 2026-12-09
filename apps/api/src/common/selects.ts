// Shared Prisma select shapes so responses never include sensitive columns
// such as passwordHash.

export const publicUserSelect = { id: true, email: true, name: true } as const;

export const memberSelect = {
  id: true,
  role: true,
  user: { select: publicUserSelect },
} as const;
