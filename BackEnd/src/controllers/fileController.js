const storage = require("../services/storageService");
const {
  User,
  ScholarshipApplication,
  VerificationOrganization,
  VerificationOrganizationMember,
  VerificationAssignment,
} = require("../models");
const { getVerifiedTeacher } = require("../services/teacherClassService");
const { assertPermission } = require("../services/rolePermissionService");
const { AppError, FORBIDDEN } = require("../utils/errors");
const { handle, validationError } = require("../utils/http");
const { getAllowedOrigins } = require("../config/env");
const { audit } = require("../services/auditService");
const { isReverificationOpen } = require("../services/teacherVerificationService");

// POST /api/uploads/private (multipart: file, purpose, optional verificationRevision)
exports.uploadPrivate = handle(async (req) => {
  const { purpose, verificationRevision } = req.body || {};
  if (!storage.PRIVATE_PURPOSES.includes(purpose)) {
    throw validationError(`purpose must be one of ${storage.PRIVATE_PURPOSES.join(", ")}`);
  }
  if (purpose === "REFUND_PROOF" && req.user.role !== "ADMIN") throw FORBIDDEN("Only ADMIN can upload refund proof");

  if (req.user.role === "TEACHER") {
    if (purpose === "SCHOLARSHIP_PROOF") {
      throw FORBIDDEN("TEACHER cannot upload scholarship proof documents");
    }
    if (purpose === "SESSION_MATERIAL" || purpose === "ASSIGNMENT_ATTACHMENT") await getVerifiedTeacher(req.user.id);
    if (purpose === "IDENTITY" || purpose === "QUALIFICATION") {
      const teacher = await User.findById(req.user.id)
        .select("role status isDeleted teacherProfile.verificationStatus teacherProfile.verificationRevision teacherProfile.verifiedUntil teacherProfile.reverificationStatus teacherProfile.identity")
        .lean();
      if (!teacher || teacher.isDeleted || teacher.role !== "TEACHER") {
        throw FORBIDDEN("Only TEACHER can upload teacher verification documents");
      }
      if (teacher.status !== "ACTIVE") {
        throw new AppError("Teacher account is not active", "ACCOUNT_NOT_ACTIVE", 403);
      }
      const verificationStatus =
        (teacher.teacherProfile && teacher.teacherProfile.verificationStatus) || "UNVERIFIED";
      if (verificationStatus === "PENDING" && verificationRevision === undefined) {
        throw new AppError(
          "A verification submission is already pending review",
          "VERIFICATION_PENDING",
          403
        );
      }
      if (verificationRevision !== undefined && (
        verificationStatus !== "PENDING" || verificationRevision !== String(teacher.teacherProfile.verificationRevision ?? 0)
      )) {
        throw new AppError("The verification has changed", "VERIFICATION_SUBMISSION_CONFLICT", 409);
      }
      if (verificationStatus === "VERIFIED" && !isReverificationOpen(teacher.teacherProfile)) {
        throw new AppError("Teacher is already verified", "ALREADY_VERIFIED", 403);
      }
    }
  }

  if (purpose === "FAMILY_REFUND_IDENTITY" && req.user.role !== "PARENT") {
    throw FORBIDDEN("Only PARENT can upload family refund identity evidence");
  }

  if (purpose === "SESSION_MATERIAL" && req.user.role !== "TEACHER") {
    throw FORBIDDEN("Only TEACHER can upload session materials");
  }

  if (purpose === "ASSIGNMENT_ATTACHMENT" && req.user.role !== "TEACHER") {
    throw FORBIDDEN("Only TEACHER can upload assignment attachments");
  }

  if (purpose === "SUBMISSION_FILE") {
    if (req.user.role !== "STUDENT") {
      throw FORBIDDEN("Only STUDENT can upload assignment submission files");
    }
    await assertPermission("student.learning", req.user.role);
  }

  if (purpose === "VERIFICATION_DOCUMENT") {
    if (req.user.role !== "ADMIN" && req.user.role !== "VERIFIER") {
      throw FORBIDDEN("Only ADMIN or VERIFIER can upload verification documents");
    }
  }
  return storage.savePrivateFile(req.user.id, purpose, req.file);
}, 201);

// POST /api/uploads/public (multipart: file, purpose)
// Cover images illustrate classes, so only verified Teachers or Admins can publish them
const COVER_IMAGE_ROLES = ["TEACHER", "ADMIN"];
exports.uploadPublic = handle(async (req) => {
  const { purpose } = req.body || {};
  if (purpose === "CAMPAIGN_ACTIVITY" && req.user.role !== "ADMIN") {
    throw FORBIDDEN("Chỉ Quản trị viên mới được phép tải lên ảnh hoạt động chiến dịch");
  }
  if (purpose === "COVER_IMAGE") {
    if (!COVER_IMAGE_ROLES.includes(req.user.role)) {
      throw FORBIDDEN("Only TEACHER/ADMIN can upload a cover image");
    }
    if (req.user.role === "TEACHER") {
      await getVerifiedTeacher(req.user.id);
    }
  }
  return storage.savePublicFile(purpose, req.file);
}, 201);

// POST /api/files/signed-url { storageKey } — only the owner of the file, an Admin, or assigned Verifier (NFR-04)
exports.createSignedUrl = handle(async (req) => {
  const { storageKey } = req.body || {};
  const parsed = storage.parsePrivateKey(storageKey);
  if (!parsed || storage.requiresAuthenticatedDownload(parsed.purpose)) {
    throw new AppError("File not found", "FILE_NOT_FOUND", 404);
  }

  let isAllowed = false;
  if (req.user.role === "ADMIN" || parsed.ownerId === req.user.id.toString()) {
    isAllowed = true;
  } else if (req.user.role === "VERIFIER" && parsed.purpose === "SCHOLARSHIP_PROOF") {
    await require("../services/rolePermissionService").assertPermission("verifier.dossiers", req.user.role);
    // If verifier belongs to an organization, check that membership and organization are ACTIVE
    const member = await VerificationOrganizationMember.findOne({
      userId: req.user.id,
      isDeleted: { $ne: true },
    });
    if (member) {
      if (member.status !== "ACTIVE") {
        throw new AppError("Tài khoản xác minh không hoạt động", "MEMBER_NOT_ACTIVE", 403);
      }
      const org = await VerificationOrganization.findById(member.organizationId);
      if (!org || org.status !== "ACTIVE" || org.isDeleted) {
        throw new AppError("Tổ chức xác minh không hoạt động", "ORGANIZATION_NOT_ACTIVE", 403);
      }
    }
    // Check legacy direct assignment (only for legacy workflow)
    const isLegacyAssigned = await ScholarshipApplication.exists({
      assignedVerifierId: req.user.id,
      studentId: parsed.ownerId,
      verificationWorkflow: { $ne: "ORGANIZATION_BASED" },
    });
    if (isLegacyAssigned) {
      isAllowed = true;
    } else if (member) {
      // Check current active VerificationAssignment for ORGANIZATION_BASED
      const studentApps = await ScholarshipApplication.find({
        studentId: parsed.ownerId,
      }).select("_id").lean();
      const appIds = studentApps.map((a) => a._id);

      const assignmentFilter = {
        applicationId: { $in: appIds },
        organizationId: member.organizationId,
        isCurrent: true,
        isDeleted: false,
      };
      if (member.memberRole === "STAFF") {
        assignmentFilter.assignedMembershipId = member._id;
      }
      const hasActiveAssignment = await VerificationAssignment.exists(assignmentFilter);
      if (hasActiveAssignment) {
        isAllowed = true;
      }
    }
  } else if (req.user.role === "VERIFIER" && parsed.purpose === "VERIFICATION_DOCUMENT") {
    const member = await VerificationOrganizationMember.findOne({
      userId: req.user.id,
      status: "ACTIVE",
      isDeleted: { $ne: true },
    });
    if (member) {
      const org = await VerificationOrganization.findOne({
        _id: member.organizationId,
        status: "ACTIVE",
        isDeleted: { $ne: true },
        "documents.storageKey": storageKey,
      });
      if (org) {
        isAllowed = true;
      }
    }
  }

  if (!isAllowed) {
    throw new AppError("File not found", "FILE_NOT_FOUND", 404);
  }

  if (req.user.role === "TEACHER" && parsed.purpose === "RECORDING") {
    await getVerifiedTeacher(req.user.id);
  }
  // BAO-04: an Admin or Verifier opening someone else's private file leaves an audit trace
  if (req.user.role === "ADMIN" && parsed.ownerId !== req.user.id.toString()) {
    await audit({
      actorAdminId: req.user.id,
      action: "PRIVATE_FILE_ACCESSED",
      targetType: "User",
      targetId: parsed.ownerId,
      afterState: { storageKey, purpose: parsed.purpose },
    });
  } else if (req.user.role === "VERIFIER") {
    await audit({
      actorAdminId: req.user.id,
      action: "VERIFIER_FILE_ACCESSED",
      targetType: "User",
      targetId: parsed.ownerId,
      afterState: { storageKey, purpose: parsed.purpose },
    });
  }
  return storage.createSignedUrl(storageKey);
});

// GET /api/files/download?key&expires&signature — the signed URL itself is the credential
exports.download = async (req, res, next) => {
  try {
    const { absolutePath, mimeType, fileName, extension } = await storage.resolveSignedDownload(req.query);
    // Word and PowerPoint cannot be shown by the browser: they are saved, under their original name when known
    const saved = ["doc", "docx", "ppt", "pptx"].includes(extension);
    const disposition = fileName
      ? `${saved ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(fileName)}`
      : saved
      ? "attachment"
      : "inline";
    res.set({
      "Content-Type": mimeType,
      "Content-Disposition": disposition,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      // The FE shows documents in an <iframe>; everyone else is still refused
      "Content-Security-Policy": `frame-ancestors ${getAllowedOrigins().join(" ") || "'none'"}`,
    });
    res.removeHeader("X-Frame-Options");
    res.sendFile(absolutePath, (err) => {
      if (err && !res.headersSent) next(err);
    });
  } catch (err) {
    next(err);
  }
};
