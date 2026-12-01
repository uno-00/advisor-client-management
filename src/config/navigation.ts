import {
  BarChart3,
  CalendarDays,
  LineChart,
  Briefcase,
  Megaphone,
  ClipboardCheck,
  FileText,
  HeartHandshake,
  KanbanSquare,
  LayoutDashboard,
  ListChecks,
  Mail,
  MessagesSquare,
  Settings,
  ShieldAlert,
  Truck,
  Wallet,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  description: string;
  badgeKey?: 'lapses' | 'tasks' | 'approvals' | 'messages';
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

export const navSections: NavSection[] = [
  {
    title: 'Overview',
    items: [
      { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard, description: 'Your practice at a glance' },
    ],
  },
  {
    title: 'Book of Business',
    items: [
      { label: 'Clients', path: '/clients', icon: Users, description: 'Manage client profiles, households and contact details.' },
      { label: 'Policies', path: '/policies', icon: FileText, description: 'Track every policy, coverage, rider and premium schedule.' },
      { label: 'Premium Payments', path: '/payments', icon: Wallet, description: 'Due dates, payments, receipts and verification.' },
      { label: 'Fund Prices', path: '/fund-prices', icon: LineChart, description: 'Daily unit prices of the PRULink Peso Funds, updated from Pru Life UK.' },
      { label: 'Greetings/Updates', path: '/birthdays', icon: Megaphone, description: 'Birthday and anniversary greetings, and updates sent to many clients at once.' },
      { label: 'Anticipated Lapses', path: '/lapses', icon: ShieldAlert, description: 'Spot policies at risk of lapsing and act early.', badgeKey: 'lapses' },
    ],
  },
  {
    title: 'Servicing',
    items: [
      { label: 'Policy Review', path: '/policy-review', icon: ClipboardCheck, description: 'Schedule and document periodic coverage reviews.' },
      { label: 'Policy Delivery', path: '/policy-delivery', icon: Truck, description: 'Track contract delivery and acknowledgement.' },
      { label: 'After Sales', path: '/after-sales', icon: HeartHandshake, description: 'Post-issuance follow-ups and client care.' },
    ],
  },
  {
    title: 'Sales',
    items: [
      { label: 'New Business', path: '/new-business', icon: Briefcase, description: 'Prospects, applications and requirements.' },
      { label: 'Pipeline', path: '/pipeline', icon: KanbanSquare, description: 'Drag-and-drop sales pipeline board.' },
    ],
  },
  {
    title: 'Workspace',
    items: [
      { label: 'Calendar', path: '/calendar', icon: CalendarDays, description: 'Appointments, tasks, premiums, birthdays, anniversaries and follow-ups by day.' },
      { label: 'Tasks', path: '/tasks', icon: ListChecks, description: 'Your to-dos, follow-ups and reminders.', badgeKey: 'tasks' },
      { label: 'Messages', path: '/messages', icon: MessagesSquare, description: 'Conversations with clients: their replies and emails.', badgeKey: 'messages' },
      { label: 'Email Center', path: '/email', icon: Mail, description: 'Approvals, templates, campaigns and automated greetings.', badgeKey: 'approvals' },
      { label: 'Reports & Analytics', path: '/reports', icon: BarChart3, description: 'Production, persistency and activity reports.' },
      { label: 'Settings', path: '/settings', icon: Settings, description: 'Profile, preferences and automation rules.' },
    ],
  },
];

export const allNavItems = navSections.flatMap((s) => s.items);
