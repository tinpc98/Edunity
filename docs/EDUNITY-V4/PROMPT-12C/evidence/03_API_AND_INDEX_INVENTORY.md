# Phụ lục API và chỉ mục

Tuyến được thêm hoặc cập nhật khai báo từ HEAD, cùng danh mục unique index và family preflight được đối chiếu trên fixture.

## API

| Tệp route | Phương thức và đường dẫn |
| --- | --- |
| `BackEnd/src/routes/assessmentRoutes.js` | DELETE `/api/teacher/assessments/:assessmentId/questions/:questionId` |
| `BackEnd/src/routes/assessmentRoutes.js` | DELETE `/api/teacher/assessments/:assessmentId` |
| `BackEnd/src/routes/assessmentRoutes.js` | GET `/api/admin/assessments/:assessmentId/attempts` |
| `BackEnd/src/routes/assessmentRoutes.js` | GET `/api/admin/assessments/:assessmentId/grade-history` |
| `BackEnd/src/routes/assessmentRoutes.js` | GET `/api/admin/assessments/:assessmentId` |
| `BackEnd/src/routes/assessmentRoutes.js` | GET `/api/admin/classes/:classId/assessments` |
| `BackEnd/src/routes/assessmentRoutes.js` | GET `/api/parent/children/:studentId/assessments` |
| `BackEnd/src/routes/assessmentRoutes.js` | GET `/api/student/assessments/:assessmentId` |
| `BackEnd/src/routes/assessmentRoutes.js` | GET `/api/student/assessments` |
| `BackEnd/src/routes/assessmentRoutes.js` | GET `/api/student/attempts/:attemptId/result` |
| `BackEnd/src/routes/assessmentRoutes.js` | GET `/api/teacher/assessments/:assessmentId/attempts` |
| `BackEnd/src/routes/assessmentRoutes.js` | GET `/api/teacher/assessments/:assessmentId/grade-history` |
| `BackEnd/src/routes/assessmentRoutes.js` | GET `/api/teacher/assessments/:assessmentId` |
| `BackEnd/src/routes/assessmentRoutes.js` | GET `/api/teacher/classes/:classId/assessments` |
| `BackEnd/src/routes/assessmentRoutes.js` | PATCH `/api/teacher/assessments/:assessmentId/questions/:questionId` |
| `BackEnd/src/routes/assessmentRoutes.js` | PATCH `/api/teacher/assessments/:assessmentId` |
| `BackEnd/src/routes/assessmentRoutes.js` | POST `/api/student/assessments/:assessmentId/attempts` |
| `BackEnd/src/routes/assessmentRoutes.js` | POST `/api/student/attempts/:attemptId/submit` |
| `BackEnd/src/routes/assessmentRoutes.js` | POST `/api/teacher/assessments/:assessmentId/publish-results` |
| `BackEnd/src/routes/assessmentRoutes.js` | POST `/api/teacher/assessments/:assessmentId/publish` |
| `BackEnd/src/routes/assessmentRoutes.js` | POST `/api/teacher/assessments/:assessmentId/questions` |
| `BackEnd/src/routes/assessmentRoutes.js` | POST `/api/teacher/attempts/:attemptId/grade` |
| `BackEnd/src/routes/assessmentRoutes.js` | POST `/api/teacher/classes/:classId/assessments` |
| `BackEnd/src/routes/assessmentRoutes.js` | PUT `/api/student/attempts/:attemptId/answers` |
| `BackEnd/src/routes/assessmentRoutes.js` | PUT `/api/teacher/assessments/:assessmentId/questions/reorder` |
| `BackEnd/src/routes/assignmentRoutes.js` | DELETE `/api/teacher/assignments/:assignmentId` |
| `BackEnd/src/routes/assignmentRoutes.js` | GET `/api/admin/assignments/:assignmentId/grade-history` |
| `BackEnd/src/routes/assignmentRoutes.js` | GET `/api/admin/assignments/:assignmentId/submissions` |
| `BackEnd/src/routes/assignmentRoutes.js` | GET `/api/admin/assignments/:assignmentId` |
| `BackEnd/src/routes/assignmentRoutes.js` | GET `/api/admin/classes/:classId/assignments` |
| `BackEnd/src/routes/assignmentRoutes.js` | GET `/api/assignments/:assignmentId/attachments/:attachmentId/download` |
| `BackEnd/src/routes/assignmentRoutes.js` | GET `/api/parent/children/:studentId/assignments/:assignmentId` |
| `BackEnd/src/routes/assignmentRoutes.js` | GET `/api/parent/children/:studentId/assignments` |
| `BackEnd/src/routes/assignmentRoutes.js` | GET `/api/student/assignments/:assignmentId` |
| `BackEnd/src/routes/assignmentRoutes.js` | GET `/api/student/assignments` |
| `BackEnd/src/routes/assignmentRoutes.js` | GET `/api/student/classes/:classId/assignments` |
| `BackEnd/src/routes/assignmentRoutes.js` | GET `/api/submissions/:submissionId/attachments/:attachmentId/download` |
| `BackEnd/src/routes/assignmentRoutes.js` | GET `/api/teacher/assignments/:assignmentId/grade-history` |
| `BackEnd/src/routes/assignmentRoutes.js` | GET `/api/teacher/assignments/:assignmentId/submissions` |
| `BackEnd/src/routes/assignmentRoutes.js` | GET `/api/teacher/assignments/:assignmentId` |
| `BackEnd/src/routes/assignmentRoutes.js` | GET `/api/teacher/classes/:classId/assignments` |
| `BackEnd/src/routes/assignmentRoutes.js` | PATCH `/api/teacher/assignments/:assignmentId` |
| `BackEnd/src/routes/assignmentRoutes.js` | POST `/api/student/assignments/:assignmentId/submissions` |
| `BackEnd/src/routes/assignmentRoutes.js` | POST `/api/teacher/assignments/:assignmentId/publish-grades` |
| `BackEnd/src/routes/assignmentRoutes.js` | POST `/api/teacher/assignments/:assignmentId/publish` |
| `BackEnd/src/routes/assignmentRoutes.js` | POST `/api/teacher/classes/:classId/assignments` |
| `BackEnd/src/routes/assignmentRoutes.js` | POST `/api/teacher/submissions/:submissionId/grade` |
| `BackEnd/src/routes/assignmentRoutes.js` | PUT `/api/student/assignments/:assignmentId/draft` |
| `BackEnd/src/routes/courseCatalogRoutes.js` | GET `/api/classes/:id/syllabus` |
| `BackEnd/src/routes/enrollmentRoutes.js` | GET `/api/student/enrollments/:enrollmentId/transfer-options` |
| `BackEnd/src/routes/enrollmentRoutes.js` | POST `/api/student/enrollments/:enrollmentId/cancellation-refund` |
| `BackEnd/src/routes/enrollmentRoutes.js` | POST `/api/student/enrollments/:enrollmentId/transfer` |
| `BackEnd/src/routes/familyRoutes.js` | DELETE `/api/parent/family/requests/:id` |
| `BackEnd/src/routes/familyRoutes.js` | DELETE `/api/student/family/invites/:id` |
| `BackEnd/src/routes/familyRoutes.js` | DELETE `/api/student/family/links/:id` |
| `BackEnd/src/routes/familyRoutes.js` | GET `/api/admin/family/links/:id/history` |
| `BackEnd/src/routes/familyRoutes.js` | GET `/api/admin/family/links` |
| `BackEnd/src/routes/familyRoutes.js` | GET `/api/family/flow` |
| `BackEnd/src/routes/familyRoutes.js` | GET `/api/parent/children/:studentId/cancellation-choices` |
| `BackEnd/src/routes/familyRoutes.js` | GET `/api/parent/children/:studentId/financial-summary` |
| `BackEnd/src/routes/familyRoutes.js` | GET `/api/parent/children/:studentId/learning-summary` |
| `BackEnd/src/routes/familyRoutes.js` | GET `/api/parent/children/:studentId/progress` |
| `BackEnd/src/routes/familyRoutes.js` | GET `/api/parent/children/:studentId/schedule` |
| `BackEnd/src/routes/familyRoutes.js` | GET `/api/parent/children/:studentId` |
| `BackEnd/src/routes/familyRoutes.js` | GET `/api/parent/payments` |
| `BackEnd/src/routes/familyRoutes.js` | GET `/api/student/family/invites` |
| `BackEnd/src/routes/familyRoutes.js` | GET `/api/student/learning/overview` |
| `BackEnd/src/routes/familyRoutes.js` | POST `/api/admin/family/links/:id/resolve-dispute` |
| `BackEnd/src/routes/familyRoutes.js` | POST `/api/parent/family/invite/preview` |
| `BackEnd/src/routes/familyRoutes.js` | POST `/api/parent/family/invites` |
| `BackEnd/src/routes/familyRoutes.js` | POST `/api/parent/family/requests` |
| `BackEnd/src/routes/familyRoutes.js` | POST `/api/student/family/invite/preview` |
| `BackEnd/src/routes/familyRoutes.js` | POST `/api/student/family/invites` |
| `BackEnd/src/routes/familyRoutes.js` | POST `/api/student/family/requests/:id/respond` |
| `BackEnd/src/routes/familyRoutes.js` | POST `/api/student/family/requests` |
| `BackEnd/src/routes/financeRoutes.js` | GET `/api/admin/enrollment-transfers` |
| `BackEnd/src/routes/gradebookRoutes.js` | GET `/api/admin/classes/:classId/grade-history` |
| `BackEnd/src/routes/gradebookRoutes.js` | GET `/api/admin/classes/:classId/gradebook/export` |
| `BackEnd/src/routes/gradebookRoutes.js` | GET `/api/admin/classes/:classId/gradebook` |
| `BackEnd/src/routes/gradebookRoutes.js` | GET `/api/admin/learning/grade-audits` |
| `BackEnd/src/routes/gradebookRoutes.js` | GET `/api/parent/children/:studentId/classes/:classId/grades` |
| `BackEnd/src/routes/gradebookRoutes.js` | GET `/api/student/classes/:classId/grades` |
| `BackEnd/src/routes/gradebookRoutes.js` | GET `/api/teacher/classes/:classId/grade-history` |
| `BackEnd/src/routes/gradebookRoutes.js` | GET `/api/teacher/classes/:classId/gradebook/export` |
| `BackEnd/src/routes/gradebookRoutes.js` | GET `/api/teacher/classes/:classId/gradebook` |
| `BackEnd/src/routes/gradebookRoutes.js` | GET `/api/teacher/classes/:classId/progress-reviews` |
| `BackEnd/src/routes/gradebookRoutes.js` | POST `/api/admin/learning/classes/:classId/gradebook-unlock` |
| `BackEnd/src/routes/gradebookRoutes.js` | POST `/api/teacher/classes/:classId/gradebook/finalize-bulk` |
| `BackEnd/src/routes/gradebookRoutes.js` | POST `/api/teacher/classes/:classId/progress-reviews` |
| `BackEnd/src/routes/gradebookRoutes.js` | PUT `/api/teacher/classes/:classId/gradebook-config` |
| `BackEnd/src/routes/paymentRoutes.js` | GET `/api/enrollments/:id/payments` |
| `BackEnd/src/routes/paymentRoutes.js` | GET `/api/payments/:id` |
| `BackEnd/src/routes/sessionEvaluationRoutes.js` | GET `/api/admin/classes/:classId/evaluations/summary` |
| `BackEnd/src/routes/sessionEvaluationRoutes.js` | GET `/api/admin/learning/evaluation-compliance` |
| `BackEnd/src/routes/sessionEvaluationRoutes.js` | GET `/api/admin/learning/overview` |
| `BackEnd/src/routes/sessionEvaluationRoutes.js` | GET `/api/admin/sessions/:sessionId/evaluations` |
| `BackEnd/src/routes/sessionEvaluationRoutes.js` | GET `/api/parent/children/:studentId/evaluations` |
| `BackEnd/src/routes/sessionEvaluationRoutes.js` | GET `/api/student/classes/:classId/evaluations` |
| `BackEnd/src/routes/sessionEvaluationRoutes.js` | GET `/api/student/sessions/:sessionId/evaluation` |
| `BackEnd/src/routes/sessionEvaluationRoutes.js` | GET `/api/teacher/classes/:classId/evaluations/summary` |
| `BackEnd/src/routes/sessionEvaluationRoutes.js` | GET `/api/teacher/learning/work-items` |
| `BackEnd/src/routes/sessionEvaluationRoutes.js` | GET `/api/teacher/sessions/:sessionId/evaluations` |
| `BackEnd/src/routes/sessionEvaluationRoutes.js` | PATCH `/api/teacher/session-evaluations/:evaluationId` |
| `BackEnd/src/routes/sessionEvaluationRoutes.js` | PUT `/api/teacher/sessions/:sessionId/evaluations` |
| `BackEnd/src/routes/teachingRoutes.js` | GET `/api/admin/classes/enrollment-monitoring` |
| `BackEnd/src/routes/teachingRoutes.js` | GET `/api/classes/:id/curriculum-overview` |
| `BackEnd/src/routes/teachingRoutes.js` | GET `/api/sessions/:id/learning-content` |
| `BackEnd/src/routes/teachingRoutes.js` | GET `/api/sessions/:id/materials/:materialId/download` |
| `BackEnd/src/routes/teachingRoutes.js` | GET `/api/sessions/:id/materials` |
| `BackEnd/src/routes/teachingRoutes.js` | GET `/api/teacher/classes/enrollment-policy` |
| `BackEnd/src/routes/teachingRoutes.js` | PUT `/api/admin/classes/:id/syllabus` |
| `BackEnd/src/routes/teachingRoutes.js` | PUT `/api/teacher/classes/:id/session-unit-mapping` |

## Chỉ mục trong migration preflight

| Collection | Index | Khóa theo thứ tự | Tùy chọn ngoài unique |
| --- | --- | --- | --- |
| `users` | `email_1` | `email 1` |  |
| `refreshtokens` | `tokenHash_1` | `tokenHash 1` |  |
| `categories` | `slug_1` | `slug 1` |  |
| `subjects` | `slug_1` | `slug 1` |  |
| `courses` | `slug_1` | `slug 1` |  |
| `learningpaths` | `slug_1` | `slug 1` |  |
| `coursepricingpolicies` | `policyKey_1_version_1` | `policyKey 1, version 1` |  |
| `syllabusversions` | `courseId_1_versionNumber_1` | `courseId 1, versionNumber 1` |  |
| `syllabusversions` | `courseId_1` | `courseId 1` | partial |
| `curriculumunits` | `syllabusVersionId_1_unitOrder_1` | `syllabusVersionId 1, unitOrder 1` | partial |
| `scheduleidempotencykeys` | `teacherId_1_classId_1_operation_1_idempotencyKey_1` | `teacherId 1, classId 1, operation 1, idempotencyKey 1` |  |
| `teacherschedulelocks` | `teacherId_1` | `teacherId 1` |  |
| `teachersubjectauthorizations` | `teacherId_1_subjectId_1_gradeLevel_1_level_1` | `teacherId 1, subjectId 1, gradeLevel 1, level 1` |  |
| `payments` | `gatewayReference_1` | `gatewayReference 1` |  |
| `teacherearnings` | `enrollmentId_1` | `enrollmentId 1` |  |
| `reviews` | `enrollmentId_1` | `enrollmentId 1` |  |
| `sessionattendances` | `sessionId_1_studentId_1` | `sessionId 1, studentId 1` |  |
| `sessionpresenceintervals` | `sessionId_1_userId_1_connectionSessionId_1` | `sessionId 1, userId 1, connectionSessionId 1` |  |
| `sessionreschedulerequests` | `originalSessionId_1` | `originalSessionId 1` | partial |
| `sessionrefundreviews` | `sessionId_1_enrollmentId_1` | `sessionId 1, enrollmentId 1` |  |
| `teacherviolations` | `sessionId_1_teacherId_1_violationCategory_1` | `sessionId 1, teacherId 1, violationCategory 1` |  |
| `enrollments` | `studentId_1_classId_1` | `studentId 1, classId 1` | partial |
| `sponsorcontributions` | `paymentReference_1` | `paymentReference 1` | sparse |
| `scholarshipapplications` | `one_application_per_student_campaign` | `studentId 1, campaignId 1` | partial |
| `scholarshipapplications` | `applicationCode_1` | `applicationCode 1` | partial |
| `paperdossierreceipts` | `receiptCode_1` | `receiptCode 1` |  |
| `paperdossierreceipts` | `trackingKey_1` | `trackingKey 1` | partial |
| `paperdossierreceipts` | `applicationId_1` | `applicationId 1` | partial |
| `scholarships` | `applicationId_1` | `applicationId 1` |  |
| `notifications` | `userId_1_dedupeKey_1` | `userId 1, dedupeKey 1` | partial |
| `conversations` | `channelType_1_classId_1` | `channelType 1, classId 1` | partial |
| `platformsettings` | `key_1_version_1` | `key 1, version 1` |  |
| `joblocks` | `name_1` | `name 1` |  |
| `teachercontractreviewpackets` | `packetCode_1` | `packetCode 1` |  |
| `teachercontractreviewpackets` | `teacherId_1` | `teacherId 1` | partial |
| `enrollmenttransferrequests` | `transferCode_1` | `transferCode 1` |  |
| `enrollmenttransferrequests` | `sourceEnrollmentId_1` | `sourceEnrollmentId 1` | partial |
| `enrollmenttransferrequests` | `studentId_1_idempotencyKey_1` | `studentId 1, idempotencyKey 1` |  |
| `assignmentsubmissions` | `assignmentId_1_studentId_1` | `assignmentId 1, studentId 1` |  |
| `assessmentquestions` | `assessmentId_1_order_1` | `assessmentId 1, order 1` | partial |
| `assessmentattempts` | `assessmentId_1_studentId_1_attemptNumber_1` | `assessmentId 1, studentId 1, attemptNumber 1` |  |
| `assessmentattempts` | `assessmentId_1_studentId_1` | `assessmentId 1, studentId 1` | partial |
| `sessionevaluations` | `sessionId_1_studentId_1` | `sessionId 1, studentId 1` |  |
| `gradebookconfigs` | `classId_1` | `classId 1` |  |
| `studentprogressreviews` | `classId_1_studentId_1` | `classId 1, studentId 1` | partial |

## Chỉ mục family preflight

| Collection | Index | Khóa theo thứ tự | Tùy chọn |
| --- | --- | --- | --- |
| `familyinvites` | `tokenDigest_1` | `tokenDigest 1` | unique |
| `familyinvites` | `family_invite_reserved_code` | `codeDigest 1` | unique, partial |
| `familyinvites` | `expiresAt_1` | `expiresAt 1` | TTL theo expiresAt |
| `familyinviteattempts` | `expiresAt_1` | `expiresAt 1` | TTL theo expiresAt |
| `familylinks` | `inviteId_1` | `inviteId 1` | unique |
| `familylinks` | `studentId_1_parentId_1` | `studentId 1, parentId 1` | unique, partial |
| `familylinks` | `studentId_1` | `studentId 1` | unique, partial |
| `familyinvites` | `family_invite_student_active` | `studentId 1, consumed 1, revokedAt 1, expiresAt 1` | partial |
| `familylinks` | `studentId_1_status_1` | `studentId 1, status 1` |  |
| `familylinks` | `status_1_requestExpiresAt_1` | `status 1, requestExpiresAt 1` |  |
| `payments` | `payerUserId_1_createdAt_-1__id_-1` | `payerUserId 1, createdAt -1, _id -1` |  |
