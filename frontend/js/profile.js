/* Profile page: editable account details (name, phone, semester), a
   profile photo stored with the account, and the member's library
   activity summary from /auth/profile/stats. */
import { api } from "./api.js";
import { emit, on } from "./events.js";
import { state } from "./state.js";
import { $, setText } from "./ui.js";

let pendingAvatar; /* undefined = unchanged, "" = remove, data URL = new photo */

function initialsOf(name) {
  return (name || "?").trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
}

function showAvatar(imgId, initialsId, dataUrl, name) {
  const img = $(imgId);
  const fallback = $(initialsId);
  if (!img || !fallback) return;
  if (dataUrl) {
    img.src = dataUrl;
    img.hidden = false;
    fallback.hidden = true;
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
}

function fillForm() {
  const me = state.me;
  if (!me) return;
  const form = $("profile-form");
  if (!form) return;
  form.elements.fullName.value = me.fullName || "";
  form.elements.phone.value = me.phone || "";
  form.elements.semester.value = me.semester || "";
  setText($("profile-type"), me.memberType || "—");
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
  } catch (_) {
    /* Stats are a summary; a failure here must not break the page. */
  }
}

function refresh() {
  fillForm();
  loadStats();
}

/* Downscale the chosen photo to a 256px square JPEG data URL so it stays
   small enough to store with the account. */
function fileToAvatarDataUrl(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      try {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const scale = Math.max(size / image.width, size / image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        canvas.getContext("2d").drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      } catch (error) {
        reject(error);
      }
    };
    image.onerror = reject;
    image.src = url;
  });
}

export function initProfile() {
  const form = $("profile-form");
  if (!form) return;
  const message = $("profile-message");
  const photoInput = $("profile-photo-input");

  $("profile-photo-button")?.addEventListener("click", () => photoInput?.click());
  photoInput?.addEventListener("change", async () => {
    const file = photoInput.files?.[0];
    if (!file) return;
    try {
      pendingAvatar = await fileToAvatarDataUrl(file);
      renderAvatars();
      setText(message, "Photo ready — press Save changes to keep it.");
    } catch (_) {
      setText(message, "That photo could not be read. Try another image.");
    }
    photoInput.value = "";
  });
  $("profile-photo-remove")?.addEventListener("click", () => {
    pendingAvatar = "";
    renderAvatars();
    setText(message, "Photo will be removed when you press Save changes.");
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
      fullName: form.elements.fullName.value.trim(),
      phone: form.elements.phone.value.trim() || null,
      semester: form.elements.semester.value.trim() || null,
      avatarData: pendingAvatar === undefined ? null : pendingAvatar
    };
    try {
      state.me = await api("/auth/profile", { method: "PUT", body: payload });
      pendingAvatar = undefined;
      emit("auth:changed");
      setText(message, "Profile saved.");
    } catch (error) {
      setText(message, "Could not save: " + error.message);
    }
  });

  on("auth:changed", refresh);
  window.addEventListener("hashchange", () => {
    if (window.location.hash.startsWith("#/profile")) loadStats();
  });
  refresh();
}
