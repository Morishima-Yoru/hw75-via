import styled from 'styled-components';

export const DynamicContent = styled.main`
  display: grid;
  gap: 20px;
  max-width: 960px;
  margin: auto;
  padding: clamp(20px, 5vh, 48px) 24px 64px;
  color: var(--color_label-highlighted);
  accent-color: var(--color_accent);
  overflow-wrap: anywhere;
  line-height: 1.45;

  h1,
  h2,
  p {
    margin: 0;
  }
  h1 {
    font-size: clamp(24px, 4vw, 32px);
  }
  h2 {
    font-size: 19px;
  }
`;

export const Header = styled.header`
  display: flex;
  gap: 16px;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
`;

export const HeaderText = styled.div`
  display: grid;
  gap: 6px;
  min-width: 0;
`;

export const Status = styled.p`
  font-size: 14px;
  opacity: 0.85;
`;

export const Actions = styled.div`
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
`;

export const Tabs = styled.div`
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  border-bottom: 1px solid var(--border_color_cell);
  padding-bottom: 10px;
`;

export const TabButton = styled.button<{$active: boolean}>`
  min-width: 88px;
  height: 36px;
  padding: 0 15px;
  border-radius: 5px;
  border: 1px solid
    ${({$active}) => ($active ? 'var(--color_accent)' : 'var(--border_color_cell)')};
  background: ${({$active}) =>
    $active ? 'var(--color_accent)' : 'var(--bg_control)'};
  color: ${({$active}) =>
    $active ? 'var(--color_inside-accent)' : 'var(--color_label-highlighted)'};
  cursor: pointer;
  font-size: 15px;

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  &:focus-visible {
    outline: 2px solid var(--color_accent);
    outline-offset: 2px;
  }
`;

export const Panel = styled.section`
  display: grid;
  gap: 14px;
  padding: 18px 20px;
  border: 1px solid var(--border_color_cell);
  border-radius: 8px;
  background: var(--bg_control);
  min-width: 0;
`;

export const PanelHeading = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
`;

export const Field = styled.label`
  display: grid;
  grid-template-columns: 136px minmax(0, 1fr);
  gap: 12px;
  align-items: center;
  font-size: 15px;
  min-width: 0;

  @media (max-width: 620px) {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
`;

export const FieldBody = styled.div`
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
  min-width: 0;
  font-size: 14px;
  font-variant-numeric: tabular-nums;

  output {
    min-width: 4ch;
    text-align: right;
  }
`;

export const ControlRow = styled.div`
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
`;

export const Segmented = styled.div`
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
`;

export const KnobIconGlyph = styled.span<{$size?: number}>`
  display: inline-block;
  font-family: 'HW75 Icons';
  font-size: ${({$size}) => $size ?? 18}px;
  line-height: 1;
  font-style: normal;
  font-weight: normal;
`;

export const SmallButton = styled.button<{$active?: boolean}>`
  min-width: 34px;
  height: 32px;
  padding: 0 11px;
  border-radius: 5px;
  border: 1px solid
    ${({$active}) =>
      $active === true ? 'var(--color_accent)' : 'var(--border_color_cell)'};
  background: ${({$active}) =>
    $active === true ? 'var(--color_accent)' : 'var(--bg_outside-accent)'};
  color: ${({$active}) =>
    $active === true
      ? 'var(--color_inside-accent)'
      : 'var(--color_label-highlighted)'};
  cursor: pointer;
  font-size: 14px;

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  &:focus-visible {
    outline: 2px solid var(--color_accent);
    outline-offset: 2px;
  }
`;

export const Range = styled.input.attrs({type: 'range'})`
  flex: 1;
  min-width: 120px;
  cursor: pointer;

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
`;

export const Select = styled.select`
  height: 34px;
  min-width: 160px;
  padding: 0 10px;
  border-radius: 5px;
  border: 1px solid var(--border_color_cell);
  background: var(--bg_outside-accent);
  color: var(--color_label-highlighted);
  font-size: 14px;

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
`;

export const Checkbox = styled.input.attrs({type: 'checkbox'})`
  width: 18px;
  height: 18px;
  accent-color: var(--color_accent);
  cursor: pointer;
`;

export const Hint = styled.p`
  font-size: 14px;
  opacity: 0.78;
`;

export const Notice = styled.p`
  padding: 10px 12px;
  border: 1px solid var(--border_color_cell);
  border-radius: 6px;
  background: var(--bg_outside-accent);
  font-size: 14px;
`;

export const ErrorMessage = styled.p`
  color: var(--color_error, #d15e5e);
  font-size: 15px;
`;

export const StatusMessage = styled.p`
  font-size: 14px;
  opacity: 0.85;
`;

export const Divider = styled.hr`
  width: 100%;
  border: none;
  border-top: 1px solid var(--border_color_cell);
  margin: 4px 0;
`;

export const MetricGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 12px;
`;

export const Metric = styled.div`
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--border_color_cell);
  border-radius: 6px;
  background: var(--bg_outside-accent);
`;

export const MetricLabel = styled.span`
  font-size: 12px;
  opacity: 0.75;
`;

export const MetricValue = styled.span`
  font-size: 18px;
  font-variant-numeric: tabular-nums;
`;

export const ChartContainer = styled.div`
  position: relative;
  width: 100%;
  min-height: 180px;
`;

export const Chart = styled.canvas`
  display: block;
  width: 100%;
  height: 180px;
  border: 1px solid var(--border_color_cell);
  border-radius: 6px;
  background: var(--bg_outside-accent);
`;
