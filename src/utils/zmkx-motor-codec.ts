import {CONTROL_MODES, type MotorState} from './zmkx-types';
import {
  enumField,
  floatField,
  getRequest,
  replyPayload,
  uintField,
} from './zmkx-wire';

function getMotorStateRequest() {
  return getRequest(2);
}

function readMotorStateReply(body: Uint8Array): MotorState {
  const state = replyPayload(body, 2, 4);
  return {
    timestamp: uintField(state, 1, true)!,
    controlMode: enumField(state, 2, CONTROL_MODES, true)!,
    currentAngle: floatField(state, 3, true)!,
    currentVelocity: floatField(state, 4, true)!,
    targetAngle: floatField(state, 5, true)!,
    targetVelocity: floatField(state, 6, true)!,
    targetVoltage: floatField(state, 7, true)!,
  };
}

export const motorCodec = {
  getStateRequest: getMotorStateRequest,
  readStateReply: readMotorStateReply,
};
