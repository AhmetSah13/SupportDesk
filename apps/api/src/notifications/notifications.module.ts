import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { MailService } from './mail.service';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [RealtimeModule],
  providers: [MailService, NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
