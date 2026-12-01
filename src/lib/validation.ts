import { z } from 'zod';
import { daysFromToday } from '@/lib/utils';

const phPhone = z
  .string()
  .trim()
  .min(1, 'Mobile number is required')
  .refine((v) => /^(\+63|0)9\d{9}$/.test(v.replace(/[\s-]/g, '')), 'Use a PH mobile number, e.g. 0917 123 4567');

export const quickClientSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter the full name').max(80, 'Name is too long'),
  email: z.string().trim().min(1, 'Email is required').email('Enter a valid email address'),
  phone: phPhone,
  birthDate: z
    .string()
    .min(1, 'Birth date is required')
    .refine((v) => daysFromToday(v) < 0, 'Birth date must be in the past'),
  status: z.enum(['Active', 'Prospect']),
});
export type QuickClientValues = z.infer<typeof quickClientSchema>;

export const quickTaskSchema = z.object({
  title: z.string().trim().min(3, 'Task title must be at least 3 characters').max(120, 'Keep it under 120 characters'),
  clientName: z.string().trim().max(80),
  dueDate: z.string().min(1, 'Due date is required'),
  dueTime: z.string(),
  priority: z.enum(['High', 'Medium', 'Low']),
  category: z.enum(['Follow-up', 'Policy Review', 'Delivery', 'After Sales', 'Meeting', 'Admin']),
});
export type QuickTaskValues = z.infer<typeof quickTaskSchema>;

export const quickEventSchema = z.object({
  type: z.enum(['Meeting', 'Policy Review', 'Delivery']),
  clientName: z.string().trim().min(2, 'Client name is required'),
  title: z.string().trim().min(3, 'Add a short title'),
  date: z
    .string()
    .min(1, 'Date is required')
    .refine((v) => daysFromToday(v) >= 0, 'Appointments cannot be in the past'),
  detail: z.string().trim().max(160, 'Keep notes under 160 characters'),
});
export type QuickEventValues = z.infer<typeof quickEventSchema>;

export const loginSchema = z.object({
  email: z.string().trim().min(1, 'Email is required').email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  remember: z.boolean(),
});
export type LoginValues = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({
  email: z.string().trim().min(1, 'Email is required').email('Enter a valid email address'),
});
export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;

/** Same policy as the server (PasswordRules): at least 10 characters with letters and numbers. */
export const resetPasswordSchema = z
  .object({
    password: z
      .string()
      .min(10, 'Use at least 10 characters')
      .regex(/[A-Za-z]/, 'Include at least one letter')
      .regex(/[0-9]/, 'Include at least one number'),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'The passwords do not match' });
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;
