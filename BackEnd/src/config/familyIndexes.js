const { FamilyInvite, FamilyInviteAttempt, FamilyLink, RefundCase, RolePermission, ScheduleRefundRequest } = require("../models");

const legacyName = "enrollmentId_1_scope_1_eventId_1";
const versionedName = `${legacyName}_scheduleVersion_1`;
const legacyKey = { enrollmentId: 1, scope: 1, eventId: 1 };

const isUniqueIndex = (index, key) => index?.unique === true && !index.sparse && !index.partialFilterExpression &&
  JSON.stringify(index.key) === JSON.stringify(key);

async function initializeFamilyIndexes() {
  await Promise.all([FamilyInvite, FamilyInviteAttempt, FamilyLink, RefundCase, RolePermission, ScheduleRefundRequest].map((model) => model.init()));

  const indexes = await ScheduleRefundRequest.collection.indexes();
  const legacy = indexes.find(({ name }) => name === legacyName);
  if (!legacy) return;

  const versioned = indexes.find(({ name }) => name === versionedName);
  if (!isUniqueIndex(legacy, legacyKey) || !isUniqueIndex(versioned, { ...legacyKey, scheduleVersion: 1 })) {
    throw new Error("Cannot retire the old schedule refund index without its verified versioned replacement");
  }

  try {
    await ScheduleRefundRequest.collection.dropIndex(legacyName);
  } catch (error) {
    if (error.codeName !== "IndexNotFound") throw error;
  }
}

module.exports = { initializeFamilyIndexes };
