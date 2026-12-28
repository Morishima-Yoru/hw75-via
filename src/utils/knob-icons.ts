import {KNOB_ICON_MAX, KNOB_ICON_MIN} from './zmkx-protocol';

export type KnobIcon = {
  codepoint: number;
  label: string;
};

// Firmware ICON_KEYBIND fallback for prefs without an icon field.
export const DEFAULT_KNOB_ICON = 0xf11c;

const ICON_LABELS = [
  'Add', 'Archive', 'Arrow Down', 'Arrow Left Down',
  'Arrow Left Up', 'Arrow Left', 'Arrow Right Down', 'Arrow Right Up',
  'Arrow Right', 'Arrow Up', 'Attachment', 'Backspace',
  'Ban', 'Bar Chart Alt', 'Bar Chart', 'Board',
  'Bold', 'Book', 'Bookmark', 'Calendar',
  'Call', 'Camera', 'Caret Down', 'Caret Left',
  'Caret Right', 'Caret Up', 'Check', 'Chevron Double Down',
  'Chevron Double Left', 'Chevron Double Right', 'Chevron Double Up', 'Chevron Down',
  'Chevron Left', 'Chevron Right', 'Chevron Up', 'Circle Add',
  'Circle Arrow Down', 'Circle Arrow Left', 'Circle Arrow Right', 'Circle Arrow Up',
  'Circle Check', 'Circle Error', 'Circle Help', 'Circle Information',
  'Circle Remove', 'Circle Warning', 'Circle', 'Clipboard Check',
  'Clipboard List', 'Clipboard', 'Clock', 'Close',
  'Cloud Download', 'Cloud Upload', 'Cloud', 'Cloudy',
  'Comment', 'Compass', 'Computer', 'Copy',
  'Credit Card', 'Database', 'Delete Alt', 'Delete',
  'Document Add', 'Document Check', 'Document Download', 'Document Empty',
  'Document Remove', 'Document', 'Download', 'Drag',
  'Drop', 'Edit Alt', 'Edit', 'Email',
  'Enter', 'Expand', 'Export', 'External Link',
  'Eye Off', 'Eye', 'Favorite', 'Filter 1',
  'Filter 1', 'Filter', 'Flag', 'Fog',
  'Folder Add', 'Folder Check', 'Folder Download', 'Folder Remove',
  'Folder', 'Grid', 'Heart', 'Home',
  'Image', 'Inbox', 'Italic', 'Laptop',
  'Layers', 'Layout', 'Link Alt', 'Link',
  'List', 'Location', 'Lock', 'Log In',
  'Log Out', 'Map', 'Megaphone', 'Menu',
  'Message Alt', 'Message', 'Minimize', 'Mobile',
  'Moon', 'Next', 'Notification Off', 'Notification',
  'Options Horizontal', 'Options Vertical', 'Pause', 'Pen',
  'Percentage', 'Pin', 'Play', 'Previous',
  'Print', 'Rain', 'Refresh', 'Remove',
  'Reorder Alt', 'Drag', 'Repeat', 'Save',
  'Search', 'Select', 'Send', 'Settings',
  'Share', 'Shopping Cart Add', 'Shopping Cart', 'Shuffle',
  'Snow', 'Snowflake', 'Sort', 'Speakers',
  'Stop', 'Storm', 'Strikethrough', 'Sun',
  'Sunrise 1', 'Sunrise', 'Sunset', 'Switch',
  'Table', 'Tablet', 'Tag', 'Temperature',
  'Text', 'Three Rows', 'Two Columns', 'Two Rows',
  'Underline', 'Undo', 'Unlock', 'User Add',
  'User Check', 'User Remove', 'User', 'Users',
  'Volume Off', 'Volume Up', 'Warning', 'Webcam',
  'Wind', 'Window', 'Zoom In', 'Zoom Out',
] as const;

export const KNOB_ICONS: readonly KnobIcon[] = ICON_LABELS.map(
  (label, index) => ({
    codepoint: KNOB_ICON_MIN + index,
    label,
  }),
);

export function isKnobIcon(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= KNOB_ICON_MIN &&
    value <= KNOB_ICON_MAX
  );
}

export function knobIconLabel(codepoint: number) {
  return isKnobIcon(codepoint)
    ? KNOB_ICONS[codepoint - KNOB_ICON_MIN].label
    : undefined;
}

export function knobIconGlyph(codepoint?: number) {
  return String.fromCodePoint(
    isKnobIcon(codepoint) ? codepoint : DEFAULT_KNOB_ICON,
  );
}
