/** One small icon set, drawn on a 24 grid with the same stroke everywhere. */
const PATHS = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  x: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  minus: 'M6 12h12',
  clock: 'M12 7.5V12l3 2M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17z',
  external: 'M13.5 5H19v5.5M19 5l-8.5 8.5M10 6.5H6.5a1.5 1.5 0 00-1.5 1.5v9.5A1.5 1.5 0 006.5 19H16a1.5 1.5 0 001.5-1.5V14',
  copy: 'M9 9h9.5A1.5 1.5 0 0120 10.5V19a1.5 1.5 0 01-1.5 1.5H10A1.5 1.5 0 018.5 19V9zM15.5 9V5.5A1.5 1.5 0 0014 4H5.5A1.5 1.5 0 004 5.5V14a1.5 1.5 0 001.5 1.5h3',
  back: 'M10.5 5.5L4 12l6.5 6.5M4.5 12H20',
  plus: 'M12 5v14M5 12h14',
  people: 'M9 11.5a3.25 3.25 0 100-6.5 3.25 3.25 0 000 6.5zM3 19.5c.6-3 3-4.75 6-4.75s5.4 1.75 6 4.75M16 5.3a3.25 3.25 0 010 5.9M18 14.9c1.6.6 2.7 2 3 4.6',
  person: 'M12 11.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM5 20c.7-3.4 3.5-5.25 7-5.25s6.3 1.85 7 5.25',
  finger:
    'M7.5 9.5a4.5 4.5 0 019 0v3.2M12 10v3.5c0 2.4-.6 4.6-1.8 6.5M5 13.5c.3 2-.1 3.9-.9 5.5M8.2 13.2c.2 2.6-.4 5-1.5 7M15.6 15.5c-.2 1.9-.7 3.6-1.5 5.1M19 12.5c.2 2.4 0 4.700-.6 6.500M6 6.200a7.500 7.500 0 0112 0',
  key: 'M14.5 13a4.5 4.5 0 10-4.2-2.9L4 16.400V20h3.500v-2.300h2.300v-2.300h1.900l1-1',
  shield: 'M12 3.500l7 2.500v5.500c0 4.300-2.900 7.400-7 9-4.100-1.600-7-4.700-7-9V6l7-2.500zM9 12l2.200 2.200L15.200 10',
  share: 'M12 15V4M8 7.500L12 3.500l4 4M6 11.500H5.500A1.500 1.500 0 004 13v5.500A1.500 1.500 0 005.500 20h13a1.500 1.500 0 001.500-1.500V13a1.500 1.500 0 00-1.500-1.500H18',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  info: 'M12 11v5.5M12 7.6v.1M12 3.500a8.500 8.500 0 100 17 8.500 8.500 0 000-17z',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, title }: { name: IconName; size?: number; title?: string }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
