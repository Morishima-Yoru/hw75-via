import {DynamicFailure} from './dynamic-failure';
import {
  SCREEN_LIMITS,
  VU_STYLE_MAX_BYTES,
  isIntegerInRange,
  isScreenPageOrder,
  parseScreenPages,
} from './zmkx-schema';
import {
  SCREEN_LANGUAGES,
  SCREEN_PAGES,
  type ScreenConfig,
  type ScreenConfigUpdate,
  type ScreenPage,
} from './zmkx-types';
import {
  appendBytesField,
  appendUintField,
  assertEnum,
  enumField,
  getRequest,
  replyPayload,
  request,
  uintField,
  uintListField,
  type WireField,
} from './zmkx-wire';

function getScreenConfigRequest() {
  return getRequest(13);
}

function decodeScreenPages(
  order: number[] | undefined,
  disabled: number[] | undefined,
): {pageOrder: ScreenPage[]; pageDisabled: ScreenPage[]} {
  let pageOrder: ScreenPage[];
  if (order === undefined) {
    pageOrder = [...SCREEN_PAGES];
  } else if (isScreenPageOrder(order)) {
    pageOrder = order;
  } else {
    throw new DynamicFailure('invalidReply');
  }

  let pageDisabled: ScreenPage[] = [];
  if (disabled !== undefined) {
    const parsed = parseScreenPages(disabled);
    if (!parsed || parsed.length >= SCREEN_PAGES.length) {
      throw new DynamicFailure('invalidReply');
    }
    pageDisabled = parsed;
  }

  return {pageOrder, pageDisabled};
}

function readScreenConfig(fields: WireField[]): ScreenConfig {
  const longPressMs = uintField(fields, 1, true)!;
  const heatHalfLifeMs = uintField(fields, 2, true)!;
  const wpmWindowS = uintField(fields, 3, true)!;
  const page = enumField(fields, 4, SCREEN_PAGES, true)!;
  if (!isIntegerInRange(longPressMs, SCREEN_LIMITS.longPressMs)) {
    throw new DynamicFailure('invalidReply');
  }
  if (!isIntegerInRange(heatHalfLifeMs, SCREEN_LIMITS.heatHalfLifeMs)) {
    throw new DynamicFailure('invalidReply');
  }
  if (!isIntegerInRange(wpmWindowS, SCREEN_LIMITS.wpmWindowS)) {
    throw new DynamicFailure('invalidReply');
  }
  const vuStyleId = uintField(fields, 5, false);
  const language = enumField(fields, 6, SCREEN_LANGUAGES, false);
  const {pageOrder, pageDisabled} = decodeScreenPages(
    uintListField(fields, 7),
    uintListField(fields, 8),
  );
  if (pageDisabled.includes(page)) {
    throw new DynamicFailure('invalidReply');
  }
  return {
    longPressMs,
    heatHalfLifeMs,
    wpmWindowS,
    page,
    ...(vuStyleId !== undefined ? {vuStyleId} : {}),
    ...(language !== undefined ? {language} : {}),
    pageOrder,
    pageDisabled,
  };
}

function readScreenConfigReply(body: Uint8Array): ScreenConfig {
  return readScreenConfig(replyPayload(body, 13, 11));
}

function readScreenSetConfigReply(body: Uint8Array): ScreenConfig {
  return readScreenConfig(replyPayload(body, 14, 11));
}

function setVuStyleRequest(id: number, program: Uint8Array) {
  if (!Number.isInteger(id) || id < 0 || id > 0xffffffff) {
    throw new Error('Invalid VU style ID.');
  }
  if (
    !(program instanceof Uint8Array) ||
    !program.length ||
    program.length > VU_STYLE_MAX_BYTES
  ) {
    throw new Error('Invalid VU style program.');
  }
  const payload: number[] = [];
  appendUintField(payload, 1, id);
  appendBytesField(payload, 2, program);
  return request(15, 11, new Uint8Array(payload));
}

function readVuStyleReply(body: Uint8Array, id: number) {
  const style = replyPayload(body, 15, 12);
  if (uintField(style, 1, true) !== id) {
    throw new Error('The VU style ID did not match.');
  }
  return id;
}

function encodeScreenPages(update: ScreenConfigUpdate) {
  let pageOrder: ScreenPage[] | undefined;
  let pageDisabled: ScreenPage[] | undefined;
  if (update.pageOrder !== undefined) {
    if (!isScreenPageOrder(update.pageOrder)) {
      throw new Error('Invalid screen page order.');
    }
    pageOrder = update.pageOrder;
  }
  if (update.pageDisabled !== undefined) {
    const parsed = parseScreenPages(update.pageDisabled);
    if (!parsed) {
      throw new Error('Invalid screen page disabled list.');
    }
    if (parsed.length >= SCREEN_PAGES.length) {
      throw new Error('At least one screen page must be enabled.');
    }
    pageDisabled = parsed;
  }
  return {pageOrder, pageDisabled};
}

function setScreenConfigRequest(update: ScreenConfigUpdate) {
  if (!update || typeof update !== 'object') {
    throw new Error('Invalid screen configuration.');
  }
  const payload: number[] = [];
  if (update.longPressMs !== undefined) {
    if (!isIntegerInRange(update.longPressMs, SCREEN_LIMITS.longPressMs)) {
      throw new Error('Invalid long press duration.');
    }
    appendUintField(payload, 1, update.longPressMs);
  }
  if (update.heatHalfLifeMs !== undefined) {
    if (
      !isIntegerInRange(update.heatHalfLifeMs, SCREEN_LIMITS.heatHalfLifeMs)
    ) {
      throw new Error('Invalid heat half-life.');
    }
    appendUintField(payload, 2, update.heatHalfLifeMs);
  }
  if (update.wpmWindowS !== undefined) {
    if (!isIntegerInRange(update.wpmWindowS, SCREEN_LIMITS.wpmWindowS)) {
      throw new Error('Invalid WPM window.');
    }
    appendUintField(payload, 3, update.wpmWindowS);
  }
  if (update.page !== undefined) {
    assertEnum(update.page, SCREEN_PAGES, 'screen page');
    appendUintField(payload, 4, update.page);
  }
  if (update.language !== undefined) {
    assertEnum(update.language, SCREEN_LANGUAGES, 'screen language');
    appendUintField(payload, 6, update.language);
  }
  const {pageOrder, pageDisabled} = encodeScreenPages(update);
  if (pageOrder) {
    for (const page of pageOrder) appendUintField(payload, 7, page);
  }
  if (pageDisabled) {
    for (const page of pageDisabled) appendUintField(payload, 8, page);
  }
  if (!payload.length) {
    throw new Error('No screen settings provided.');
  }
  return request(14, 10, new Uint8Array(payload));
}

export const screenCodec = {
  getConfigRequest: getScreenConfigRequest,
  readConfigReply: readScreenConfigReply,
  setConfigRequest: setScreenConfigRequest,
  readSetConfigReply: readScreenSetConfigReply,
  setVuStyleRequest,
  readVuStyleReply,
};
