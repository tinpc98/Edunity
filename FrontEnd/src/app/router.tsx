import { lazy, Suspense, type ReactNode } from "react";
import { Skeleton } from "antd";
import { createBrowserRouter, RouterProvider, Navigate, Outlet, useNavigate } from "react-router-dom";
import { ConfigProvider } from "antd";
import { publicThemeConfig } from "../components/layout/publicTheme";
import PublicLayout from "../components/layout/PublicLayout";
import HomePage from "../features/home/HomePage";
import ClassDiscoveryPage from "../features/class/ClassDiscoveryPage";
import CheckoutPage from "../features/enrollment/CheckoutPage";
import PaymentSuccessPage from "../features/enrollment/PaymentSuccessPage";
import EnrollmentPage from "../features/enrollment/EnrollmentPage";
import StudentLayout from "../components/layout/StudentLayout";
import StudentFamilyPage from "../features/family/StudentFamilyPage";
import { ParentLayout, ParentRefundCasePage, ParentRefundPage } from "../features/family/ParentPortal";
import ParentPaymentsPage from "../features/family/ParentPaymentsPage";
import ParentClassDetailPage from "../features/family/ParentClassDetailPage";
import ParentOverviewPage from "../features/family/ParentOverviewPage";
import ParentClassesPage from "../features/family/ParentClassesPage";
import ParentAccountPage from "../features/family/ParentAccountPage";
import { ParentChildrenPage, ParentChildProgressPage, ParentChildSchedulePage, ParentRefundHistoryPage, ParentSchedulePage } from "../features/family/ParentChildrenPage";
import ParentRefundVerificationPage from "../features/family/ParentRefundVerificationPage";
import AdminFamilyPage, { AdminFamilyDetailPage } from "../features/family/AdminFamilyPage";
import AdminPermissionsPage from "../features/family/AdminPermissionsPage";
import PermissionGate from "../features/family/PermissionGate";

// Jade/teal Ant Design tokens (same as Admin/Public) for the Student learning + classroom screens.
// Student pages get it from StudentLayout; used here for screens outside that layout.
const Jade = ({ children }: { children: ReactNode }) => (
  <ConfigProvider theme={publicThemeConfig}>{children}</ConfigProvider>
);
import StudentHomePage from "../features/student/home/StudentHomePage";
import StudentClassSessionsPage from "../features/student/classes/StudentClassSessionsPage";
import StudentSessionDetailPage from "../features/student/classes/StudentSessionDetailPage";
import StudentAssessmentsPage from "../features/learning/StudentAssessmentsPage";
import StudentSchedulePage from "../features/student/schedule/StudentSchedulePage";
import StudentProfilePage from "../features/student/profile/StudentProfilePage";
import StudentPaymentHistoryPage from "../features/student/payment/StudentPaymentHistoryPage";
import StudentEnrollmentsPage from "../features/student/enrollments/StudentEnrollmentsPage";
import StudentScholarshipsPage from "../features/student/scholarships/StudentScholarshipsPage";
import StudentScholarshipApplicationsPage from "../features/student/scholarships/StudentScholarshipApplicationsPage";
import TeacherDiscoveryPage from "../features/teacher/discovery/TeacherDiscoveryPage";
import TeacherDetailPage from "../features/teacher/discovery/TeacherDetailPage";
import TeacherLayout from "../components/layout/TeacherLayout";
import RequireVerifiedTeacher from "../components/guards/RequireVerifiedTeacher";
import TeacherHomePage from "../features/teacher/home/TeacherHomePage";
import TeacherClassesPage from "../features/teacher/classes/TeacherClassesPage";
import CreateTeacherClassPage from "../features/teacher/classes/create/CreateTeacherClassPage";
import TeacherClassDetailPage from "../features/teacher/classes/detail/TeacherClassDetailPage";
import TeacherSessionDetailPage from "../features/teacher/classes/detail/TeacherSessionDetailPage";
import TeacherFinalReviewPage from "../features/learning/TeacherFinalReviewPage";
import TeacherQuestionBankPage from "../features/learning/TeacherQuestionBankPage";
import StudentAssignmentsPage from "../features/learning/StudentAssignmentsPage";
import TeacherCourseProposalsPage from "../features/teacher/courses/TeacherCourseProposalsPage";
import TeacherSchedulePage from "../features/teacher/schedule/TeacherSchedulePage";
import TeacherProfilePage from "../features/teacher/profile/TeacherProfilePage";
import TeacherRevenuePage from "../features/teacher/revenue/TeacherRevenuePage";
import { TeacherReviewsPage } from "../features/teacher/reviews/TeacherReviewsPage";
import AdminLayout from "../components/layout/AdminLayout";
import AdminHomePage from "../features/admin/home/AdminHomePage";
import AdminUsersPage from "../features/admin/users/AdminUsersPage";
import TeacherVerificationPage from "../features/admin/teachers/verifications/TeacherVerificationPage";
import TeacherVerificationDetailPage from "../features/admin/teachers/verifications/TeacherVerificationDetailPage";
import AdminCampaignsPage from "../features/admin/campaigns/AdminCampaignsPage";
import CreateCampaignPage from "../features/admin/campaigns/CreateCampaignPage";
import CampaignDetailPage from "../features/admin/campaigns/CampaignDetailPage";
import AdminSchoolNominationListPage from "../features/admin/campaigns/AdminSchoolNominationListPage";
import AdminNomineeDossierDetailPage from "../features/admin/campaigns/AdminNomineeDossierDetailPage";
import ScholarshipApplicationsPage from "../features/admin/scholarships/ScholarshipApplicationsPage";
import ScholarshipApplicationReviewPage from "../features/admin/scholarships/ScholarshipApplicationReviewPage";
import PaperDossierIntakePage from "../features/admin/scholarships/PaperDossierIntakePage";
import AdminClassesPage from "../features/admin/classes/AdminClassesPage";
import AdminDemoModePage from "../features/demo/AdminDemoModePage";
import AdminClassDetailPage from "../features/admin/classes/AdminClassDetailPage";
import AdminCategoriesPage from "../features/admin/catalog/AdminCategoriesPage";
import AdminSubjectsPage from "../features/admin/catalog/AdminSubjectsPage";
import AdminCoursesPage from "../features/admin/catalog/AdminCoursesPage";
import AdminCourseProposalsPage from "../features/admin/catalog/AdminCourseProposalsPage";
import AdminSubjectAuthorizationsPage from "../features/admin/teachers/authorizations/AdminSubjectAuthorizationsPage";
import AdminPaymentsPage from "../features/admin/finance/AdminPaymentsPage";
import AdminTransactionsPage from "../features/admin/finance/AdminTransactionsPage";
import AdminPayoutsPage from "../features/admin/finance/AdminPayoutsPage";
import AdminRefundsPage from "../features/admin/finance/AdminRefundsPage";
import AdminFinanceOverviewPage from "../features/admin/finance/AdminFinanceOverviewPage";
import AdminBankEventsPage from "../features/admin/finance/AdminBankEventsPage";
import AdminReconciliationsPage from "../features/admin/finance/AdminReconciliationsPage";
import { AdminReportsPage } from "../features/admin/reports/AdminReportsPage";
import AdminAttendanceCorrectionsPage from "../features/admin/attendance/AdminAttendanceCorrectionsPage";
import AdminReviewsPage from "../features/admin/reviews/AdminReviewsPage";
import AdminAiPage from "../features/ai-assist/AdminAiPage";
import AdminTrashPage from "../features/admin/trash/AdminTrashPage";
import AdminNotificationsPage from "../features/admin/notifications/AdminNotificationsPage";
import LoginPage from "../features/auth/LoginPage";
import PasswordRecoveryPage from "../features/auth/PasswordRecoveryPage";
import RegisterPage from "../features/auth/RegisterPage";
import { ParentConfirmLinkPage, ParentPhoneLoginPage } from "../features/auth/ParentPhoneAccessPage";
import TeacherRegisterPage from "../features/auth/TeacherRegisterPage";
import TeacherQualificationPage from "../features/auth/TeacherQualificationPage";
import TeacherPendingPage from "../features/auth/TeacherPendingPage";
import { ROUTES } from "../routes/routePaths";
import ParentSessionDetailPage from "../features/family/ParentSessionDetailPage";
import ClassDetailPage from "../features/class/ClassDetailPage";
import CoursesPage from "../features/course/CoursesPage";
import CourseDetailPage from "../features/course/CourseDetailPage";
import CampaignsPage from "../features/campaign/CampaignsPage";
import PublicCampaignDetailPage from "../features/campaign/CampaignDetailPage";
import ContractVerificationPage from "../features/contracts/ContractVerificationPage";
import ClassroomPage from "../features/classroom/ClassroomPage";
import { NotificationsPage } from "../features/notifications/NotificationsPage";
import { MessagesPage } from "../features/messages/MessagesPage";
import { MyReportsPage } from "../features/reports/MyReportsPage";
import NotFoundPage from "../components/common/NotFoundPage";
import RouteErrorBoundary from "../components/common/RouteErrorBoundary";
import AboutPage from "../features/about/AboutPage";
import SupportPage from "../features/support/SupportPage";
import VerificationOrganizationsPage from "../features/admin/verificationOrganizations/VerificationOrganizationsPage";
import VerificationOrganizationDetailPage from "../features/admin/verificationOrganizations/VerificationOrganizationDetailPage";
import VerifierLayout from "../components/layout/VerifierLayout";
import VerifierDashboardPage from "../features/verifier/VerifierDashboardPage";
import VerifierOrganizationPage from "../features/verifier/VerifierOrganizationPage";
import VerifierProfilePage from "../features/verifier/VerifierProfilePage";
import AcceptVerifierInvitationPage from "../features/auth/AcceptVerifierInvitationPage";
import VerifierBatchDetailPage from "../features/verifier/VerifierBatchDetailPage";
import VerifierNominationsPage from "../features/verifier/VerifierNominationsPage";
import VerifierCampaignsPage, { VerifierAwardResultsPage } from "../features/verifier/VerifierCampaignsPage";
import AdminCampaignVerificationResultsPage from "../features/admin/campaigns/AdminCampaignVerificationResultsPage";
import AdminCampaignAwardPage from "../features/admin/campaigns/AdminCampaignAwardPage";
import { MessageRealtimeProvider } from "../features/messages/MessageRealtimeProvider";
import { useAuthStore } from "../stores/auth.store";

const LearningProgressDashboard = lazy(() => import("../features/learning/LearningProgressDashboard"));

function MessageRealtimeRouteRoot() {
  const navigate = useNavigate();
  const userId = useAuthStore((state) => state.user?.userId || (state.user as any)?.id || null);
  return (
    <MessageRealtimeProvider key={userId || "anonymous"} navigate={(path) => navigate(path)}>
      <Outlet />
    </MessageRealtimeProvider>
  );
}

const router = createBrowserRouter([
  {
    element: <MessageRealtimeRouteRoot />,
    children: [
  {
    element: <PublicLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        path: ROUTES.HOME,
        element: <HomePage />,
      },
      {
        path: ROUTES.ABOUT,
        element: <AboutPage />,
      },
      {
        path: ROUTES.SUPPORT,
        element: <SupportPage />,
      },
      {
        path: ROUTES.CLASSES,
        element: <ClassDiscoveryPage />,
      },
      {
        path: ROUTES.TEACHERS,
        element: <TeacherDiscoveryPage />,
      },
      {
        path: ROUTES.TEACHER_DETAIL,
        element: <TeacherDetailPage />,
      },
      {
        path: ROUTES.CLASS_DETAIL,
        element: <ClassDetailPage />,
      },
      {
        path: ROUTES.COURSES.LIST,
        element: <CoursesPage />,
      },
      {
        path: ROUTES.COURSE_DETAIL,
        element: <CourseDetailPage />,
      },
      {
        path: ROUTES.ENROLLMENT,
        element: <EnrollmentPage />,
      },
      {
        path: ROUTES.CHECKOUT,
        element: <CheckoutPage />,
      },
      {
        path: ROUTES.PAYMENT_SUCCESS,
        element: <PaymentSuccessPage />,
      },
      {
        path: ROUTES.PAYMENT_RETURN,
        element: <PaymentSuccessPage />,
      },
      {
        path: ROUTES.PAYMENT_CANCEL,
        element: <PaymentSuccessPage />,
      },
      {
        path: ROUTES.SPONSOR_CONTRIBUTION_RETURN,
        element: <PaymentSuccessPage />,
      },
      {
        path: ROUTES.SPONSOR_CONTRIBUTION_CANCEL,
        element: <PaymentSuccessPage />,
      },
      {
        path: ROUTES.AUTH.REGISTER,
        element: <RegisterPage />,
      },
      { path: ROUTES.AUTH.PARENT_REGISTER, element: <Navigate to="/login/parent" replace /> },
      { path: "/login/parent", element: <ParentPhoneLoginPage /> },
      { path: "/parent/confirm-link", element: <ParentConfirmLinkPage /> },
      {
        path: ROUTES.AUTH.LOGIN,
        element: <LoginPage />,
      },
      {
        path: ROUTES.AUTH.FORGOT_PASSWORD,
        element: <PasswordRecoveryPage />,
      },
      {
        path: ROUTES.AUTH.RESET_PASSWORD,
        element: <PasswordRecoveryPage reset />,
      },
      { path: "/activate-student-account", element: <PasswordRecoveryPage activation /> },
      {
        path: ROUTES.AUTH.TEACHER_REGISTER,
        element: <TeacherRegisterPage />,
      },
      {
        path: ROUTES.AUTH.TEACHER_QUALIFICATION,
        element: <TeacherQualificationPage />,
      },
      {
        path: ROUTES.AUTH.TEACHER_PENDING,
        element: <TeacherPendingPage />,
      },
      {
        path: ROUTES.AUTH.SPONSOR_REGISTER,
        element: <Navigate to={ROUTES.CAMPAIGNS} replace />,
      },
      {
        path: ROUTES.CAMPAIGNS,
        element: <CampaignsPage />,
      },
      {
        path: ROUTES.CAMPAIGN_DETAIL,
        element: <PublicCampaignDetailPage />,
      },
      {
        path: "charity",
        element: <CampaignsPage />,
      },
      {
        path: "charity/campaigns/:campaignId",
        element: <PublicCampaignDetailPage />,
      },
      {
        path: ROUTES.CONTRACT_VERIFY,
        element: <ContractVerificationPage />,
      },
      {
        path: ROUTES.NOTIFICATIONS,
        element: <NotificationsPage />,
      },
      {
        path: ROUTES.MESSAGES,
        element: <MessagesPage />,
      },
      {
        path: ROUTES.REPORTS,
        element: <MyReportsPage />,
      },
    ],
  },
  {
    path: ROUTES.STUDENT.HOME,
    element: <StudentLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        index: true,
        element: <StudentHomePage />,
      },
      {
        path: "classes/:classId",
        element: <StudentClassSessionsPage />,
      },
      {
        path: "classes/:classId/sessions/:sessionId",
        element: <StudentSessionDetailPage />,
      },
      {
        path: "learning",
        element: <PermissionGate permission="student.learning"><Suspense fallback={<Skeleton active />}><LearningProgressDashboard /></Suspense></PermissionGate>,
      },
      {
        path: "assignments",
        element: <StudentAssignmentsPage />,
      },
      {
        path: "assessments",
        element: <StudentAssessmentsPage />,
      },
      {
        path: "schedule",
        element: <StudentSchedulePage />,
      },
      {
        path: "messages",
        element: <MessagesPage />,
      },
      {
        path: "notifications",
        element: <NotificationsPage />,
      },
      {
        path: "enrollments",
        element: <StudentEnrollmentsPage />,
      },
      { path: "parents", element: <StudentFamilyPage /> },
      {
        path: "profile",
        element: <StudentProfilePage />,
      },
      {
        path: "payments",
        element: <StudentPaymentHistoryPage />,
      },
      {
        path: "scholarships",
        element: <StudentScholarshipsPage />,
      },
      {
        path: "scholarships/applications",
        element: <StudentScholarshipApplicationsPage />,
      },
      {
        path: "scholarships/explore",
        element: <Navigate to={ROUTES.CAMPAIGNS} replace />,
      },
      {
        path: "scholarships/explore/:campaignId",
        element: <Navigate to={ROUTES.CAMPAIGNS} replace />,
      },
    ],
  },
  {
    path: ROUTES.TEACHER.HOME,
    element: <TeacherLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        index: true,
        element: <TeacherHomePage />,
      },
      {
        path: "messages",
        element: <MessagesPage />,
      },
      {
        path: "classes",
        element: (
          <RequireVerifiedTeacher>
            <TeacherClassesPage />
          </RequireVerifiedTeacher>
        ),
      },
      {
        path: ROUTES.TEACHER.QUESTION_BANK,
        element: (
          <RequireVerifiedTeacher>
            <TeacherQuestionBankPage />
          </RequireVerifiedTeacher>
        ),
      },
      {
        path: "classes/create",
        element: (
          <RequireVerifiedTeacher>
            <CreateTeacherClassPage />
          </RequireVerifiedTeacher>
        ),
      },
      {
        path: "classes/:classId",
        element: (
          <RequireVerifiedTeacher>
            <TeacherClassDetailPage />
          </RequireVerifiedTeacher>
        ),
      },
      {
        path: "classes/:classId/students/:studentId/final-review",
        element: (
          <RequireVerifiedTeacher>
            <TeacherFinalReviewPage />
          </RequireVerifiedTeacher>
        ),
      },
      {
        path: "classes/:classId/sessions/:sessionId",
        element: (
          <RequireVerifiedTeacher>
            <TeacherSessionDetailPage />
          </RequireVerifiedTeacher>
        ),
      },
      {
        path: "course-proposals",
        element: (
          <RequireVerifiedTeacher>
            <TeacherCourseProposalsPage />
          </RequireVerifiedTeacher>
        ),
      },
      {
        path: "schedule",
        element: (
          <RequireVerifiedTeacher>
            <TeacherSchedulePage />
          </RequireVerifiedTeacher>
        ),
      },
      {
        path: "profile",
        element: <TeacherProfilePage />,
      },
      {
        path: "revenue",
        element: <TeacherRevenuePage />,
      },
      {
        path: "reviews",
        element: <TeacherReviewsPage />,
      },
    ],
  },
  {
    path: ROUTES.ADMIN.HOME,
    element: <AdminLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        index: true,
        element: <AdminHomePage />,
      },
      {
        path: "users",
        element: <AdminUsersPage />,
      },
      {
        path: "classes",
        element: <AdminClassesPage />,
      },
      { path: "demo-mode", element: <AdminDemoModePage /> },
      {
        path: "classes/:classId",
        element: <AdminClassDetailPage />,
      },
      {
        path: "catalog",
        element: <Navigate to="/admin/categories" replace />,
      },
      {
        path: "categories",
        element: <AdminCategoriesPage />,
      },
      {
        path: "subjects",
        element: <AdminSubjectsPage />,
      },
      {
        path: "courses",
        element: <AdminCoursesPage />,
      },
      {
        path: "course-proposals",
        element: <AdminCourseProposalsPage />,
      },
      {
        path: "teachers/verifications",
        element: <TeacherVerificationPage />,
      },
      {
        path: "teachers/verifications/:teacherId",
        element: <TeacherVerificationDetailPage />,
      },
      {
        path: "subject-authorizations",
        element: <AdminSubjectAuthorizationsPage />,
      },
      {
        path: "campaigns",
        element: <AdminCampaignsPage />,
      },
      {
        path: "campaigns/create",
        element: <CreateCampaignPage />,
      },
      {
        path: "campaigns/:campaignId",
        element: <CampaignDetailPage />,
      },
      {
        path: "campaigns/:campaignId/nomination-schools/:organizationId",
        element: <AdminSchoolNominationListPage />,
      },
      {
        path: "campaigns/:campaignId/nomination-schools/:organizationId/nominees/:applicationId",
        element: <AdminNomineeDossierDetailPage />,
      },
      {
        path: "campaigns/:campaignId/verification-results",
        element: <AdminCampaignVerificationResultsPage />,
      },
      {
        path: "campaigns/:campaignId/awards",
        element: <AdminCampaignAwardPage />,
      },
      {
        path: "verification-batches/:batchId",
        element: <VerifierBatchDetailPage />,
      },
      {
        path: "scholarship-applications",
        element: <ScholarshipApplicationsPage />,
      },
      {
        path: "scholarship-applications/:applicationId",
        element: <ScholarshipApplicationReviewPage />,
      },
      {
        path: "paper-dossiers",
        element: <PaperDossierIntakePage />,
      },
      {
        path: "verification-organizations",
        element: <VerificationOrganizationsPage />,
      },
      {
        path: "verification-organizations/:organizationId",
        element: <VerificationOrganizationDetailPage />,
      },
      {
        path: "finance-overview",
        element: <AdminFinanceOverviewPage />,
      },
      {
        path: "finance/overview",
        element: <AdminFinanceOverviewPage />,
      },
      {
        path: "payments",
        element: <AdminPaymentsPage />,
      },
      {
        path: "transactions",
        element: <AdminTransactionsPage />,
      },
      {
        path: "bank-events",
        element: <AdminBankEventsPage />,
      },
      {
        path: "reconciliations",
        element: <AdminReconciliationsPage />,
      },
      {
        path: "payouts",
        element: <AdminPayoutsPage />,
      },
      {
        path: "refunds",
        element: <PermissionGate permission="admin.refund"><AdminRefundsPage /></PermissionGate>,
      },
      { path: "permissions", element: <PermissionGate permission="admin.permissions"><AdminPermissionsPage /></PermissionGate> },
      { path: "family/:linkId", element: <PermissionGate permission="admin.family"><AdminFamilyDetailPage /></PermissionGate> },
      { path: "family", element: <PermissionGate permission="admin.family"><AdminFamilyPage /></PermissionGate> },
      {
        path: "reports",
        element: <AdminReportsPage />,
      },
      {
        path: "attendance-corrections",
        element: <AdminAttendanceCorrectionsPage />,
      },
      {
        path: "reviews",
        element: <AdminReviewsPage />,
      },
      {
        path: "ai",
        element: <AdminAiPage />,
      },
      {
        path: "trash",
        element: <AdminTrashPage />,
      },
      {
        path: "notifications",
        element: <AdminNotificationsPage />,
      },
      { path: "messages", element: <MessagesPage /> },
    ],
  },
  { path: ROUTES.PARENT.HOME, element: <Jade><ParentLayout /></Jade>, errorElement: <RouteErrorBoundary />, children: [
    { index: true, element: <ParentOverviewPage /> },
    { path: "children", element: <ParentChildrenPage /> },
    { path: "classes", element: <PermissionGate permission="parent.children"><ParentClassesPage /></PermissionGate> },
    { path: "schedule", element: <PermissionGate permission="parent.children"><ParentSchedulePage /></PermissionGate> },
    { path: "account", element: <ParentAccountPage /> },
    { path: "children/:studentId", element: <PermissionGate permission="parent.children"><ParentChildrenPage /></PermissionGate> },
    { path: "children/:studentId/classes/:classId", element: <PermissionGate permission="parent.children"><ParentClassDetailPage /></PermissionGate> },
    { path: "children/:studentId/classes/:classId/sessions/:sessionId", element: <PermissionGate permission="parent.children"><ParentSessionDetailPage /></PermissionGate> },
    { path: "children/:studentId/schedule", element: <PermissionGate permission="parent.children"><ParentChildSchedulePage /></PermissionGate> },
    { path: "children/:studentId/progress", element: <PermissionGate permission="parent.children"><ParentChildProgressPage /></PermissionGate> },
    { path: "children/:studentId/payments", element: <PermissionGate permission="parent.payment"><ParentPaymentsPage /></PermissionGate> },
    { path: "children/:studentId/refund-history", element: <PermissionGate permission="parent.children"><ParentRefundHistoryPage /></PermissionGate> },
    { path: "children/:studentId/refund-verification", element: <PermissionGate permission="parent.children"><ParentRefundVerificationPage /></PermissionGate> },
    { path: "refunds/:requestId", element: <PermissionGate permission="parent.children"><ParentRefundPage /></PermissionGate> },
    { path: "refund-cases/:refundId", element: <PermissionGate permission="parent.refund"><ParentRefundCasePage /></PermissionGate> },
    { path: "notifications", element: <NotificationsPage /> },
    { path: "messages", element: <PermissionGate permission="parent.messaging"><MessagesPage /></PermissionGate> },
    { path: "payments", element: <PermissionGate permission="parent.payment"><ParentPaymentsPage /></PermissionGate> },
    { path: "checkout/:enrollmentId", element: <PermissionGate permission="parent.payment"><CheckoutPage /></PermissionGate> },
  ] },
  { path: "/sponsor/*", element: <Navigate to={ROUTES.CAMPAIGNS} replace /> },
  {
    path: ROUTES.VERIFIER.ACCEPT_INVITATION,
    element: <Jade><AcceptVerifierInvitationPage /></Jade>,
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: "auth/verifier-invitations/accept",
    element: <Jade><AcceptVerifierInvitationPage /></Jade>,
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: ROUTES.VERIFIER.HOME,
    element: <VerifierLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        index: true,
        element: <VerifierDashboardPage />,
      },
      {
        path: "dashboard",
        element: <VerifierDashboardPage />,
      },
      {
        path: "organization",
        element: <VerifierOrganizationPage />,
      },
      {
        path: "members",
        element: <Navigate to={ROUTES.VERIFIER.NOMINATIONS} replace />,
      },
      {
        path: "scholarship-applications",
        element: <Navigate to={ROUTES.VERIFIER.NOMINATIONS} replace />,
      },
      { path: "allocated-campaigns", element: <PermissionGate permission="verifier.dossiers"><VerifierCampaignsPage /></PermissionGate> },
      { path: "award-results", element: <PermissionGate permission="verifier.dossiers"><VerifierAwardResultsPage /></PermissionGate> },
      { path: "messages", element: <MessagesPage /> },
      { path: "notifications", element: <NotificationsPage /> },
      {
        path: "nominations",
        element: <PermissionGate permission="verifier.dossiers"><VerifierNominationsPage /></PermissionGate>,
      },
      {
        path: "reviews",
        element: <Navigate to={ROUTES.VERIFIER.NOMINATIONS} replace />,
      },
      {
        path: "reviews/:reportId",
        element: <Navigate to={ROUTES.VERIFIER.NOMINATIONS} replace />,
      },
      {
        path: "verification-batches",
        element: <Navigate to={ROUTES.VERIFIER.NOMINATIONS} replace />,
      },
      {
        path: "verification-batches/:batchId",
        element: <Navigate to={ROUTES.VERIFIER.NOMINATIONS} replace />,
      },
      {
        path: "scholarship-applications/:assignmentId",
        element: <Navigate to={ROUTES.VERIFIER.NOMINATIONS} replace />,
      },
      {
        path: "applications/:assignmentId",
        element: <Navigate to={ROUTES.VERIFIER.NOMINATIONS} replace />,
      },
      {
        path: "profile",
        element: <VerifierProfilePage />,
      },
    ],
  },
  {
    path: ROUTES.CLASSROOM,
    element: <Jade><ClassroomPage /></Jade>,
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: "*",
    element: <NotFoundPage />,
  },
    ],
  },
]);

export default function Router() {
  return <RouterProvider router={router} />;
}
