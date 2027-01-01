import type {ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import type {ResourceView} from 'src/utils/resource-view';
import {ErrorMessage, Panel, StatusMessage} from './dynamic-ui';

type Props = {
  title: string;
  loadingLabel: string;
  view: ResourceView<unknown>;
  unavailable?: ReactNode;
};

export function ResourcePhasePanel({
  title,
  loadingLabel,
  view,
  unavailable,
}: Props) {
  const {t} = useTranslation();
  return (
    <Panel>
      <h2>{t(title)}</h2>
      {view.phase === 'loading' && (
        <StatusMessage role="status">{t(loadingLabel)}</StatusMessage>
      )}
      {view.phase === 'failed' && (
        <ErrorMessage role="alert">{t(view.error)}</ErrorMessage>
      )}
      {view.phase === 'unavailable' && unavailable}
    </Panel>
  );
}
