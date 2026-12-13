/* Profile page: editable account details, persistent profile photo,
   and library activity summary. */
import { api } from "./api.js";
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
  const typeBadge = $("profile-type");
  const memberType = (me.memberType || "").trim();
  const role = (me.role || "").trim();
  // Role and member type are both e.g. STUDENT for students/teachers;
  // show that badge once, keep the ACTIVE status badge beside it.
  const duplicateType = !memberType || memberType.toUpperCase() === role.toUpperCase();
  if (typeBadge) typeBadge.hidden = duplicateType;
  setText(typeBadge, duplicateType ? "" : memberType);
  setText($("profile-status"), me.membershipStatus || "—");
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

function fileToAvatarDataUrl(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    const cleanup = () => URL.revokeObjectURL(objectUrl);
    image.onload = () => {
      try {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext("2d");
        if (!context || !image.naturalWidth || !image.naturalHeight) throw new Error("Image could not be processed");
        const scale = Math.max(size / image.naturalWidth, size / image.naturalHeight);
        const width = image.naturalWidth * scale;
        const height = image.naturalHeight * scale;
        context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
        cleanup();
        if (!dataUrl.startsWith("data:image/jpeg;base64,")) throw new Error("Invalid image data");
        resolve(dataUrl);
      } catch (error) {
        cleanup();
        reject(error);
      }
    };
    image.onerror = () => {
      cleanup();
      reject(new Error("Unsupported or unreadable image"));
    };
    image.src = objectUrl;
  });
}

export function initProfile() {
  const form = $("profile-form");
  if (!form) return;
  const message = $("profile-message");
  const photoInput = $("profile-photo-input");
  const photoButton = $("profile-photo-button");
  const removeButton = $("profile-photo-remove");

  photoButton?.addEventListener("click", () => photoInput?.click());
  photoInput?.addEventListener("change", async () => {
    const file = photoInput.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setText(message, "Choose a JPG, PNG or WEBP image.");
      photoInput.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setText(message, "Image is too large. Choose a photo under 5 MB.");
      photoInput.value = "";
      return;
    }
    if (photoButton) photoButton.disabled = true;
    try {
      pendingAvatar = await fileToAvatarDataUrl(file);
      renderAvatars();
      setText(message, "Photo preview ready. Select Save changes to upload it.");
      showToast("Photo preview ready");
    } catch (_) {
      setText(message, "Could not read that photo. Try another JPG, PNG or WEBP image.");
      showToast("Photo could not be loaded");
    } finally {
      if (photoButton) photoButton.disabled = false;
      photoInput.value = "";
    }
  });

  removeButton?.addEventListener("click", () => {
    pendingAvatar = "";
    renderAvatars();
    setText(message, "Photo removal is pending. Select Save changes to confirm.");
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
          avatarData: pendingAvatar === undefined ? null : pendingAvatar
        })
      });
      state.me = updated;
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
