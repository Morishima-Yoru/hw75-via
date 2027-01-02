import type {ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import type {ResourceView} from 'src/utils/resource-view';
import {AccentSelect} from '../inputs/accent-select';
import TextInput from '../inputs/text-input';
import {ControlRow, Detail, Label, SubmenuRow} from './grid';
import {ErrorMessage} from './dynamic-ui';

export const FieldRow = styled(ControlRow)`
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 12px;
  padding: 8px 4px;
  font-size: 16px;
  line-height: 1.35;
  min-height: 52px;

  @container (max-width: 420px) {
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
    padding: 10px 4px;
  }
`;

export const FieldLabel = styled(Label)`
  font-size: 16px;
  line-height: 1.3;
`;

export const FieldDetail = styled(Detail)`
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 10px;
  min-width: 0;
  max-width: 100%;
  margin-left: auto;

  @container (max-width: 420px) {
    justify-content: flex-start;
    margin-left: 0;
  }
`;

export function Field(props: {label: string; children: ReactNode}) {
  return (
    <FieldRow>
      <FieldLabel>{props.label}</FieldLabel>
      <FieldDetail>{props.children}</FieldDetail>
    </FieldRow>
  );
}

type NumericSelectProps<T extends number> = {
  disabled?: boolean;
  options: readonly {value: T; label: string}[];
  value: T | undefined;
  onChange: (value: T) => void;
};

export function NumericSelect<T extends number>({
  disabled = false,
  options,
  value,
  onChange,
}: NumericSelectProps<T>) {
  return (
    <AccentSelect
      isDisabled={disabled}
      options={options}
      value={options.find((option) => option.value === value) ?? null}
      onChange={(option: any) => {
        if (option) onChange(Number(option.value) as T);
      }}
    />
  );
}

export const GroupHeading = styled.div`
  margin: 20px 4px 2px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  opacity: 0.65;

  &:first-child {
    margin-top: 2px;
  }
`;

export const HintText = styled.p`
  margin: 6px 4px 14px;
  font-size: 13px;
  line-height: 1.45;
  opacity: 0.7;
`;

export function DynamicResourcePhase({
  heading,
  loadingLabel,
  view,
  unavailable,
}: {
  heading: string;
  loadingLabel: string;
  view: ResourceView<unknown>;
  unavailable?: ReactNode;
}) {
  const {t} = useTranslation();
  return (
    <>
      <GroupHeading>{t(heading)}</GroupHeading>
      {view.phase === 'loading' && <HintText>{t(loadingLabel)}</HintText>}
      {view.phase === 'failed' && (
        <ErrorMessage role="alert">{t(view.error)}</ErrorMessage>
      )}
      {view.phase === 'unavailable' && unavailable}
    </>
  );
}

export const ValueText = styled.span`
  font-size: 14px;
  opacity: 0.8;
  word-break: break-word;

  a {
    color: var(--color_accent);
  }
`;

export const SourceDetail = styled(FieldDetail)`
  flex: 1 1 0;
  flex-wrap: nowrap;
  min-width: 0;

  button {
    flex: none;
    white-space: nowrap;
  }

  @container (max-width: 420px) {
    flex: 0 0 auto;
  }
`;

export const FileName = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  opacity: 0.8;
`;

type RowExtraProps = {
  $dragging?: boolean;
  $dropEdge?: 'before' | 'after';
  $muted?: boolean;
};

export const ItemRow = styled(SubmenuRow)<RowExtraProps>`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  margin-bottom: 0;
  padding: 7px 8px;
  font-size: 14px;
  line-height: 1.25;
  text-transform: none;
  border: 1px solid transparent;
  border-radius: 8px;
  cursor: grab;
  user-select: none;
  background: ${({$selected, $muted}) =>
    !$selected
      ? 'transparent'
      : $muted
        ? 'var(--bg_icon-highlighted)'
        : 'var(--color_accent)'};
  color: ${({$selected, $muted}) =>
    !$selected
      ? 'var(--color_label-highlighted)'
      : $muted
        ? 'var(--color_icon-highlighted)'
        : 'var(--color_inside-accent)'};
  opacity: ${({$dragging, $muted, $selected}) =>
    $dragging ? 0.45 : $muted && !$selected ? 0.78 : 1};
  ${({$dropEdge}) =>
    $dropEdge === 'before' &&
    'box-shadow: inset 0 3px 0 var(--color_accent);'}
  ${({$dropEdge}) =>
    $dropEdge === 'after' &&
    'box-shadow: inset 0 -3px 0 var(--color_accent);'}
`;

export const Grip = styled.span`
  flex: none;
  opacity: 0.65;
  font-size: 13px;
  line-height: 1;
  letter-spacing: -0.15em;
`;

export const ItemGlyph = styled.span`
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 18px;
  font-size: 15px;
  line-height: 1;

  && svg {
    width: 14px;
    height: 14px;
    vertical-align: middle;
  }
`;

export const ItemName = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

export const NameInput = styled(TextInput)`
  width: 170px;
  margin-bottom: 0;
  padding: 2px 4px;
  font-size: 16px;
  line-height: 1.4;
  filter: none;

  &:disabled {
    opacity: 0.5;
  }
`;
