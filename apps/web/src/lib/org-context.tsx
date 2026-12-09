'use client';

import { createContext, useContext } from 'react';
import type { MembershipDto } from '@supportdesk/shared';

/** Active membership for the current /orgs/[orgId] route. */
export const OrgContext = createContext<MembershipDto | null>(null);

export function useMembership(): MembershipDto {
  const membership = useContext(OrgContext);
  if (!membership) throw new Error('useMembership must be used inside the org layout');
  return membership;
}
