// Shared, long-lived view-model types. Newer domain types live in ./domain.ts and ./dashboard.ts;
// types are added here only when more than one module needs them.

export type ID = string;

export type TaskPriority = 'High' | 'Medium' | 'Low';
export type TaskStatus = 'Pending' | 'Completed';
export type TaskCategory = 'Follow-up' | 'Policy Review' | 'Delivery' | 'After Sales' | 'Meeting' | 'Admin';

export interface Task {
  id: ID;
  title: string;
  clientName?: string;
  clientId?: ID;
  dueDate: string; // yyyy-mm-dd (Asia/Manila)
  dueTime?: string; // HH:mm
  priority: TaskPriority;
  status: TaskStatus;
  category: TaskCategory;
}

export type EventType = 'Birthday' | 'Policy Anniversary' | 'Meeting' | 'Policy Review' | 'Delivery';

export interface UpcomingEvent {
  id: ID;
  type: EventType;
  title: string;
  clientName: string;
  date: string;
  detail?: string;
}

export type ActivityType = 'client' | 'policy' | 'task' | 'email' | 'payment' | 'pipeline';

export interface Activity {
  id: ID;
  type: ActivityType;
  message: string;
  clientId?: ID;
  timestamp: string; // ISO datetime (UTC)
}

export interface Notification {
  id: ID;
  title: string;
  description: string;
  timestamp: string;
  read: boolean;
  kind: 'birthday' | 'lapse' | 'task' | 'payment' | 'system';
  href?: string;
}

export interface User {
  id: ID;
  name: string;
  email: string;
  role: string;
  agentCode: string;
}
