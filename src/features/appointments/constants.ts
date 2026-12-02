import type { BadgeTone } from '@/components/ui/Badge';
import type { AppointmentStatus, AppointmentType } from '@/types/domain';

/** Types offered for new appointments (Delivery stays readable on older ones; policy delivery is in After Sales). */
export const APPOINTMENT_TYPES: AppointmentType[] = ['Meeting', 'Consultation', 'Policy Review'];

export const APPOINTMENT_STATUS_LABEL: Record<AppointmentStatus, string> = { scheduled: 'Scheduled', done: 'Done', rescheduled: 'Rescheduled', cancelled: 'Cancelled', no_show: 'No Show' };
export const APPOINTMENT_STATUS_TONE: Record<AppointmentStatus, BadgeTone> = { scheduled: 'navy', done: 'success', rescheduled: 'info', cancelled: 'neutral', no_show: 'danger' };

/** Closed: it no longer needs doing (ticked off in Tasks and the Calendar). */
export const isClosedAppointment = (s?: AppointmentStatus) => s === 'done' || s === 'cancelled' || s === 'no_show';
