// 線画のアイコン (色は文字色に合わせる)
import type { ReactNode } from 'react';

type P = { size?: number };

const svg = (size: number, children: ReactNode, strokeWidth = 2) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const IconHome = ({ size = 20 }: P) => svg(size, <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />);
export const IconList = ({ size = 20 }: P) => svg(size, <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />);
export const IconInbox = ({ size = 20 }: P) =>
  svg(size, <><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z" /></>);
export const IconSwap = ({ size = 20 }: P) =>
  svg(size, <><path d="M17 1l4 4-4 4" /><path d="M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4" /><path d="M21 13v2a4 4 0 0 1-4 4H3" /></>);
export const IconChart = ({ size = 20 }: P) => svg(size, <path d="M12 20V10M18 20V4M6 20v-4" />);
export const IconGear = ({ size = 20 }: P) =>
  svg(size, <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" /></>);
export const IconPlus = ({ size = 20 }: P) => svg(size, <path d="M12 5v14M5 12h14" />, 2.5);
export const IconAlert = ({ size = 20 }: P) => svg(size, <><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></>);
export const IconLogout = ({ size = 20 }: P) =>
  svg(size, <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="M16 17l5-5-5-5M21 12H9" /></>);
export const IconCopy = ({ size = 20 }: P) =>
  svg(size, <><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>);
export const IconScale = ({ size = 20 }: P) =>
  svg(size, <><path d="M12 3v18M5 21h14M7 7l-4 8a4 4 0 0 0 8 0zM17 7l-4 8a4 4 0 0 0 8 0zM5 7h14" /></>);
export const IconApps = ({ size = 20 }: P) =>
  svg(size, <><path d="M15 3h6v6M10 14L21 3" /><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></>);
export const IconPin = ({ size = 20 }: P) =>
  svg(size, <><path d="M12 22s7-6.1 7-12a7 7 0 1 0-14 0c0 5.9 7 12 7 12z" /><circle cx="12" cy="10" r="2.5" /></>);
export const IconClock = ({ size = 20 }: P) => svg(size, <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>);
export const IconCalendar = ({ size = 20 }: P) =>
  svg(size, <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>);
export const IconLink = ({ size = 20 }: P) =>
  svg(size, <><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" /><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" /></>);
export const IconLock = ({ size = 20 }: P) =>
  svg(size, <><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>);
export const IconParty = ({ size = 20 }: P) =>
  svg(size, <><path d="M4 20l5-14 9 9z" /><path d="M14 4l1 2M19 5l-2 2M20 10l-2-.5" /></>);
export const IconBack = ({ size = 24 }: P) => svg(size, <path d="M19 12H5M12 19l-7-7 7-7" />);
export const IconMore = ({ size = 24 }: P) =>
  svg(size, <><circle cx="12" cy="5" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="12" cy="19" r="1" /></>, 2.5);
export const IconShare = ({ size = 20 }: P) =>
  svg(size, <><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" /></>);
export const IconEdit = ({ size = 20 }: P) => svg(size, <path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" />);
export const IconEye = ({ size = 20 }: P) =>
  svg(size, <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>);
export const IconTrash = ({ size = 20 }: P) => svg(size, <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />);
export const IconUp = ({ size = 20 }: P) => svg(size, <path d="M6 15l6-6 6 6" />);
export const IconDown = ({ size = 20 }: P) => svg(size, <path d="M6 9l6 6 6-6" />);
export const IconClose = ({ size = 20 }: P) => svg(size, <path d="M6 6l12 12M18 6L6 18" />);
export const IconCheck = ({ size = 18 }: P) => svg(size, <path d="M5 12l5 5L20 7" />, 2.5);
export const IconRefresh = ({ size = 20 }: P) => svg(size, <><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" /></>);
export const IconKey = ({ size = 20 }: P) =>
  svg(size, <><circle cx="8" cy="15" r="4" /><path d="M10.8 12.2L20 3M16 7l3 3M14 9l2 2" /></>);
// 部品の種類
export const IconHeading = ({ size = 20 }: P) => svg(size, <path d="M6 4v16M18 4v16M6 12h12" />);
export const IconText = ({ size = 20 }: P) => svg(size, <path d="M4 6h16M4 10h16M4 14h10M4 18h12" />);
export const IconTeams = ({ size = 20 }: P) =>
  svg(size, <><circle cx="9" cy="8" r="3" /><path d="M3 20a6 6 0 0 1 12 0" /><circle cx="17" cy="9" r="2.5" /><path d="M16 14.5a5 5 0 0 1 5 5" /></>);
export const IconTimeline = ({ size = 20 }: P) =>
  svg(size, <><circle cx="6" cy="6" r="2" /><circle cx="6" cy="18" r="2" /><path d="M6 8v8M11 6h9M11 18h9M11 12h6" /></>);
export const IconChecklist = ({ size = 20 }: P) => svg(size, <path d="M3 6l2 2 3-3M3 13l2 2 3-3M11 7h10M11 14h10M11 20h6" />);
export const IconButtonBlock = ({ size = 20 }: P) =>
  svg(size, <><rect x="3" y="8" width="18" height="8" rx="4" /><path d="M9 12h6" /></>);
export const IconTicket = ({ size = 20 }: P) =>
  svg(size, <><path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z" /><path d="M14 6v12" strokeDasharray="2 2" /></>);
export const IconDivider = ({ size = 20 }: P) => svg(size, <path d="M3 12h18M7 7h10M7 17h10" />);
export const IconImage = ({ size = 20 }: P) =>
  svg(size, <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-9 9" /></>);
export const IconPalette = ({ size = 20 }: P) =>
  svg(size, <><path d="M12 3a9 9 0 1 0 0 18c1 0 1.5-.7 1.5-1.5S13 18 13 17s.7-1.5 1.5-1.5H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z" /><circle cx="7.5" cy="11" r="1" /><circle cx="10" cy="7" r="1" /><circle cx="15" cy="7" r="1" /></>);
export const IconInfo = ({ size = 20 }: P) => svg(size, <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5h.01" /></>);
export const IconSparkle = ({ size = 20 }: P) =>
  svg(size, <><path d="M12 3l1.8 4.9L19 9.7l-5.2 1.9L12 16.5l-1.8-4.9L5 9.7l5.2-1.8z" /><path d="M19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z" /></>);
