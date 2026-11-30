import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { THEME_KEY, ThemeProvider, readTheme } from '@/context/ThemeContext';
import { chartThemes } from '@/config/chartTheme';
import { ThemeToggle } from './ThemeToggle';

beforeEach(() => {
  localStorage.removeItem(THEME_KEY);
  delete document.documentElement.dataset.theme;
});

describe('theme toggle', () => {
  it('defaults to dark, switches to light and back, and remembers the choice', async () => {
    render(<ThemeProvider><ThemeToggle /></ThemeProvider>);
    expect(document.documentElement.dataset.theme).toBe('dark');

    await userEvent.click(screen.getByRole('button', { name: 'Switch to light mode' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
    expect(readTheme()).toBe('light');

    await userEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
  });

  it('starts in light mode when that was saved, and ignores junk values', () => {
    localStorage.setItem(THEME_KEY, 'light');
    expect(readTheme()).toBe('light');
    localStorage.setItem(THEME_KEY, '<script>');
    expect(readTheme()).toBe('dark');
  });

  it('has a separate chart palette per theme with the gap color matching the surface', () => {
    expect(chartThemes.dark.chartSurface).toBe('#12151b');
    expect(chartThemes.light.chartSurface).toBe('#ffffff');
    expect(chartThemes.light.seriesColors).not.toEqual(chartThemes.dark.seriesColors);
  });
});
