import { expect, test } from "bun:test";
import {
  RECONNECT_BASE_DELAY_MS,
  RECONNECT_MAX_DELAY_MS,
  reconnectDelayMs,
} from "../src/ws/reconnect";

test("reconnectDelayMs applique un backoff exponentiel borné", () => {
  expect(RECONNECT_BASE_DELAY_MS).toBe(500);
  expect(RECONNECT_MAX_DELAY_MS).toBe(5000);
  expect(reconnectDelayMs(0)).toBe(500);
  expect(reconnectDelayMs(1)).toBe(1000);
  expect(reconnectDelayMs(2)).toBe(2000);
  expect(reconnectDelayMs(3)).toBe(4000);
  expect(reconnectDelayMs(4)).toBe(5000);
  expect(reconnectDelayMs(20)).toBe(5000);
  expect(reconnectDelayMs(-3)).toBe(500);
  expect(reconnectDelayMs(Number.NaN)).toBe(500);
});
