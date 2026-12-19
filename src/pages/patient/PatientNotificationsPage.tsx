import { patientService } from '@/services/api/patientService';
import { NotificationsView } from '@/features/notifications/NotificationsView';

export function PatientNotificationsPage() {
  return (
    <NotificationsView
      fetchNotifications={(unreadOnly) => patientService.getNotifications(unreadOnly)}
      markRead={(id) => patientService.markNotificationRead(id)}
      markAllRead={() => patientService.markAllNotificationsRead()}
    />
  );
}
