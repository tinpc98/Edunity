const mongoose = require("mongoose");
const Enrollment = require("../models/Enrollment");
const Class = require("../models/Class");
const { releasePendingScholarshipHold } = require("./scholarshipBalanceService");

/**
 * Releases a reservation for an enrollment by updating its status,
 * decrementing the class enrolledCount, and releasing scholarships.
 * 
 * @param {string} enrollmentId - The ID of the enrollment.
 * @param {string} targetStatus - The status to set (EXPIRED or CANCELLED).
 * @param {object} options - Options containing an optional mongoose session.
 * @returns {boolean} - True if successfully processed, false if already processed or not found.
 */
const releaseReservation = async (enrollmentId, targetStatus, options = {}) => {
  const session = options.session;
  let success = false;

  const executeLogic = async (sess) => {
    // 1. Mark Enrollment as targetStatus (EXPIRED or CANCELLED)
    // Only update if it is currently PENDING_PAYMENT
    const query = { _id: enrollmentId, enrollmentStatus: "PENDING_PAYMENT" };
    if (targetStatus === "EXPIRED") {
      query.holdExpiresAt = { $lte: new Date() };
    }
    const updateResult = await Enrollment.updateOne(
      query,
      { $set: { enrollmentStatus: targetStatus } },
      { session: sess }
    );

    // If not updated, it means it's already processed or status changed (e.g. to CONFIRMED). Idempotent.
    if (updateResult.modifiedCount !== 1) {
      return false;
    }

    // Need to get the enrollment to know classId
    const enrollment = await Enrollment.findById(enrollmentId).session(sess);

    // 2. Decrement enrolledCount in Class
    await Class.updateOne(
      { _id: enrollment.classId },
      { $inc: { enrolledCount: -1 } },
      { session: sess }
    );

    // 3. Release any pending scholarship usage via canonical balance service
    await releasePendingScholarshipHold(enrollment._id, { session: sess, now: new Date() });

    return true;
  };

  if (session) {
    success = await executeLogic(session);
  } else {
    const newSession = await mongoose.startSession();
    try {
      await newSession.withTransaction(async () => {
        success = await executeLogic(newSession);
      });
    } finally {
      newSession.endSession();
    }
  }

  return success;
};

module.exports = {
  releaseReservation
};
