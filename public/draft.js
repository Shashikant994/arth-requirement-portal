export const storageKey = "arth_brief_v2";
export const deviceKey = "arth_brief_device_v2";
export const draftLifetime = 7 * 24 * 60 * 60 * 1000;

function parse(raw) {
  try {
    const value = JSON.parse(raw || "null");
    if (
      value?.version !== 2 ||
      !value.data ||
      !Array.isArray(value.batches) ||
      !Array.isArray(value.data.modules) ||
      !Array.isArray(value.data.integrations) ||
      typeof value.submissionId !== "string"
    )
      return null;
    return value;
  } catch {
    return null;
  }
}

// Getter callbacks keep browsers that block storage from crashing the form.
export function loadDraft(session, device, now = Date.now()) {
  let tabDraft = null,
    deviceDraft = null;
  try {
    tabDraft = parse(session().getItem(storageKey));
  } catch {
    /* memory-only form still works */
  }
  try {
    const storage = device();
    storage.removeItem("arth_info_solutions_discovery_v1");
    deviceDraft = parse(storage.getItem(deviceKey));
    if (
      !deviceDraft?.rememberDevice ||
      !Number.isFinite(deviceDraft.expiresAt) ||
      deviceDraft.expiresAt <= now
    ) {
      storage.removeItem(deviceKey);
      deviceDraft = null;
    }
  } catch {
    /* tab storage may still be available */
  }
  return tabDraft || deviceDraft;
}

function removeMatching(storage, key, submissionId) {
  const draft = parse(storage.getItem(key));
  // A different tab may have remembered a different brief; don't erase it.
  if (draft?.submissionId === submissionId) storage.removeItem(key);
}

export function saveDraft(state, session, device, now = Date.now()) {
  const payload = JSON.stringify({
    ...state,
    version: 2,
    expiresAt: now + draftLifetime,
  });
  let tabSaved = false,
    deviceSaved = false,
    deviceCleared = true;
  try {
    session().setItem(storageKey, payload);
    tabSaved = true;
  } catch {
    /* report below */
  }
  try {
    if (state.rememberDevice) {
      device().setItem(deviceKey, payload);
      deviceSaved = true;
    } else removeMatching(device(), deviceKey, state.submissionId);
  } catch {
    deviceCleared = false;
  }
  if (state.rememberDevice && deviceSaved)
    return "Draft saved on this device · resume within 7 days";
  if (state.rememberDevice && tabSaved)
    return "Saved in this tab only · device storage unavailable";
  if (!state.rememberDevice && !deviceCleared)
    return tabSaved
      ? "Saved in this tab · couldn’t check device copy; clear site data if needed"
      : "Draft not saved — keep this page open";
  return tabSaved
    ? "Draft saved in this tab"
    : "Draft not saved — keep this page open";
}

export function clearDraft(submissionId, session, device) {
  let cleared = true;
  for (const [getStorage, key] of [
    [session, storageKey],
    [device, deviceKey],
  ]) {
    try {
      removeMatching(getStorage(), key, submissionId);
    } catch {
      cleared = false;
    }
  }
  return cleared;
}
