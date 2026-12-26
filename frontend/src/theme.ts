import { theme, type ThemeConfig } from 'antd';

/** Ant Design theme, aligned with the colors in tailwind.config.js */
export const antdTheme: ThemeConfig = {
  algorithm: theme.darkAlgorithm,
  token: {
    colorPrimary: '#77dd6d',
    colorTextLightSolid: '#003a05',
    colorBgBase: '#121416',
    colorBgContainer: '#1a1c1e',
    colorBgElevated: '#1e2022',
    colorTextBase: '#e2e2e5',
    fontFamily: "'Inter Variable', sans-serif",
    borderRadius: 4,
  },
  components: { Button: { dangerColor: '#ffffff' } },
};

/** Colors for charts, which cannot use CSS classes */
export const chartColors = {
  battery: '#77dd6d',
  load: '#7fb0ea',
  line: '#ffba38',
  batteryVoltage: '#b8a5ee',
  limit: '#ffb4ab',
  axis: '#a3adb8',
  grid: '#333537',
  tooltip: '#1e2022',
};
