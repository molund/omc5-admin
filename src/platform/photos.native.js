// Picking and preparing a photo on the phone: at most 1440 pixels wide, JPEG at quality 85, plus a smaller copy for the
// AI to look at, the same as photos.web.js. The photo is picked from the library and saved again by the image manipulator,
// then its metadata segments (location, camera, time, colour profile) are dropped, as AGENTS.md in molund/omc5 asks.
import * as ImagePicker from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { fromBase64, stripJpegMetadata, toBase64 } from "../lib/jpeg.js";

const MAX_WIDTH = 1440;
const QUALITY = 0.85;
// the copy Write with AI sends the model: enough to see what's in it, and cheap to send again with every message
const AI_WIDTH = 768;
const AI_QUALITY = 0.7;

/**
 * Opens the photo library.
 * @param {boolean} [multiple] Let several be picked at once.
 * @returns {Promise<object|null|object[]>} The picked photo, or null if nothing was picked; with `multiple`, the picked
 *   photos, maybe none.
 */
export async function pickPhoto(multiple = false) {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: false,
    exif: false,
    allowsMultipleSelection: multiple,
    selectionLimit: 0,
  });
  const assets = result.canceled ? [] : (result.assets ?? []);
  return multiple ? assets : (assets[0] ?? null);
}

/**
 * The photo, resized and re-encoded.
 * @param {{ uri: string, width: number, fileName?: string|null }} asset
 * @returns {Promise<{ dataUrl: string, aiUrl: string, width: number, height: number, bytes: number, original: string }>}
 */
export async function preparePhoto(asset) {
  const context = ImageManipulator.manipulate(asset.uri);
  if (asset.width > MAX_WIDTH) context.resize({ width: MAX_WIDTH });
  const image = await context.renderAsync();
  const out = await image.saveAsync({ format: SaveFormat.JPEG, compress: QUALITY, base64: true });
  // the manipulator's own JPEG can still carry segments the site refuses (its ICC profile, say): drop them too
  const jpeg = stripJpegMetadata(fromBase64(out.base64));
  const base64 = toBase64(jpeg);
  return {
    dataUrl: `data:image/jpeg;base64,${base64}`,
    width: out.width,
    height: out.height,
    bytes: jpeg.length,
    aiUrl: await smallCopy(asset),
    original: asset.fileName ?? "",
  };
}

/** The copy for the AI to look at: smaller, and saved a little rougher. Its metadata doesn't matter: it never leaves for the site. */
async function smallCopy(asset) {
  const context = ImageManipulator.manipulate(asset.uri);
  if (asset.width > AI_WIDTH) context.resize({ width: AI_WIDTH });
  const image = await context.renderAsync();
  const out = await image.saveAsync({ format: SaveFormat.JPEG, compress: AI_QUALITY, base64: true });
  return `data:image/jpeg;base64,${out.base64}`;
}

/** Only the web build uploads photos as files; the phone pushes their bytes (the data URL) itself. */
export async function toBlob() {
  throw new Error("toBlob is only for the web build.");
}
