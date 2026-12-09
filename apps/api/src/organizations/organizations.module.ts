import { Module } from '@nestjs/common';
import { OrgMembershipGuard } from './membership.guard';
import { OrganizationsController } from './organizations.controller';
import { OrganizationsService } from './organizations.service';

@Module({
  controllers: [OrganizationsController],
  providers: [OrganizationsService, OrgMembershipGuard],
  exports: [OrgMembershipGuard],
})
export class OrganizationsModule {}
