import {FontAwesomeIcon} from '@fortawesome/react-fontawesome';
import {
  faChevronLeft,
  faChevronRight,
} from '@fortawesome/free-solid-svg-icons';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {useTranslation} from 'react-i18next';
import styled, {css, keyframes} from 'styled-components';
import type {DynamicStatus} from 'src/utils/dynamic-connection';
import {createSplitController} from 'src/utils/dynamic-layout-controller';
import {
  DYNAMIC_DEFAULT_SPLIT_RATIO,
  DYNAMIC_MAX_CONTROLS_WIDTH,
} from 'src/utils/dynamic-layout-prefs';
import {
  dynamicSection,
  dynamicVisibleSections,
  type DynamicTab,
} from 'src/utils/dynamic-sections';
import {AccentButton, PrimaryAccentButton} from '../inputs/accent-button';
import {MenuCell} from './grid';

const COMPACT_MENU_QUERY = '(max-width: 980px)';

const contentIn = keyframes`
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
`;

const thinScrollbar = `
  scrollbar-width: thin;
  scrollbar-color: color-mix(in srgb, var(--color_label) 55%, transparent) transparent;

  &::-webkit-scrollbar {
    width: 10px;
    height: 10px;
  }

  &::-webkit-scrollbar-track {
    background: transparent;
  }

  &::-webkit-scrollbar-thumb {
    background: color-mix(in srgb, var(--color_label) 45%, transparent);
    border: 3px solid transparent;
    border-radius: 999px;
    background-clip: padding-box;
  }

  &::-webkit-scrollbar-thumb:hover {
    background: color-mix(in srgb, var(--color_label) 70%, transparent);
    border: 3px solid transparent;
    background-clip: padding-box;
  }

  &::-webkit-scrollbar-button,
  &::-webkit-scrollbar-corner {
    display: none;
    background: transparent;
  }
`;

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() =>
    typeof window === 'undefined' ? false : window.matchMedia(query).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

const Layout = styled.div`
  display: flex;
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
`;

const SideMenu = styled(MenuCell)`
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-right: 0;
`;

const MenuList = styled.nav<{$collapsed: boolean}>`
  flex: none;
  width: ${({$collapsed}) => ($collapsed ? '50px' : '156px')};
  padding: ${({$collapsed}) =>
    $collapsed ? '14px 10px 24px' : '14px 8px 24px 10px'};
  box-sizing: border-box;
  transition: width 160ms ease;
`;

const MenuItem = styled.button<{$selected: boolean; $collapsed: boolean}>`
  display: flex;
  align-items: center;
  justify-content: ${({$collapsed}) =>
    $collapsed ? 'center' : 'flex-start'};
  gap: ${({$collapsed}) => ($collapsed ? '0' : '10px')};
  width: 100%;
  padding: ${({$collapsed}) => ($collapsed ? '9px 0' : '9px 10px')};
  margin-bottom: 6px;
  border: none;
  border-radius: 10px;
  background: ${({$selected}) =>
    $selected ? 'var(--color_accent)' : 'transparent'};
  color: ${({$selected}) =>
    $selected ? 'var(--color_inside-accent)' : 'var(--color_label)'};
  font-family: inherit;
  font-size: 14px;
  font-weight: 500;
  letter-spacing: 0.04em;
  line-height: 1.2;
  text-align: left;
  text-transform: uppercase;
  cursor: pointer;
  transition:
    background 120ms ease,
    color 120ms ease,
    opacity 120ms ease,
    gap 160ms ease;

  &:hover {
    color: ${({$selected}) =>
      $selected
        ? 'var(--color_inside-accent)'
        : 'var(--color_label-highlighted)'};
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  &:disabled:hover {
    color: ${({$selected}) =>
      $selected ? 'var(--color_inside-accent)' : 'var(--color_label)'};
  }
`;

const CollapseButton = styled.button`
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 32px;
  margin-top: auto;
  margin-bottom: 12px;
  padding: 0;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--color_label);
  font-size: 13px;
  cursor: pointer;

  &:hover {
    color: var(--color_label-highlighted);
  }
`;

const MenuIcon = styled.span`
  display: inline-flex;
  width: 20px;
  justify-content: center;
  font-size: 14px;
`;

const MenuLabel = styled.span<{$collapsed: boolean}>`
  max-width: ${({$collapsed}) => ($collapsed ? '0' : '120px')};
  overflow: hidden;
  white-space: nowrap;
  opacity: ${({$collapsed}) => ($collapsed ? 0 : 1)};
  transition:
    opacity 120ms ease,
    max-width 160ms ease;
`;

const SplitArea = styled.div`
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;

  @media (max-width: 720px) {
    flex-direction: column;
  }
`;

const ControlsPane = styled.div`
  display: flex;
  flex-direction: column;
  flex: none;
  min-width: 0;
  min-height: 0;
  max-width: ${DYNAMIC_MAX_CONTROLS_WIDTH}px;
  container-type: inline-size;
  border-top: 1px solid var(--border_color_cell);
  background: var(--bg_control);

  @media (max-width: 720px) {
    width: 100% !important;
    flex: 1 1 auto;
    border-bottom: 1px solid var(--border_color_cell);
    order: 2;
  }
`;

const Divider = styled.div<{$dragging: boolean}>`
  position: relative;
  flex: none;
  width: 7px;
  border-top: 1px solid var(--border_color_cell);
  cursor: col-resize;
  touch-action: none;
  outline: none;

  &::before {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 3px;
    width: 1px;
    background: ${({$dragging}) =>
      $dragging ? 'var(--color_accent)' : 'var(--border_color_cell)'};
    transition:
      background 120ms ease,
      width 120ms ease,
      left 120ms ease;
  }

  &:hover::before,
  &:focus-visible::before {
    left: 2px;
    width: 3px;
    background: var(--color_accent);
  }

  @media (max-width: 720px) {
    display: none;
  }
`;

const StagePane = styled.div`
  position: relative;
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border-top: 1px solid var(--border_color_cell);
  background: var(--bg_menu);

  &::before {
    content: '';
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(var(--border_color_cell) 1px, transparent 1px),
      linear-gradient(90deg, var(--border_color_cell) 1px, transparent 1px);
    background-size: 28px 28px;
    background-position: center;
    opacity: 0.3;
    pointer-events: none;
  }

  @media (max-width: 720px) {
    flex: none;
    width: 100%;
    height: clamp(240px, 44vh, 420px);
    border-bottom: 1px solid var(--border_color_cell);
    order: 1;
  }
`;

const Head = styled.div`
  flex: none;
  padding: 16px 18px 12px;
  border-bottom: 1px solid var(--border_color_cell);
`;

const TitleRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

const Title = styled.h2`
  margin: 0;
  font-size: 22px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--color_label-highlighted);
`;

const compactButton = css`
  height: 32px;
  min-width: 0;
  padding: 0 12px;
  font-size: 13px;
  line-height: 32px;
`;

const HeadButton = styled(AccentButton)`
  ${compactButton}
`;

const HeadPrimaryButton = styled(PrimaryAccentButton)`
  ${compactButton}
`;

const StatusRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  font-size: 13px;
  color: var(--color_label);
  opacity: 0.85;
`;

const StatusDot = styled.span<{$on: boolean}>`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
  background: ${({$on}) =>
    $on ? 'var(--color_accent)' : 'var(--border_color_icon)'};
  transition: background 160ms ease;
`;

const StatusError = styled.p`
  margin: 6px 0 0;
  color: var(--color_error, #d15e5e);
  font-size: 13px;
  line-height: 1.4;
  animation: ${contentIn} 160ms ease both;
`;

const ContentScroll = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 16px 16px;
  animation: ${contentIn} 160ms ease both;
  ${thinScrollbar}
`;

const Blurb = styled.p`
  margin: 12px 4px 10px;
  font-size: 13.5px;
  line-height: 1.45;
  opacity: 0.75;
`;

const EmptyState = styled.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 32px 24px;
  text-align: center;
  animation: ${contentIn} 160ms ease both;
`;

const EmptyTitle = styled.div`
  font-size: 18px;
  font-weight: 600;
`;

const EmptyText = styled.p`
  margin: 0;
  max-width: 280px;
  font-size: 14px;
  line-height: 1.5;
  opacity: 0.7;
`;

type Props = {
  sections: readonly DynamicTab[];
  activeSection: DynamicTab;
  status: DynamicStatus;
  onSelectSection: (section: DynamicTab) => void;
  onConnect: () => void;
  onDisconnect: () => void;
  controls: ReactNode;
  diagram: ReactNode;
};

export function DynamicLayout({
  sections,
  activeSection,
  status,
  onSelectSection,
  onConnect,
  onDisconnect,
  controls,
  diagram,
}: Props) {
  const {t} = useTranslation();
  const {
    connected,
    status: statusDescriptor,
    headAction,
    emptyState,
    error,
  } = status;
  const [controller] = useState(() => createSplitController());
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
  );
  const controlsWidth = snapshot.width;
  const dragging = snapshot.dragging;
  const compactViewport = useMediaQuery(COMPACT_MENU_QUERY);
  const [userCollapsed, setUserCollapsed] = useState<boolean | null>(null);
  const collapsed = userCollapsed ?? compactViewport;
  const splitRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const area = splitRef.current;
    if (!area) return;
    const updateWidth = () => {
      controller.setContainerWidth(area.getBoundingClientRect().width);
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(area);
    return () => observer.disconnect();
  }, [controller]);

  const visibleSections = dynamicVisibleSections(sections);
  const active =
    visibleSections.find((item) => item.key === activeSection) ??
    visibleSections[0] ??
    dynamicSection('device');

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const area = splitRef.current;
    if (!area) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = area.getBoundingClientRect();
    controller.beginDrag({left: rect.left, width: rect.width});
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    controller.dragTo(event.clientX);
  }

  function handlePointerEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (!controller.endDrag()) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleDividerKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (controller.keyDown(event.key, {shiftKey: event.shiftKey})) {
      event.preventDefault();
    }
  }

  return (
    <Layout>
      <SideMenu>
        <MenuList
          role="tablist"
          aria-label={t('Dynamic sections')}
          $collapsed={collapsed}
        >
          {visibleSections.map((item) => (
            <MenuItem
              key={item.key}
              type="button"
              role="tab"
              aria-label={t(item.label)}
              aria-selected={item.key === active.key}
              title={collapsed ? t(item.label) : undefined}
              $selected={item.key === active.key}
              $collapsed={collapsed}
              disabled={!connected}
              onClick={() => onSelectSection(item.key)}
            >
              <MenuIcon aria-hidden="true">
                <FontAwesomeIcon icon={item.icon} />
              </MenuIcon>
              <MenuLabel $collapsed={collapsed}>{t(item.label)}</MenuLabel>
            </MenuItem>
          ))}
        </MenuList>
        <CollapseButton
          type="button"
          aria-label={collapsed ? t('Expand tabs') : t('Collapse tabs')}
          aria-expanded={!collapsed}
          title={collapsed ? t('Expand tabs') : t('Collapse tabs')}
          onClick={() => setUserCollapsed(!collapsed)}
        >
          <FontAwesomeIcon
            icon={collapsed ? faChevronRight : faChevronLeft}
          />
        </CollapseButton>
      </SideMenu>
      <SplitArea ref={splitRef}>
        <ControlsPane
          style={{
            width:
              controlsWidth === null
                ? `${DYNAMIC_DEFAULT_SPLIT_RATIO * 100}%`
                : `${controlsWidth}px`,
          }}
        >
          <Head>
            <TitleRow>
              <Title>{t(active.label)}</Title>
              {headAction && (
                <HeadButton type="button" onClick={onDisconnect}>
                  {t(headAction.label)}
                </HeadButton>
              )}
            </TitleRow>
            <StatusRow>
              <StatusDot $on={connected} />
              {statusDescriptor.kind === 'connected'
                ? `${t(statusDescriptor.message)} · ${statusDescriptor.productName}`
                : t(statusDescriptor.message)}
            </StatusRow>
            {error && <StatusError role="alert">{t(error)}</StatusError>}
          </Head>
          {connected ? (
            <ContentScroll key={active.key} data-dynamic-controls-scroll="true">
              <Blurb>{t(active.blurb)}</Blurb>
              {controls}
            </ContentScroll>
          ) : (
            emptyState && (
              <EmptyState key={emptyState.variant}>
                <EmptyTitle>{t(emptyState.title)}</EmptyTitle>
                <EmptyText>{t(emptyState.body)}</EmptyText>
                {emptyState.canConnect && (
                  <HeadPrimaryButton type="button" onClick={onConnect}>
                    {t('Connect')}
                  </HeadPrimaryButton>
                )}
              </EmptyState>
            )
          )}
        </ControlsPane>
        <Divider
          role="separator"
          aria-orientation="vertical"
          aria-label={t('Resize settings panel')}
          aria-valuemin={snapshot.aria.min}
          aria-valuemax={snapshot.aria.max}
          aria-valuenow={snapshot.aria.now}
          title={t('Drag to resize · double-click to reset')}
          tabIndex={0}
          $dragging={dragging}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onDoubleClick={controller.reset}
          onKeyDown={handleDividerKeyDown}
        />
        <StagePane>{controlsWidth === null ? null : diagram}</StagePane>
      </SplitArea>
    </Layout>
  );
}
