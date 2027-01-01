import styled from 'styled-components';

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