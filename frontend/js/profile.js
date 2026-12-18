/* Profile page: editable account details, persistent profile photo,
   and library activity summary. */
import { api } from "./api.js?v=20261218-refreshswr";
import { cacheMe } from "./auth.js?v=20261218-dropdownavatar";
import { emit, on } from "./events.js";
import { state } from "./state.js";
import { $, setText, showToast } from "./ui.js";

let pendingAvatar;

function initialsOf(name) {
  return (name || "?").trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
}

function showAvatar(imgId, initialsId, dataUrl, name) {
  const img = $(imgId);
  const fallback = $(initialsId);
  if (!img || !fallback) return;
  img.onerror = () => {
    img.hidden = true;
    img.removeAttribute("src");
    fallback.hidden = false;
    fallback.textContent = initialsOf(name);
  };
  if (dataUrl) {
    fallback.hidden = true;
    img.hidden = false;
    img.src = dataUrl;
  } else {
    img.hidden = true;
    img.removeAttribute("src");
    fallback.hidden = false;
    fallback.textContent = initialsOf(name);
  }
}

function renderAvatars() {
  const me = state.me;
  if (!me) return;
  const dataUrl = pendingAvatar !== undefined ? (pendingAvatar || null) : me.avatarData;
  showAvatar("profile-avatar", "profile-avatar-initials", dataUrl, me.fullName);
  showAvatar("session-avatar", "session-avatar-initials", dataUrl, me.fullName);
  showAvatar("user-menu-avatar-img", "user-menu-initials", dataUrl, me.fullName);
  const photoButton = $("profile-photo-button");
  if (photoButton) photoButton.textContent = dataUrl ? "Change photo" : "Add photo";
  const removeButton = $("profile-photo-remove");
  if (removeButton) removeButton.hidden = !dataUrl;
}

function fillForm() {
  const me = state.me;
  if (!me) return;
  const form = $("profile-form");
  if (!form) return;
  form.elements.fullName.value = me.fullName || "";
  form.elements.phone.value = me.phone || "";
  form.elements.semester.value = me.semester || "";
  const semesterField = form.querySelector(".profile-semester-field");
  if (semesterField) {
    semesterField.hidden = (me.role || "").toUpperCase() === "TEACHER";
  }
  if (form.elements.address) form.elements.address.value = me.address || "";
  const addressLine = $("profile-address-line");
  if (addressLine) {
    addressLine.hidden = !me.address;
    addressLine.textContent = me.address ? "Address: " + me.address : "";
  }
  const typeBadge = $("profile-type");
  const memberType = (me.memberType || "").trim();
  const role = (me.role || "").trim();
  // Role and member type are both e.g. STUDENT for students/teachers;
  // show that badge once, keep the ACTIVE status badge beside it.
  const duplicateType = !memberType || memberType.toUpperCase() === role.toUpperCase();
  if (typeBadge) typeBadge.hidden = duplicateType;
  setText(typeBadge, duplicateType ? "" : memberType);
  /* Admin/staff accounts may have no member record, so membershipStatus
     is null — hide the status badge instead of showing a dash. Members
     keep their real status (ACTIVE, SUSPENDED, ...). */
  const statusBadge = $("profile-status");
  const membershipStatus = (me.membershipStatus || "").trim();
  const hasStatus = membershipStatus !== "" && membershipStatus !== "—" && membershipStatus !== "-";
  if (statusBadge) statusBadge.hidden = !hasStatus;
  setText(statusBadge, hasStatus ? membershipStatus : "");
  renderAvatars();
}

async function loadStats() {
  if (!state.me) return;
  try {
    const stats = await api("/auth/profile/stats");
    setText($("stat-total"), String(stats.totalBorrowed));
    setText($("stat-current"), String(stats.currentlyBorrowed));
    setText($("stat-returned"), String(stats.returned));
    setText($("stat-reservations"), String(stats.reservations));
    setText($("stat-fines"), "BDT " + Number(stats.finesDue).toFixed(2));
  } catch (_) {}
}

function refresh() {
  fillForm();
  loadStats();
}

export const AVATAR_MAX_BYTES = 10 * 1024 * 1024;

export function isHeicFile(file) {
  const type = (file?.type || "").toLowerCase();
  const name = (file?.name || "").toLowerCase();
  return type === "image/heic" || type === "image/heif"
    || name.endsWith(".heic") || name.endsWith(".heif");
}

/* User-facing reason a picked photo cannot be used, or null when it is
   worth trying to decode. Some phone galleries hand over an empty MIME
   type, so an unknown type is given a decode attempt instead of being
   rejected up front. */
export function avatarFileProblem(file) {
  if (!file) return "Choose a photo first.";
  if (file.size > AVATAR_MAX_BYTES) {
    return "That photo is too large (" + (file.size / (1024 * 1024)).toFixed(1)
      + " MB). Choose a photo under 10 MB.";
  }
  const type = (file.type || "").toLowerCase();
  if (type && !type.startsWith("image/")) {
    return "That file is not an image. Choose a JPG, PNG or WEBP photo.";
  }
  if (type === "image/svg+xml") {
    return "SVG images cannot be used as a profile photo. Choose a JPG, PNG or WEBP photo.";
  }
  return null;
}

function decodeWithImageElement(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => resolve({
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      cleanup: () => URL.revokeObjectURL(objectUrl)
    });
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("decode-failed"));
    };
    image.src = objectUrl;
  });
}

/* Decode a picked photo. createImageBitmap handles EXIF orientation and
   formats the plain Image element sometimes rejects; the Image element is
   the fallback for browsers without it. HEIC/HEIF only decodes where the
   browser itself supports it (mainly Apple devices) — elsewhere this
   rejects and the caller explains that instead of a generic failure. */
async function decodePhoto(file) {
  if (typeof createImageBitmap === "function") {
    for (const options of [{ imageOrientation: "from-image" }, undefined]) {
      try {
        const bitmap = options ? await createImageBitmap(file, options)
          : await createImageBitmap(file);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close?.()
        };
      } catch (_) { /* try the next decoder */ }
    }
  }
  return decodeWithImageElement(file);
}

async function fileToAvatarDataUrl(file) {
  let decoded;
  try {
    decoded = await decodePhoto(file);
  } catch (_) {
    throw new Error(isHeicFile(file)
      ? "This browser cannot read HEIC/HEIF photos. Convert the photo to JPG or PNG, "
        + "or set the phone camera format to Most Compatible, then try again."
      : "Could not read that photo — it may be damaged or in a format this browser "
        + "cannot open. Try another JPG, PNG or WEBP image.");
  }
  try {
    if (!decoded.width || !decoded.height) {
      throw new Error("Could not read that photo. Try another JPG, PNG or WEBP image.");
    }
    /* Step very large phone photos down first so the crop canvas stays
       within mobile memory limits. */
    let source = decoded.source;
    let width = decoded.width;
    let height = decoded.height;
    const maxSide = Math.max(width, height);
    if (maxSide > 1024) {
      const step = document.createElement("canvas");
      const ratio = 1024 / maxSide;
      step.width = Math.max(1, Math.round(width * ratio));
      step.height = Math.max(1, Math.round(height * ratio));
      const stepContext = step.getContext("2d");
      if (!stepContext) throw new Error("Image could not be processed on this device.");
      stepContext.drawImage(source, 0, 0, step.width, step.height);
      source = step;
      width = step.width;
      height = step.height;
    }
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image could not be processed on this device.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, size, size);
    const scale = Math.max(size / width, size / height);
    const drawWidth = width * scale;
    const drawHeight = height * scale;
    context.drawImage(source, (size - drawWidth) / 2, (size - drawHeight) / 2, drawWidth, drawHeight);
    for (const quality of [0.82, 0.7, 0.55]) {
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      if (dataUrl.startsWith("data:image/jpeg;base64,") && dataUrl.length < 550000) {
        return dataUrl;
      }
    }
    throw new Error("That photo could not be shrunk enough. Try a smaller image.");
  } finally {
    decoded.cleanup();
  }
}

export function initProfile() {
  const form = $("profile-form");
  if (!form) return;
  const message = $("profile-message");
  const photoInput = $("profile-photo-input");
  const photoButton = $("profile-photo-button");
  const removeButton = $("profile-photo-remove");

  /* Picking a photo uploads it straight away — no separate Save step.
     Other profile fields are sent from the saved account, so unsaved
     edits in the form below are not overwritten. */
  async function saveAvatar(dataUrl, successMessage) {
    pendingAvatar = dataUrl;
    renderAvatars();
    if (photoButton) photoButton.disabled = true;
    if (removeButton) removeButton.disabled = true;
    setText(message, dataUrl ? "Uploading photo…" : "Removing photo…");
    try {
      const me = state.me || {};
      const updated = await api("/auth/profile", {
        method: "PUT",
        body: JSON.stringify({
          fullName: me.fullName || form.elements.fullName.value.trim(),
          phone: me.phone || null,
          semester: me.semester || null,
          address: me.address || null,
          avatarData: dataUrl
        })
      });
      state.me = updated;
      /* Persist the saved avatar in the cached user too, or the next
         refresh restores a photo-less cached profile. */
      cacheMe(updated);
      pendingAvatar = undefined;
      renderAvatars();
      setText(message, successMessage);
      showToast(successMessage);
    } catch (error) {
      pendingAvatar = undefined;
      renderAvatars();
      setText(message, "Photo could not be saved: " + error.message);
      showToast("Photo upload failed");
    } finally {
      if (photoButton) photoButton.disabled = false;
      if (removeButton) removeButton.disabled = false;
    }
  }

  photoButton?.addEventListener("click", () => photoInput?.click());
  photoInput?.addEventListener("change", async () => {
    const file = photoInput.files?.[0];
    photoInput.value = "";
    if (!file) return;
    const problem = avatarFileProblem(file);
    if (problem) {
      setText(message, problem);
      showToast("Photo could not be used");
      return;
    }
    if (photoButton) photoButton.disabled = true;
    setText(message, "Reading photo…");
    try {
      const dataUrl = await fileToAvatarDataUrl(file);
      await saveAvatar(dataUrl, "Profile photo uploaded successfully.");
    } catch (error) {
      setText(message, error.message);
      showToast("Photo could not be loaded");
    } finally {
      if (photoButton) photoButton.disabled = false;
    }
  });

  removeButton?.addEventListener("click", () => {
    saveAvatar("", "Profile photo removed.");
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const hadPhoto = Boolean(state.me?.avatarData);
    const isRemoving = pendingAvatar === "";
    const isAddingOrChanging = typeof pendingAvatar === "string" && pendingAvatar.startsWith("data:image/");
    const submitButton = form.querySelector('button[type="submit"]');
    if (submitButton) submitButton.disabled = true;
    try {
      const updated = await api("/auth/profile", {
        method: "PUT",
        body: JSON.stringify({
          fullName: form.elements.fullName.value.trim(),
          phone: form.elements.phone.value.trim() || null,
          semester: form.elements.semester.value.trim() || null,
          address: form.elements.address?.value.trim() || null,
          avatarData: pendingAvatar === undefined ? null : pendingAvatar
        })
      });
      state.me = updated;
      cacheMe(updated);
      pendingAvatar = undefined;
      renderAvatars();
      emit("auth:changed");
      setText(message, "Your profile has been updated successfully.");
      if (isRemoving) showToast("Profile photo removed");
      else if (isAddingOrChanging) showToast(hadPhoto ? "Profile photo updated" : "Profile photo added");
      else showToast("Profile updated successfully");
    } catch (error) {
      setText(message, "Could not save your profile: " + error.message);
      showToast("Profile update failed");
    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  });

  on("auth:changed", refresh);
  window.addEventListener("hashchange", () => {
    if (window.location.hash.startsWith("#/profile")) loadStats();
  });
  refresh();
}
