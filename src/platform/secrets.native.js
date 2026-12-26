// The GitHub token on the phone: in the iPhone's Keychain (expo-secure-store), on this device only (not in iCloud Keychain
// or backups, and not readable while the phone is locked). It's saved so that reading it needs Face ID, so every push
// from the app asks. The check-in widget can have a copy that doesn't (below).
// The token never goes anywhere else: not in the Leash Log's storage, the code or an error message. What the Leash Log shows about it
// (its last four characters and when it expires) is kept apart, in storage.native.js, and needs no Face ID.
import * as SecureStore from "expo-secure-store";

const KEY = "github-token";
const OPTIONS = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  requireAuthentication: true,
};

/** Whether this platform can keep a token (the Claude app can't; it pushes through Claude Code). */
export const canKeepToken = true;

/** Saves the token, replacing any saved before. */
export async function saveToken(token) {
  await SecureStore.setItemAsync(KEY, token, OPTIONS);
}

/**
 * Reads the token, after Face ID.
 * @param {string} reason What Face ID's prompt says it's for ("Push 2 changes to GitHub").
 * @returns {Promise<string|null>} The token, or null if none is saved (or it was dropped when Face ID's faces changed).
 * @throws when Face ID doesn't confirm (cancelled, failed, locked out).
 */
export async function readToken(reason) {
  return SecureStore.getItemAsync(KEY, { ...OPTIONS, authenticationPrompt: reason });
}

export async function removeToken() {
  await SecureStore.deleteItemAsync(KEY, OPTIONS);
}

// The check-in widget's own copy of the token, when it's allowed to push (Settings): without Face ID, which a widget can't ask
// for, and readable while the phone is locked, as it is in the car, once it has been unlocked since it was started. It's on this
// device only, and shared with the widget through their app group. scripts/widgetPush.swift reads it, by the same names.
const WIDGET_KEY = "github-token-widget";
const WIDGET_OPTIONS = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  keychainService: "leash-log-widget",
  accessGroup: "group.ca.olund.statusdesk",
};

export async function saveWidgetToken(token) {
  await SecureStore.setItemAsync(WIDGET_KEY, token, WIDGET_OPTIONS);
}

export async function removeWidgetToken() {
  await SecureStore.deleteItemAsync(WIDGET_KEY, WIDGET_OPTIONS);
}

// The OpenRouter key (services/openrouter.js), beside it in the Keychain, on this device only, but without Face ID: asking a
// model to write isn't worth a Face ID prompt each time. A credit limit on the key, set on OpenRouter, caps what it can spend.
const AI_KEY = "openrouter-key";
const AI_OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/** Saves the OpenRouter key, replacing any saved before. */
export async function saveAIKey(key) {
  await SecureStore.setItemAsync(AI_KEY, key, AI_OPTIONS);
}

/** @returns {Promise<string|null>} The OpenRouter key, or null if none is saved. */
export async function readAIKey() {
  return SecureStore.getItemAsync(AI_KEY, AI_OPTIONS);
}

export async function removeAIKey() {
  await SecureStore.deleteItemAsync(AI_KEY, AI_OPTIONS);
}
