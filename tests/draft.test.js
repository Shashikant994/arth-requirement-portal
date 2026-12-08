import { test } from "node:test";
import assert from "node:assert/strict";
import {
  loadDraft,
  saveDraft,
  clearDraft,
  storageKey,
  deviceKey,
  draftLifetime,
} from "../public/draft.js";
const storage = () => {
  const map = new Map();
  return {
    getItem: (key) => map.get(key) || null,
    setItem: (key, val) => map.set(key, val),
    removeItem: (key) => map.delete(key),
  };
};
const draft = {
  submissionId: "test-id",
  data: { modules: [], integrations: [] },
  batches: [],
  rememberDevice: false,
};
test("tab-only default, device opt-in, restore, opt-out, and cleanup", () => {
  const tab = storage(),
    local = storage();
  const session = () => tab,
    device = () => local;
  saveDraft(draft, session, device, 100);
  assert.ok(tab.getItem(storageKey));
  assert.equal(local.getItem(deviceKey), null);
  saveDraft({ ...draft, rememberDevice: true }, session, device, 100);
  assert.equal(loadDraft(() => storage(), device, 101).submissionId, "test-id");
  saveDraft(draft, session, device, 102);
  assert.equal(local.getItem(deviceKey), null);
  saveDraft({ ...draft, rememberDevice: true }, session, device, 103);
  assert.equal(clearDraft("test-id", session, device), true);
  assert.equal(tab.getItem(storageKey), null);
  assert.equal(local.getItem(deviceKey), null);
});
test("expired drafts are removed rather than restored", () => {
  const local = storage();
  saveDraft(
    { ...draft, rememberDevice: true },
    () => storage(),
    () => local,
    100,
  );
  assert.equal(
    loadDraft(
      () => storage(),
      () => local,
      101 + draftLifetime,
    ),
    null,
  );
  assert.equal(local.getItem(deviceKey), null);
});
test("blocked storage fails gracefully and reports the actual save status", () => {
  const blocked = () => {
    throw new Error("storage denied");
  };
  assert.equal(loadDraft(blocked, blocked), null);
  assert.match(saveDraft(draft, blocked, blocked), /not saved/);
  assert.match(
    saveDraft({ ...draft, rememberDevice: true }, () => storage(), blocked),
    /tab only/,
  );
  assert.equal(clearDraft("test-id", blocked, blocked), false);
});
test("corrupt JSON is ignored; a different tab’s device draft is not deleted", () => {
  const tab = storage(),
    local = storage();
  tab.setItem(storageKey, "{");
  local.setItem(deviceKey, "{");
  assert.equal(
    loadDraft(
      () => tab,
      () => local,
    ),
    null,
  );
  saveDraft(
    { ...draft, rememberDevice: true, submissionId: "other-id" },
    () => storage(),
    () => local,
  );
  saveDraft(
    draft,
    () => tab,
    () => local,
  );
  assert.ok(local.getItem(deviceKey));
  clearDraft(
    "test-id",
    () => tab,
    () => local,
  );
  assert.ok(local.getItem(deviceKey));
});
