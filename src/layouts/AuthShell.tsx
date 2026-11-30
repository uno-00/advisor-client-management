import type { ReactNode } from 'react';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import loginBackground from '@/assets/login-background.jpg';
import pruLifeLogo from '@/assets/prulife-logo-white.png';

/**
 * Sign-in and password recovery: full-screen background ("Dream bigger. Achieve more." with the city on the right),
 * the Pru Life UK logo top left, and the card on the empty left side so the words and the skyline stay visible.
 * On smaller screens the card is centered. The background is the same in light and dark mode.
 */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#121216] px-4 py-24 lg:items-start lg:pl-[4vw] xl:pl-[7vw]">
      <img src={loginBackground} alt="" aria-hidden className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-[78%_center] lg:object-[60%_center] xl:object-[70%_center]" />
      {/* Darkens only behind the card on small screens, where it covers the picture. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-black/40 lg:bg-transparent" />

      <header className="absolute left-4 right-4 top-4 flex items-center justify-between sm:left-8 sm:right-6 sm:top-6 lg:left-[4vw] xl:left-[7vw]">
        <img src={pruLifeLogo} alt="Pru Life UK" className="h-8 w-auto sm:h-10" />
        <ThemeToggle />
      </header>

      <main className="relative w-full max-w-[420px] animate-slide-up">
        <div className="rounded-2xl border border-line bg-surface/90 p-7 shadow-pop backdrop-blur-xl sm:p-9">{children}</div>
        <p className="mt-6 text-center text-xs leading-relaxed text-white/70">
          Birthdays, premiums and policy reviews in one calm workspace.
          <br />
          An independent productivity tool, not an official Pru Life UK system.
        </p>
      </main>
    </div>
  );
}
