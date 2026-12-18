import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

globalThis.window = {};
const { avatarFileProblem, isHeicFile, AVATAR_MAX_BYTES } =
  await import("../js/profile.js");

const profile = readFileSync(new URL("../js/profile.js", import.meta.url), "utf8");
const auth = readFileSync(new URL("../js/auth.js", import.meta.url), "utf8");
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("photo size limit is 10 MB with a specific message", () => {
  assert.equal(AVATAR_MAX_BYTES, 10 * 1024 * 1024);
  const problem = avatarFileProblem(
    { name: "big.jpg", type: "image/jpeg", size: 12 * 1024 * 1024 });
  assert.match(problem, /too large \(12\.0 MB\)/);
  assert.match(problem, /under 10 MB/);
});

test("non-image and SVG files get a specific unsupported message", () => {
  assert.match(
    avatarFileProblem({ name: "notes.pdf", type: "application/pdf", size: 100 }),
    /not an image/);
  assert.match(
    avatarFileProblem({ name: "logo.svg", type: "image/svg+xml", size: 100 }),
    /SVG images cannot/);
});

test("common phone photos are given a decode attempt", () => {
  assert.equal(avatarFileProblem(
    { name: "IMG_1.jpg", type: "image/jpeg", size: 4 * 1024 * 1024 }), null);
  assert.equal(avatarFileProblem(
    { name: "IMG_2", type: "", size: 4 * 1024 * 1024 }), null);
  assert.equal(avatarFileProblem(
    { name: "IMG_3.heic", type: "image/heic", size: 2 * 1024 * 1024 }), null);
});

test("HEIC files are detected by type and extension", () => {
  assert.equal(isHeicFile({ name: "a.heic", type: "" }), true);
  assert.equal(isHeicFile({ name: "a.jpg", type: "image/heif" }), true);
  assert.equal(isHeicFile({ name: "a.jpg", type: "image/jpeg" }), false);
});

test("decode uses createImageBitmap with EXIF orientation, Image fallback", () => {
  assert.match(profile, /createImageBitmap\(file, options\)/);
  assert.match(profile, /imageOrientation: "from-image"/);
  assert.match(profile, /decodeWithImageElement\(file\)/);
  assert.match(profile, /cannot read HEIC\/HEIF photos/);
});

test("picking a photo uploads immediately, no separate Save step", () => {
  assert.match(profile, /await saveAvatar\(dataUrl, "Profile photo uploaded successfully\."\)/);
  assert.doesNotMatch(profile, /Select Save changes to upload/);
});

test("visible hint states accepted formats and max size", () => {
  assert.match(index, /profile-photo-hint">JPG, PNG or WEBP · up to 10 MB</);
});

test("address field is in the form and sent with the profile save", () => {
  assert.match(index, /<textarea name="address"[^>]*maxlength="255"/);
  assert.match(profile, /form\.elements\.address\.value = me\.address/);
  assert.match(profile, /address: form\.elements\.address\?\.value\.trim\(\) \|\| null/);
});

test("avatar persists across refresh: cached user keeps avatarData", () => {
  // cacheMe must store the avatar, not only name/email/role
  assert.match(auth, /avatarData: me\.avatarData \|\| null/);
  // upload/remove and profile save update the cached user
  assert.equal((profile.match(/cacheMe\(updated\)/g) || []).length, 2);
});

test("restore does not keep a photo-less cache over /auth/me avatar", () => {
  assert.match(auth, /\(cached\.avatarData \|\| null\) !== \(me\.avatarData \|\| null\)/);
  assert.match(auth, /\(me\.avatarData \|\| null\) !== \(cached\.avatarData \|\| null\)/);
});

test("logout clears cached user incl. avatar", () => {
  assert.match(auth, /store\.removeItem\(ME_CACHE_KEY\)/);
});

test("profile dropdown avatar uses same photo as header, initials fallback", () => {
  // dropdown has an img next to the initials circle
  assert.match(index, /<img id="user-menu-avatar-img" class="user-menu-avatar user-menu-avatar-img"[^>]*hidden>/);
  // upload/remove re-render updates dropdown with the same dataUrl
  assert.match(profile, /showAvatar\("user-menu-avatar-img", "user-menu-initials", dataUrl, me\.fullName\)/);
  // login/restore paints dropdown from me.avatarData, initials only without photo
  assert.match(auth, /menuAvatar\.src = me\.avatarData/);
  assert.match(auth, /\$\("user-menu-initials"\)\.hidden = true/);
  assert.match(auth, /\$\("user-menu-initials"\)\.hidden = false/);
});
