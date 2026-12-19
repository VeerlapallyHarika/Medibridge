import { doctorService } from '@/services/api/doctorService';
import { NotificationsView } from '@/features/notifications/NotificationsView';

export function DoctorNotificationsPage() {
  return (
    <NotificationsView
      fetchNotifications={(unreadOnly) => doctorService.getNotifications(unreadOnly)}
      markRead={(id) => doctorService.markNotificationRead(id)}
      markAllRead={() => doctorService.markAllNotificationsRead()}
    />
  );
}
