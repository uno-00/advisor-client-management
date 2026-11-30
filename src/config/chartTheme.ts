// Chart colors per theme. Categorical series keep a fixed order (rose, blue, gold, teal): assign by entity,
// never cycle or re-rank. Both sets were checked with the dataviz validator on their own surface
// (lightness band, chroma floor, color-blind separation, normal-vision floor, contrast): all pass.
import { useTheme, type Theme } from '@/context/ThemeContext';

export interface ChartTheme {
  seriesColors: readonly [string, string, string, string];
  otherColor: string;
  /** Chart surface: used for the 2px gaps between adjacent marks. */
  chartSurface: string;
  chartAxis: { stroke: string; tick: { fill: string; fontSize: number } };
  chartGrid: { stroke: string; strokeDasharray: string };
  chartCursor: { fill: string; stroke: string };
  /** Value labels drawn inside the plot. */
  labelFill: string;
  /** Single-hue ramp for ordered stages (muted → strong). */
  stageRamp: readonly string[];
}

const dark: ChartTheme = {
  seriesColors: ['#e5646c', '#5c8ef0', '#b08420', '#229c8e'],
  otherColor: '#7c8496',
  chartSurface: '#12151b',
  chartAxis: { stroke: '#2a2f3a', tick: { fill: '#8d95a6', fontSize: 12 } },
  chartGrid: { stroke: '#1f232c', strokeDasharray: '0' },
  chartCursor: { fill: '#1d2129', stroke: '#3a404c' },
  labelFill: '#a6adbb',
  stageRamp: ['#4a2a2f', '#6a3138', '#8c3a42', '#ae444d', '#c9505a', '#e0656e', '#f08d93'],
};

const light: ChartTheme = {
  seriesColors: ['#c9474f', '#2f62b8', '#a87b17', '#0f8c7c'],
  otherColor: '#94a3b8',
  chartSurface: '#ffffff',
  chartAxis: { stroke: '#e5e7eb', tick: { fill: '#5b6678', fontSize: 12 } },
  chartGrid: { stroke: '#eef0f3', strokeDasharray: '0' },
  chartCursor: { fill: '#f1f5f9', stroke: '#cbd5e1' },
  labelFill: '#475569',
  stageRamp: ['#f5d3d6', '#eeb3b8', '#e38f96', '#d76a73', '#c9474f', '#a8363e', '#842a31'],
};

export const chartThemes: Record<Theme, ChartTheme> = { dark, light };

/** The chart colors for the current theme; charts re-render when the theme changes. */
export function useChartTheme(): ChartTheme {
  return chartThemes[useTheme().theme];
}

/** Charts animate in, except for people who ask their device to reduce motion. */
export const chartAnimate = typeof window === 'undefined' || !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
